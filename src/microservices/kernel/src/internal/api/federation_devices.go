// Les consoles à distance de ce serveur, vues d'ailleurs — chantier 9, C9-P2.
//
// La surface fédérée du chantier 6 ne montrait que des jeux, et son propre
// commentaire disait pourquoi : « prêter sa bibliothèque n'est pas prêter sa
// machine ». Rien ne change là-dessus. Ce fichier ouvre strictement une
// LISTE — voir qu'il y a une PS5 dans ce salon — et la portée qui la protège
// est distincte de celle du catalogue, pour que les jetons déjà distribués
// n'en héritent pas en silence.
//
// Jouer dessus est une autre décision, et elle passe par un COMPTE chez celui
// qui la tient. Ce jeton-ci n'y donne aucun droit.
//
// LA RÈGLE DE CE FICHIER : une projection, jamais un relais. Le service
// remote-play rend `DeviceOut`, qui embarque la ligne de base complète — donc
// `rp_key`, `regist_key`, `psnAccountId` : de quoi réveiller la console et la
// streamer. Les relayer telles quelles rouvrirait, en plus large, la faille
// corrigée le 2026-08-27. Les six champs ci-dessous sont donc recopiés à la
// main, et rien ne peut s'y glisser plus tard sans qu'on l'ait écrit.
package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"gameflex/consoles"
	"gameflex/facade"
	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/retro_files"
	"gameflex/libretro/coreabi"
	"gameflex/storage"
	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// federationDevice — tout ce qu'un porteur de jeton apprend d'une console.
//
// L'adresse en fait partie : deux PS5 portent souvent le même nom, et c'est
// elle qui les distingue dans une liste qui en mêle plusieurs serveurs. Elle
// n'ouvre rien — la console refuse tout ce qui n'est pas appairé.
type federationDevice struct {
	ID               string `json:"id"`
	HostID           string `json:"hostId"`
	HostName         string `json:"hostName"`
	HostType         string `json:"hostType"`
	IPAddress        string `json:"ipAddress"`
	Status           string `json:"status"`
	HasActiveSession bool   `json:"hasActiveSession"`
}

// errNoRemoteplay — ce serveur n'a pas de plan de contrôle remote-play.
var errNoRemoteplay = errors.New("remote play is not configured")

// handleFederationDevices — GET /api/v1/federation/remoteplay/devices.
//
// Une liste vide n'est pas une erreur : un serveur sans console à distance
// est le cas le plus courant (un téléphone, par exemple). Répondre 404 ou 503
// obligerait chaque client à distinguer « pas de console » de « serveur en
// panne », alors que les deux se traitent pareil — on n'affiche rien.
//
// En WebSocket, la même liste POUSSÉE à chaque changement d'état (`#750`, serveFederationDevices).
func (server *Server) handleFederationDevices(w http.ResponseWriter, r *http.Request) {
	if websocket.IsWebSocketUpgrade(r) {
		server.serveFederationDevices(w, r)

		return
	}
	devices, err := server.remoteplayDevices()
	if errors.Is(err, errNoRemoteplay) {
		writeJSON(w, http.StatusOK, []federationDevice{})
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "peer_unreachable", "cannot reach remote play: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, devicesFor(r, devices))
}

// devicesFor — les consoles Remote Play que voit le porteur : toutes pour un jumelage ; pour le jeton d'une connexion à
// un compte (chantier 107, FE), celles des consoles que ce compte peut lancer.
func devicesFor(r *http.Request, list []federationDevice) []federationDevice {
	access := federation.AccessOf(r)
	if access.Exchange() {
		return list
	}
	grants := access.Consoles
	kept := []federationDevice{}
	for _, device := range list {
		if consoles.Allows(grants, "rp-"+strings.ToLower(device.HostType)) {
			kept = append(kept, device)
		}
	}

	return kept
}

// remoteplayDevices demande la liste au service remote-play par le plan
// interne — le même chemin que les conteneurs de session, et le seul que son
// garde accepte sans compte (voir auth_guard.go).
func (server *Server) remoteplayDevices() ([]federationDevice, error) {
	if server.config.RemoteplayControlURL == "" || server.config.InternalSecret == "" {
		return nil, errNoRemoteplay
	}

	request, err := http.NewRequest(
		http.MethodGet,
		server.config.RemoteplayControlURL+"/api/v1/playstation/my-devices",
		nil,
	)
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)

	response, err := (&http.Client{Timeout: 10 * time.Second}).Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	if response.StatusCode != http.StatusOK {
		return nil, errors.New(response.Status)
	}

	// On décode dans une structure QUI N'A QUE CE QU'ON REND. Le reste de la
	// réponse — les clés d'appairage — n'entre jamais en mémoire ici, donc
	// personne ne peut le rendre par distraction en ajoutant un champ à la
	// sérialisation.
	var envelope struct {
		Data []federationDevice `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return nil, err
	}
	if envelope.Data == nil {
		return []federationDevice{}, nil
	}

	return envelope.Data, nil
}

// ── L'état de nos consoles, poussé à un ami (`#750`) ─────────────────────
//
// Le porteur, 2026-11-16 : « Quand j'allume la PS5 d'un serveur fédéré, ça me dit allumage mais l'état ne change
// jamais en "jouer" j'étais obligé de refresh la page ». L'ami ne lisait la liste qu'au chargement de sa page. Ici, le
// pair la pousse (facade.ServePeerDevices) ; l'ami la relaie au sujet `servers/<id>/devices` de son canal
// (facade.FollowPeerDevices). La source de chaque changement est celle des pages d'ici : le canal d'état du service
// remote-play (`subscribeDevices` sur son socket d'entrée, qui sonde ses consoles et pousse à chaque changement, et
// juste après un réveil). Rien ne se relit à intervalle ici : le kernel relaie ce que le service pousse.

// remoteplayDevicesRetryFirst, remoteplayDevicesRetryMax — le pas auquel le canal du service perdu se rouvre, qui
// double jusqu'au plafond. Des variables, pour que les tests les raccourcissent.
var (
	remoteplayDevicesRetryFirst = 2 * time.Second
	remoteplayDevicesRetryMax   = time.Minute
)

// peerFromTopic — le pair que nomme le sujet `servers/<id>/devices` (facadeTopic), ou faux : un serveur qui n'est pas dans
// la liste FE de `member` (chantier 107) ne s'écoute pas. Il s'écoute avec SON jeton : ce que le serveur montre à son
// compte.
func (server *Server) peerFromTopic(topic, member string) (federation.Entry, bool) {
	raw, found := strings.CutPrefix(topic, "servers/")
	if !found {
		return federation.Entry{}, false
	}
	raw, found = strings.CutSuffix(raw, "/devices")
	if !found {
		return federation.Entry{}, false
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return federation.Entry{}, false
	}
	registered, err := federation.MemberServers(server.kiosk(), member)
	if err != nil {
		return federation.Entry{}, false
	}
	for _, entry := range registered {
		if entry.ID == id {
			return entry, true
		}
	}

	return federation.Entry{}, false
}

// serveFederationDevices — le socket d'un ami : l'instantané de la route en HTTP tout de suite, puis chaque liste
// que pousse le service, dans la même projection (federationDevice : ni clé d'appairage, ni compte PSN). UNE RÉVOCATION
// MORD AUSSI UN SOCKET OUVERT : le jeton se revérifie à chaque battement ; seul un refus ferme (une panne du service
// d'identité ne coupe pas l'ami, comme pour les autres routes du catalogue).
func (server *Server) serveFederationDevices(w http.ResponseWriter, r *http.Request) {
	token := federation.AccessOf(r).Token
	first, err := server.remoteplayDevices()
	follow := !errors.Is(err, errNoRemoteplay)
	if err != nil {
		first = []federationDevice{}
	}

	socket, err := facade.Upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var mu sync.Mutex
	latest := peerDevices(devicesFor(r, first))
	wake := make(chan struct{}, 1)

	if follow {
		go server.followRemoteplayDevices(ctx, func(list []federationDevice) {
			mu.Lock()
			latest = peerDevices(devicesFor(r, list))
			mu.Unlock()

			select {
			case wake <- struct{}{}:
			default:
			}
		})
	}

	facade.ServePeerDevices(socket, wake, func() []facade.PeerDevice {
		mu.Lock()
		defer mu.Unlock()

		return latest
	}, func() bool {
		verified, err := server.verifyFederationToken(token)
		if errors.Is(err, federation.ErrRefused) {
			return false
		}

		return err != nil || verified.Grants(federation.ScopeCatalog)
	})
}

// peerDevices — la liste dans la forme du socket : les mêmes champs, rien de plus.
func peerDevices(list []federationDevice) []facade.PeerDevice {
	out := make([]facade.PeerDevice, 0, len(list))
	for _, device := range list {
		out = append(out, facade.PeerDevice(device))
	}

	return out
}

// followRemoteplayDevices — le canal d'état du service remote-play, tant que `ctx` vit : chaque liste qu'il pousse va à
// `onList`. Perdu (le service redémarre), l'état ne se sait plus : une liste vide, puis un nouvel essai à un pas borné.
func (server *Server) followRemoteplayDevices(ctx context.Context, onList func([]federationDevice)) {
	target := "ws" + strings.TrimPrefix(server.config.RemoteplayControlURL, "http") + "/api/v1/remoteplay/input/ws"
	delay := remoteplayDevicesRetryFirst

	for {
		opened := time.Now()
		err := server.followRemoteplayOnce(ctx, target, onList)

		if ctx.Err() != nil {
			return
		}
		slog.Info("federation devices: remote play status channel lost", "error", err)
		onList(nil)

		if time.Since(opened) >= 30*time.Second {
			delay = remoteplayDevicesRetryFirst
		}

		select {
		case <-time.After(delay):
		case <-ctx.Done():
			return
		}
		delay = min(delay*2, remoteplayDevicesRetryMax)
	}
}

// followRemoteplayOnce — une connexion au canal du service, jusqu'à sa fin ou celle de `ctx`. On ne décode que les
// champs de federationDevice : les clés que la trame porterait n'entrent jamais en mémoire ici.
func (server *Server) followRemoteplayOnce(ctx context.Context, target string, onList func([]federationDevice)) error {
	dialer := websocket.Dialer{HandshakeTimeout: 5 * time.Second}
	socket, _, err := dialer.DialContext(ctx, target, http.Header{"X-Internal-Secret": []string{server.config.InternalSecret}})
	if err != nil {
		return err
	}
	defer socket.Close()

	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			socket.Close()
		case <-done:
		}
	}()

	if err := socket.WriteJSON(map[string]string{"type": "subscribeDevices"}); err != nil {
		return err
	}
	socket.SetReadLimit(1 << 20)

	for {
		var frame struct {
			Type    string             `json:"type"`
			Devices []federationDevice `json:"devices"`
		}
		_, payload, err := socket.ReadMessage()
		if err != nil {
			return err
		}
		if json.Unmarshal(payload, &frame) != nil || frame.Type != "devices" {
			continue
		}
		onList(frame.Devices)
	}
}

// ── L'autre sens : les consoles des serveurs qu'ON a enregistrés ──────────

// remoteDevice — une console fédérée telle qu'elle arrive dans NOTRE liste.
//
// Deux champs s'ajoutent à ce que le serveur d'en face a dit, et ils sont
// tous les deux à nous : `source`, le nom sous lequel on l'a enregistré (la
// carte l'affiche entre parenthèses), et `serverId`, par quoi on le
// retrouvera au moment de s'y connecter.
type remoteDevice struct {
	federationDevice
	Source   string `json:"source"`
	ServerID int64  `json:"serverId"`
	// L'ADRESSE, parce que la page devra s'y CONNECTER (C9-P3) et qu'elle
	// n'a aucun autre moyen de l'apprendre : la liste des serveurs est
	// réservée aux administrateurs, alors qu'emprunter une console est un
	// geste de joueur.
	//
	// Ce n'est pas un secret — c'est ce que quelqu'un a tapé pour ajouter ce
	// serveur. Le jeton, lui, ne sort toujours pas.
	Link string `json:"link"`
}

// handleRemoteDevices — GET /api/v1/servers/remoteplay/devices.
//
// L'aval de handleFederationDevices : celle-là sert nos consoles aux autres,
// celle-ci va chercher les leurs. C'est le kernel qui interroge, et non le
// navigateur, pour une raison qui n'est pas de goût : le jeton d'un serveur
// enregistré ne sort JAMAIS de la base (voir handleListFederationServers, qui
// le retire de sa réponse). La page n'a donc rien à présenter là-bas, et
// c'est très bien ainsi.
//
// Ne rend QUE le fédéré. Les consoles d'ici ont déjà leur route, avec leur
// forme complète ; les mêler ici obligerait à choisir laquelle des deux
// formes rendre, et l'une des deux y perdrait.
func (server *Server) handleRemoteDevices(w http.ResponseWriter, r *http.Request) {
	// LES CONSOLES DES SERVEURS DE MA LISTE FE (chantier 107), chacun lu avec mon jeton là-bas : il montre celles des
	// consoles que mon compte y peut lancer. Elles ne se relaient jamais (chantier 83).
	registered, err := federation.MemberServers(server.kiosk(), auth.Username(r.Context()))
	if err != nil || len(registered) == 0 {
		writeJSON(w, http.StatusOK, []remoteDevice{})
		return
	}

	// LES AMIS SONT INTERROGÉS EN PARALLÈLE (#106). En série, chacun ajoutait
	// jusqu'au délai du client : trois amis éteints faisaient attendre une
	// liste qui ne dépend pas d'eux. Chaque réponse garde sa PLACE — l'ordre
	// du registre — pour que la liste ne change pas d'un affichage à l'autre
	// selon celui qui répond le premier.
	perFriend := make([][]remoteDevice, len(registered))
	var wait sync.WaitGroup
	for index, entry := range registered {
		wait.Add(1)
		go func() {
			defer wait.Done()
			perFriend[index] = devicesOf(entry)
		}()
	}
	wait.Wait()

	devices := []remoteDevice{}
	for _, found := range perFriend {
		devices = append(devices, found...)
	}

	writeJSON(w, http.StatusOK, devices)
}

// devicesOf — les consoles à distance d'UN ami, identifiants préfixés.
func devicesOf(entry federation.Entry) []remoteDevice {
	client, err := remote.New(entry.Link, entry.Token)
	if err != nil {
		return nil
	}

	// UN SERVEUR QUI NE RÉPOND PAS EST SAUTÉ, JAMAIS FATAL.
	//
	// Même règle que pour les catalogues, et pour la même raison : une liste
	// ne doit pas dépendre du routeur de quelqu'un d'autre. Trois refus
	// légitimes se confondent ici, et c'est voulu — le serveur est éteint, il
	// est d'avant ce chantier (404), ou son jeton n'accorde pas les consoles
	// (403). Les trois s'affichent pareil : rien.
	found, err := client.Devices()
	if err != nil {
		return nil
	}

	devices := make([]remoteDevice, 0, len(found))
	for _, device := range found {
		// L'IDENTIFIANT EST PRÉFIXÉ, comme celui d'un jeu fédéré.
		//
		// Deux serveurs frappent leurs identifiants dans le même espace, et la
		// page s'en sert pour chercher une session dans NOTRE façade. Sans
		// préfixe, une console de là-bas pourrait se voir attribuer une partie
		// d'ici.
		device.ID = federation.RemoteReference(entry.ID, device.ID)
		devices = append(devices, remoteDevice{
			federationDevice: federationDevice(device),
			Source:           entry.Hostname,
			ServerID:         entry.ID,
			Link:             entry.Link,
		})
	}

	return devices
}

// ── Ce qu'un pair possède : la copie de son listing ─────────────────────

// handleRemoteStorageCores — GET /api/v1/servers/{id}/storage/cores.
// handleRemoteStorageBios  — GET /api/v1/servers/{id}/storage/bios.
// handleRemoteStorageRoms  — GET /api/v1/servers/{id}/storage/roms.
//
// LUS DANS LA COPIE DE SON LISTING (chantier 15), et non plus chez lui à
// chaque affichage : sa date se demande au plus une fois par minute, et la
// copie ne se re-télécharge que si elle a avancé (remote.Copies). Les mêmes
// formes que les écrans de cette machine — mêmes constructeurs, appliqués à
// sa copie.
//
// SEUL UN SERVEUR FÉDÉRÉ PEUT FOURNIR DES CŒURS ET DES BIOS : un montage
// Samba, WebDAV ou kDrive ne porte que des ROMs.
//
// UN SEUL pair, désigné par son identifiant, et non tous à la fois : l'écran
// demande « que contient CELUI-CI ». Fondre plusieurs bibliothèques en une
// liste ne dirait plus chez qui un fichier manque, ce qui est justement la
// question qu'on se pose en la regardant.
func (server *Server) handleRemoteStorageCores(w http.ResponseWriter, r *http.Request) {
	server.serveRemoteStorage(w, r, listing.Cores, func(_ federation.Entry, items map[string][]listing.Item) any {
		return coresSectionsFrom(items)
	})
}

func (server *Server) handleRemoteStorageBios(w http.ResponseWriter, r *http.Request) {
	server.serveRemoteStorage(w, r, listing.Bios, func(_ federation.Entry, items map[string][]listing.Item) any {
		return biosSectionsFrom(items)
	})
}

func (server *Server) handleRemoteStorageRoms(w http.ResponseWriter, r *http.Request) {
	server.serveRemoteStorage(w, r, listing.Roms, func(entry federation.Entry, items map[string][]listing.Item) any {
		// Le statut de ses consoles (chantier 30) est dans l'en-tête de la copie.
		header, _ := server.copies().Header(entry.Peer())

		return remote.RomSections(items, header.Statuses)
	})
}

func (server *Server) serveRemoteStorage(
	w http.ResponseWriter, r *http.Request, section string,
	shape func(federation.Entry, map[string][]listing.Item) any,
) {
	entry, ok := federation.ExchangeServer(w, server.kiosk(), r.PathValue("id"))
	if !ok {
		return
	}

	items, err := server.copies().SectionAll(entry.Peer(), section)
	if err != nil {
		// UN PAIR MUET N'EST PAS UNE PANNE D'ICI. Les refus légitimes se
		// confondent, et c'est voulu : il est éteint, ou son jeton n'accorde
		// pas le catalogue (403). L'écran doit lire « rien à montrer », pas
		// « erreur ».
		//
		// `[]any{}` et non une forme précise : ce repli sert les trois
		// sections (cœurs, BIOS, ROMs), et rendre la forme de l'une d'elles
		// ici serait juste par accident.
		slog.Info("peer storage: skipped", "server", entry.Hostname, "section", section, "error", err)
		writeJSON(w, http.StatusOK, map[string]any{"consoles": []any{}})

		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"consoles": shape(entry, items)})
}

// biosBelongsTo — ce BIOS est-il attendu par cette console ?
//
// Le jumeau de coreBelongsTo, et pour la même raison : le nom devient un chemin
// sur le disque. Le registre déclare les fichiers qu'une console réclame
// (consoles.BiosFor) ; tout le reste est refusé, jamais rangé « au cas où ».
func biosBelongsTo(consoleID, name string) bool {
	if consoleID == "" || name == "" {
		return false
	}
	for _, declared := range consoles.BiosFor(consoleID) {
		if declared == name {
			return true
		}
	}

	return false
}

// handleRemoteRescan — POST /api/v1/servers/{id}/rescan : un pair a déjà fait son listing — « le bouton rescan qui en
// vérité ne va que re-télécharger la dernière version de ce fichier » (le porteur, chantier 15). La page l'appelle aussi
// juste après avoir ajouté le serveur : c'est la copie prise à l'ajout.
func (server *Server) handleRemoteRescan(w http.ResponseWriter, r *http.Request) {
	entry, ok := federation.ExchangeServer(w, server.kiosk(), r.PathValue("id"))
	if !ok {
		return
	}

	header, err := server.copies().Refresh(entry.Peer())
	if err != nil {
		refused := remote.Refusal(err)
		writeErrorCode(w, refused.Status, codeOr(refused.Code, "peer_failed"), refused.Message)

		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"rescanned": true,
		"server":    entry.Hostname,
		"updatedAt": header.UpdatedAt,
	})
}

// ── Rapatrier un élément depuis un pair ──────────────────────────────────

// handleRemoteStorageImport — POST /api/v1/servers/{id}/storage/{section}
// avec `{consoleId, name}`. Section : « cores » ou « bios ».
//
// L'ÉCHANGE DANS NOTRE SENS (#154). Les routes de listage disent ce qu'un pair
// possède ; celle-ci le dépose chez nous, dans `{cores,bios}/<console>/`. Un
// BIOS ne vient QUE de là (personne ne le distribue) et un cœur peut venir de
// là ou de sa source officielle — c'est la matrice des sources.
//
// Écriture atomique, et le même garde-fou que la mise en scène d'un jeu
// distant : `.part` d'abord, renommage seulement si tout est arrivé. Un fichier
// tronqué qui porte le nom du vrai est pire qu'un fichier absent — il échoue
// plus tard, ailleurs, sans rien dire.
//
// ON NE REMPLACE JAMAIS UN FICHIER QUI EXISTE. C'est la leçon de #142/#143 :
// un téléchargement automatique avait écrasé deux cœurs qui marchaient, et
// deux consoles avaient été perdues en une nuit. Pour reprendre une version,
// on supprime d'abord — un geste explicite.
func (server *Server) handleRemoteStorageImport(w http.ResponseWriter, r *http.Request) {
	// LES TROIS SECTIONS — et « roms » manquait ici (#157).
	//
	// Signalé par l'utilisateur le 2026-09-17 : « section must be cores or
	// bios » en essayant de rapatrier un jeu depuis un pair. Ce garde précède
	// le `switch` qui choisit la racine, et j'avais ajouté le cas `roms` à ce
	// switch SANS LIRE LE DÉBUT DE LA FONCTION : le chemin était donc mort
	// avant d'y arriver, et les tests de compilation ne pouvaient rien en dire.
	//
	// La leçon, puisqu'elle se répète : lire une fonction ENTIÈRE avant d'y
	// greffer une branche — un garde en tête invalide silencieusement tout ce
	// qu'on ajoute plus bas.
	section := r.PathValue("section")
	// LES CORRECTIFS (chantier 15) ont leur propre corps : un dossier de packs,
	// pas un fichier désigné par un nom ou une référence. LES PARAMÈTRES NE
	// S'IMPORTENT PLUS (chantier 53, après la P7) : ce qu'un ami prête est un
	// préréglage du formulaire d'ici, qui n'écrit qu'à « Enregistrer »
	// (handleRemoteStorageParams) — une section inconnue ici, comme une autre.
	if section == listing.Patches {
		server.importPeerPatch(w, r)

		return
	}
	if section != "cores" && section != "bios" && section != "roms" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "section must be cores, bios, roms or patches")

		return
	}

	var body struct {
		ConsoleID string `json:"consoleId"`
		Name      string `json:"name"`
		// UN JEU NE SE DÉSIGNE PAS COMME UN CŒUR. Son identifiant chez l'autre
		// est une RÉFÉRENCE de catalogue ; son nom ici est celui que l'autre lui
		// donne (son manifeste), et son titre sert à recopier sa fiche.
		Reference string `json:"reference"`
		Title     string `json:"title"`
		// Source — la source choisie, quand le serveur en propose plusieurs (chantier 61, listing.Item.Sources).
		Source string `json:"source"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "corps illisible")

		return
	}
	body.ConsoleID = strings.ToLower(strings.TrimSpace(body.ConsoleID))
	body.Name = strings.TrimSpace(body.Name)
	body.Reference = strings.TrimSpace(body.Reference)
	if body.ConsoleID == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId est requis")

		return
	}
	// UNE CONSOLE DU REGISTRE, comme l'import depuis un partage
	// (handleMountImport). Elle devient un dossier sous roms/ (ou bios/,
	// cores/) : `../../../../etc/cron.d` faisait écrire le jeu hors du stockage,
	// en root, dans un conteneur qui a le socket Docker (revue de sécurité,
	// 2026-10-28).
	if !consoles.Exists(body.ConsoleID) {
		writeErrorCode(w, http.StatusBadRequest, "console_unknown", "console inconnue")

		return
	}

	if section == "roms" && body.Reference == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "reference est requise pour un jeu")

		return
	}
	if section != "roms" && body.Name == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "name est requis")

		return
	}

	entry, ok := federation.ExchangeServer(w, server.kiosk(), r.PathValue("id"))
	if !ok {
		return
	}

	client, err := remote.New(entry.Link, entry.Token)
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "peer_unreachable", "this address did not answer")

		return
	}
	client = client.PreferSource(body.Source)
	if section == "roms" {
		server.importPeerGame(w, r, entry, client, body.ConsoleID, body.Reference, body.Title)

		return
	}

	// Le nom devient un chemin : il passe par le registre, jamais tel quel.
	var target string
	var open func() (io.ReadCloser, error)
	policy := zipPolicyFor(section, body.Name)
	switch section {
	case "cores":
		// UN FICHIER D'ÉMULATEUR DE BUREAU (chantier 29) : rangé sous son nom,
		// et gardé tel quel — l'archive de shadPS4 ou un paquet du téléphone
		// EST le fichier attendu.
		if retro_files.IsEmulatorFile(body.ConsoleID, body.Name) {
			target = filepath.Join(server.retroCoresRoot(), body.ConsoleID, body.Name)
			open = func() (io.ReadCloser, error) { return client.OpenEmulatorFile(body.ConsoleID, body.Name) }
			policy = zipKeep

			break
		}
		if !coreBelongsTo(body.ConsoleID, body.Name) {
			writeErrorCode(w, http.StatusBadRequest, "emulator_unknown", fmt.Sprintf("le core « %s » n'est pas déclaré pour %s", body.Name, body.ConsoleID))

			return
		}
		target = filepath.Join(server.retroCoresRoot(), body.ConsoleID,
			retro_files.CoreFileName(body.Name))
		open = func() (io.ReadCloser, error) { return client.OpenCore(body.ConsoleID, body.Name) }
	case "bios":
		if !biosBelongsTo(body.ConsoleID, body.Name) {
			writeErrorCode(w, http.StatusBadRequest, "bios_unknown", fmt.Sprintf("le BIOS « %s » n'est pas attendu par %s", body.Name, body.ConsoleID))

			return
		}
		target = filepath.Join(server.retroBiosRoot(), body.ConsoleID, body.Name)
		open = func() (io.ReadCloser, error) { return client.OpenBios(body.ConsoleID, body.Name) }
	default:
		// FILET, et non validation : le garde en tête de fonction a déjà
		// tranché. Il reste parce qu'un `switch` sans défaut laisserait
		// `target` et `open` vides, et on écrirait alors n'importe où.
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "section inconnue : cores ou bios")

		return
	}

	if _, err := os.Stat(target); err == nil {
		writeErrorCode(w, http.StatusConflict, "already_installed", "ce fichier existe déjà : le supprimer d'abord pour en reprendre une version")

		return
	}

	written, err := importIntoLibrary(r.Context(), open, target, policy)
	if errors.Is(err, coreabi.ErrIncompatible) {
		writeErrorCode(w, http.StatusPreconditionFailed, "emulator_incompatible", err.Error())

		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "peer_failed", err.Error())

		return
	}
	server.completeCore(r.Context(), section, body.Name)
	writeJSON(w, http.StatusOK, map[string]any{
		"section": section, "consoleId": body.ConsoleID, "name": body.Name,
		"sizeBytes": written, "source": entry.Hostname,
	})
}

// importPeerGame — UN JEU D'UN JUMEAU, FICHIER PAR FICHIER (`#998`, gamecopy) : son manifeste, puis chacun de ses fichiers,
// vérifié ; une coupure garde ce qui est descendu, et la même copie relancée reprend là. Pas de contrôle contre le registre :
// personne ne déclare la liste des jeux qui existent, c'est le catalogue de l'autre qui la porte.
func (server *Server) importPeerGame(w http.ResponseWriter, r *http.Request, entry federation.Entry, client *remote.Server, consoleID, reference, title string) {
	name, written, err := server.copyGame(r.Context(), client.GameOrigin(consoleID, reference), consoleID, entry.Peer().GameKey(consoleID, reference))
	if err != nil {
		failure := remote.CopyFailure(err)
		writeErrorCode(w, failure.Status, failure.Code, failure.Message)

		return
	}
	// UN JEU TÉLÉCHARGÉ EMPORTE SA FICHE (chantier 57, décision 10) : la copie de celle de son serveur, sous la
	// référence qu'il prend ici (la console et son nom sur le disque) ; un échec ne fait qu'une ligne au journal.
	// L'ÉTAPE « fiche du jeu » (le porteur, 2026-11-17 : « C'est quoi l'étape après décompression ? ») : jusqu'à une minute.
	facade.ReportPhase(r.Context(), "sheet", -1, 0)
	server.copyPeerSheet(r.Context(), entry, consoleID, filepath.Join(server.retroRomsRoot(), consoleID, name), storage.RomID(consoleID, name), reference, title)

	writeJSON(w, http.StatusOK, map[string]any{
		"section": "roms", "consoleId": consoleID, "name": name, "sizeBytes": written, "source": entry.Hostname,
	})
}

// handleRemoteCopyDiscard — DELETE /api/v1/servers/{id}/storage/roms?consoleId=&reference= (administrateur) : ce qui est
// descendu d'un jeu d'un jumeau, sa copie arrêtée en route, s'efface (issue #185).
func (server *Server) handleRemoteCopyDiscard(w http.ResponseWriter, r *http.Request) {
	entry, ok := federation.ExchangeServer(w, server.kiosk(), r.PathValue("id"))
	if !ok {
		return
	}
	consoleID, reference := r.URL.Query().Get("consoleId"), r.URL.Query().Get("reference")
	server.discardCopy(w, consoleID, entry.Peer().GameKey(consoleID, reference))
}

func (server *Server) discardCopy(w http.ResponseWriter, consoleID, key string) {
	if !consoles.Exists(consoleID) {
		writeErrorCode(w, http.StatusBadRequest, "console_unknown", "console inconnue")

		return
	}
	if err := gamecopy.Discard(filepath.Join(server.retroRomsRoot(), consoleID), key); err != nil {
		failure := remote.CopyFailure(err)
		writeErrorCode(w, failure.Status, failure.Code, failure.Message)

		return
	}
	writeJSON(w, http.StatusOK, map[string]any{})
}

// copyGame — le jeu de cette origine (un jumeau, une ressource externe) rangé dans la bibliothèque ; `from` le désigne chez
// elle, pour qu'une copie interrompue ne se reprenne qu'avec lui. Sa progression est celle du téléchargement suivi.
func (server *Server) copyGame(ctx context.Context, origin gamecopy.Origin, consoleID, from string) (name string, written int64, err error) {
	return gamecopy.Into(ctx, origin, filepath.Join(server.retroRomsRoot(), consoleID), gamecopy.Options{Origin: from, Step: func(phase string, received, total int64) {
		facade.ReportPhase(ctx, phase, received, total)
	}})
}

// importIntoLibrary écrit ce que le pair envoie, un émulateur, un BIOS ou un
// correctif, sans jamais laisser de demi-fichier derrière soi. Un jeu, lui, se
// copie fichier par fichier (copyGame, `#998`).
//
// CE QUI ARRIVE N'EST PAS TOUJOURS UN FICHIER : un dump de BIOS en dossier
// arrive ZIPPÉ — le serveur d'en face l'assemble à la volée. La signature dit
// s'il y a une archive ; c'est l'appelant qui dit quoi en faire :
//
//   - `zipRefuse`  un cœur. Un `.so` ne peut pas être une archive : la recevoir
//     signifie qu'on reçoit autre chose, et mieux vaut refuser que poser un
//     fichier qui mentira au premier lancement.
//   - `zipKeep`    un BIOS dont le nom DÉCLARÉ finit par « .zip » (`neogeo.zip`,
//     que le registre attend tel quel), un paquet d'émulateur : l'archive est
//     le fichier attendu, on l'écrit telle quelle.
//   - `zipExpand`  un dump de BIOS en dossier, un correctif à plusieurs
//     fichiers : l'archive est un emballage, le dossier est le résultat.
type zipPolicy int

const (
	zipRefuse zipPolicy = iota
	zipKeep
	zipExpand
)

// zipPolicyFor — la règle, nommée et testable. LE NOM COMPTE pour les BIOS : le registre en déclare un qui EST une archive,
// `neogeo.zip` ; le déplier donnerait un dossier `neogeo.zip/` que le cœur ne trouverait pas.
func zipPolicyFor(section, name string) zipPolicy {
	switch {
	case section == "cores":
		return zipRefuse
	case section == "bios" && strings.HasSuffix(strings.ToLower(name), ".zip"):
		return zipKeep
	default:
		return zipExpand
	}
}

func importIntoLibrary(
	ctx context.Context, open func() (io.ReadCloser, error), target string, policy zipPolicy,
) (written int64, err error) {
	body, err := open()
	if err != nil {
		if errors.Is(err, remote.ErrDenied) {
			return 0, errors.New("ce serveur refuse notre jeton")
		}

		return 0, fmt.Errorf("ce serveur ne l'a pas donné : %w", err)
	}
	defer body.Close()

	// LE DOSSIER DE LA CONSOLE NAÎT QUAND IL Y A QUELQUE CHOSE À Y METTRE : créé
	// avant de demander le fichier, un refus du pair laissait un `roms/<console>/`
	// vide dans la bibliothèque (vu le 2026-11-16, un jeu inconnu de la release) ;
	// et un téléchargement qui échoue ou s'annule repart avec le dossier qu'il a
	// créé, s'il est resté vide (os.Remove ne retire pas un dossier qui ne l'est
	// pas).
	folder := filepath.Dir(target)
	_, statErr := os.Stat(folder)
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return 0, fmt.Errorf("dossier impossible à créer : %w", err)
	}
	if os.IsNotExist(statErr) {
		defer func() {
			if err != nil {
				_ = os.Remove(folder)
			}
		}()
	}
	// Ce qu'on rapatrie est à la personne, pas au noyau (#146).
	storage.AdoptParentOwner(filepath.Dir(target))

	partial := target + ".part"
	file, err := os.Create(partial)
	if err != nil {
		return 0, fmt.Errorf("écriture impossible : %w", err)
	}

	// Les quatre premiers octets disent si c'est une archive (« PK\x03\x04 »).
	// On les lit AVANT d'écrire quoi que ce soit : refuser après avoir posé
	// trente mégaoctets serait poli mais inutile.
	head := make([]byte, 4)
	read, _ := io.ReadFull(body, head)
	isZip := read == 4 && string(head) == "PK\x03\x04"
	if isZip && policy == zipRefuse {
		file.Close()
		_ = os.Remove(partial)

		return 0, errors.New(
			"ce serveur a répondu une archive là où un seul fichier est attendu")
	}

	written, err = io.Copy(facade.ProgressWriter(ctx, file, 0), io.MultiReader(bytes.NewReader(head[:read]), body))
	closeErr := file.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(partial)

		return 0, fmt.Errorf("téléchargement interrompu : %w", err)
	}
	// UN CŒUR SE JUGE COMME CELUI DE LIBRETRO : un ami peut prêter celui d'une autre machine, un Raspberry Pi le sien (`#1060`).
	if policy == zipRefuse {
		if err := verifyCoreABI(partial); err != nil {
			_ = os.Remove(partial)

			return 0, err
		}
	}
	if written == 0 {
		_ = os.Remove(partial)

		return 0, errors.New("ce serveur a répondu un fichier vide")
	}

	// ON NE DÉPLIE QUE CE QU'ON A DEMANDÉ À DÉPLIER. Une archive qui est le jeu
	// lui-même (`zipKeep`) suit le chemin ordinaire : renommage, comme un
	// fichier quelconque. Le `.part` disparaît dans les deux cas — il n'a
	// jamais été le résultat, seulement le brouillon.
	if isZip && policy == zipExpand {
		defer os.Remove(partial)

		return expandZipInto(ctx, partial, target)
	}

	if err := os.Rename(partial, target); err != nil {
		_ = os.Remove(partial)

		return 0, err
	}
	// LE FICHIER AUSSI, pas seulement son dossier (#146).
	//
	// Il manquait ici, et un vrai rapatriement l'a montré le 2026-09-17 :
	// `roms/gba/` arrivait bien à `1000:1000` — l'adoption du dossier, huit
	// lignes plus haut — mais le jeu dedans restait `0:0 644`, donc intouchable
	// pour la personne. `extractCore` et `writeGameFile` adoptaient déjà après
	// leur renommage ; ce chemin-ci avait été oublié, et seul un transfert réel
	// pouvait le dire.
	storage.AdoptParentOwner(target)

	return written, nil
}

// expandZipInto déplie une archive dans un DOSSIER, et rend le total écrit.
//
// Le dossier EST le BIOS (un dump et ses fichiers compagnons) ou le correctif,
// et c'est ce que `gamecopy.Download` produit dans l'autre sens : les deux
// opérations sont symétriques, entrée par entrée.
//
// CHAQUE NOM D'ENTRÉE EST UNE ENTRÉE HOSTILE tant qu'il n'a pas été vérifié :
// il vient de l'archive d'un autre serveur, et « ../../databases » y passerait
// sans la garde ci-dessous (même raisonnement que `saveUserDir`, qui refuse
// tout ce qui n'est pas un nom simple). On compare le chemin nettoyé à la
// racine voulue : ce qui en sort est ignoré, pas deviné.
func expandZipInto(ctx context.Context, archivePath, targetDir string) (int64, error) {
	archive, err := zip.OpenReader(archivePath)
	if err != nil {
		return 0, fmt.Errorf("archive illisible : %w", err)
	}
	defer archive.Close()

	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return 0, fmt.Errorf("dossier impossible à créer : %w", err)
	}
	storage.AdoptParentOwner(targetDir)

	// CE QUE L'ARCHIVE ANNONCE, AVANT D'EN ÉCRIRE UN OCTET (#601) : elle vient
	// d'un autre serveur, et rien ne bornait ce qu'elle déplie.
	var announced uint64
	for _, entry := range archive.File {
		if !entry.FileInfo().IsDir() {
			announced += entry.UncompressedSize64
		}
	}
	if err := fitsOnDisk(targetDir, announced); err != nil {
		_ = os.Remove(targetDir)

		return 0, err
	}

	// LA DÉCOMPRESSION SE DIT (`#867`), comme sur le PC et le téléphone : sans elle, la ligne du téléchargement restait à
	// 100 % de « Téléchargement » le temps de déplier l'archive. Déplié sur annoncé, au fil de l'écriture.
	facade.ReportPhase(ctx, "unpack", 0, int64(announced))
	var unpacked int64
	report := func(count int64) {
		unpacked += count
		facade.ReportPhase(ctx, "unpack", unpacked, int64(announced))
	}

	var total int64
	for _, entry := range archive.File {
		if entry.FileInfo().IsDir() || retro_files.IsHidden(filepath.Base(entry.Name)) {
			continue
		}

		destination := filepath.Join(targetDir, filepath.FromSlash(entry.Name))
		relative, err := filepath.Rel(targetDir, destination)
		if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
			return total, fmt.Errorf("dossier impossible à créer : %w", err)
		}
		storage.AdoptParentOwner(filepath.Dir(destination))

		// `extractCore` n'a de spécifique à un cœur que son nom : il ouvre une
		// entrée, l'écrit en `.part`, puis renomme. Le réemployer évite un
		// second exemplaire de cette écriture atomique.
		// Pas de vérificateur : ce sont des fichiers de BIOS ou de correctif, pas des
		// bibliothèques à charger.
		written, err := extractCore(entry, destination, nil, report)
		if err != nil {
			return total, err
		}
		total += written
	}

	if total == 0 {
		_ = os.RemoveAll(targetDir)

		return 0, errors.New("cette archive ne contenait aucun fichier utilisable")
	}

	return total, nil
}
