// LE KERNEL EN TANT QUE CLIENT D'AUTRES SERVEURS (chantier 6, puis 107) — ce que le serveur principal fait chez un pair, pour
// ses comptes : la liste FE de chacun et les jumelages de ses administrateurs. Les gestes sont au module de la
// fédération (gameflex/federation, kiosk_gestures.go), les mêmes sur le téléphone, l'AppImage et l'OS ; ce fichier est
// ce que ce kernel lui donne (serverKiosk) : le REGISTRE, qui vit au service des comptes et se lit par le plan interne
// (`/internal/federation/…`), les copies des listings, les sessions ouvertes chez les pairs et le relais d'un serveur
// du réseau local.
//
// Le registre est la même question que les jetons de catalogue — à qui fait-on confiance, et qui nous fait confiance.
// Le kernel le lit quand il agrège les catalogues des serveurs enregistrés à la bibliothèque d'ici.
package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"time"

	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// serverKiosk — ce kernel, vu des gestes du module.
type serverKiosk struct {
	server *Server
}

// kiosk — ce que ce kernel donne aux gestes du module, et à ses propres lectures du registre.
func (server *Server) kiosk() serverKiosk {
	return serverKiosk{server: server}
}

// gestures — les gestes du serveur principal sur ce kernel (federation.Gestures), montés par api.go.
func (server *Server) gestures() federation.Gestures {
	return federation.NewGestures(server.kiosk())
}

func (kiosk serverKiosk) Servers() ([]federation.Entry, error) {
	return kiosk.server.registeredServers()
}

// Find — une ligne du registre ; un identifiant inconnu le fait relire une fois (#230, listCache.find).
func (kiosk serverKiosk) Find(matches func(federation.Entry) bool) (federation.Entry, bool, error) {
	return kiosk.server.serverRegistry.find(kiosk.server.fetchRegisteredServers, matches)
}

func (kiosk serverKiosk) Forget() { kiosk.server.serverRegistry.forget() }

func (kiosk serverKiosk) Member(r *http.Request) string { return auth.Username(r.Context()) }

// Caller — ce serveur chez un pair : son nom, et le compte d'ici pour qui il parle (vide pour un jumelage).
func (kiosk serverKiosk) Caller(member string) remote.Caller {
	caller := remote.Caller{Name: kiosk.server.federationHostname(), Kind: "server"}
	if member != "" {
		caller.Member, caller.MemberName = member, kiosk.server.accounts.DisplayName(member)
	}

	return caller
}

func (kiosk serverKiosk) Copies() *remote.Copies { return kiosk.server.copies() }

func (kiosk serverKiosk) Sessions() *remote.Sessions { return &kiosk.server.peerSessions }

// ViaSecret — les tickets du relais se signent avec le secret des jetons de ce kernel.
func (kiosk serverKiosk) ViaSecret() string { return kiosk.server.config.JWTSecret }

// AddAccount — ranger un serveur dans la liste FE d'un compte (POST /internal/federation/accounts) : rend le serveur tel
// que le registre le connaît (son identifiant, son code).
func (kiosk serverKiosk) AddAccount(member string, account federation.Account) (federation.Entry, error) {
	server := kiosk.server
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return federation.Entry{}, errors.New("federation is not configured")
	}
	response, err := server.identityPost("/internal/federation/accounts", map[string]any{
		"username": member, "link": account.Link, "hostname": account.Hostname, "token": account.Token,
		"account": account.Account, "account_name": account.AccountName,
	})
	if err != nil {
		return federation.Entry{}, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusCreated {
		return federation.Entry{}, errors.New("identity service answered " + response.Status)
	}
	var envelope struct {
		Item federation.Entry `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return federation.Entry{}, err
	}

	return envelope.Item, nil
}

// SetAccount — le nouvel accès d'un compte à une entrée de sa liste FE.
func (kiosk serverKiosk) SetAccount(member string, serverID int64, account federation.Account) error {
	return kiosk.server.storeFederatedAccount(http.MethodPut, map[string]any{
		"username": member, "server": serverID, "token": account.Token, "account": account.Account,
		"account_name": account.AccountName,
	})
}

// ForgetAccount — une entrée retirée de la liste FE d'un compte.
func (kiosk serverKiosk) ForgetAccount(member string, serverID int64) error {
	return kiosk.server.storeFederatedAccount(http.MethodDelete,
		url.Values{"username": {member}, "server": {strconv.FormatInt(serverID, 10)}})
}

// AccountToken — le jeton de la connexion d'un compte d'ici chez un serveur de sa liste FE, lu au service des comptes
// par le plan interne.
func (kiosk serverKiosk) AccountToken(member string, serverID int64) (string, error) {
	server := kiosk.server
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return "", federation.ErrNoAccount
	}
	query := url.Values{"username": {member}, "server": {strconv.FormatInt(serverID, 10)}}
	request, err := http.NewRequest(http.MethodGet, server.config.CredentialURL+"/internal/federation/accounts?"+query.Encode(), nil)
	if err != nil {
		return "", err
	}
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)
	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return "", federation.ErrNoAccount
	default:
		return "", errors.New("identity service answered " + response.Status)
	}
	var envelope struct {
		Item struct {
			Token string `json:"token"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return "", err
	}
	if envelope.Item.Token == "" {
		return "", federation.ErrNoAccount
	}

	return envelope.Item.Token, nil
}

// storeFederatedAccount — garder (PUT, un corps JSON) ou oublier (DELETE, une requête `?username=…&server=…`) le jeton
// d'un compte pour un serveur.
func (server *Server) storeFederatedAccount(method string, payload any) error {
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return errors.New("federation is not configured")
	}
	target := server.config.CredentialURL + "/internal/federation/accounts"
	var body *bytes.Reader
	if query, isQuery := payload.(url.Values); isQuery {
		target += "?" + query.Encode()
		body = bytes.NewReader(nil)
	} else {
		encoded, _ := json.Marshal(payload)
		body = bytes.NewReader(encoded)
	}
	request, err := http.NewRequest(method, target, body)
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)
	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusNoContent, http.StatusOK:
		return nil
	case http.StatusNotFound:
		return federation.ErrNoAccount
	case http.StatusConflict:
		return federation.ErrOtherAccount
	default:
		return errors.New("identity service answered " + response.Status)
	}
}

// PendingTwin — notre moitié d'un jumelage, en attente (POST /internal/federation/twins/pending) : son identifiant et
// son jeton, l'accès que nous délivrons à l'autre.
func (kiosk serverKiosk) PendingTwin(link string) (int64, string, error) {
	var created struct {
		Item struct {
			ID    int64  `json:"id"`
			Token string `json:"token"`
		} `json:"item"`
	}
	err := kiosk.server.identityItem("/internal/federation/twins/pending", map[string]string{"link": link}, &created)

	return created.Item.ID, created.Item.Token, err
}

// DropPendingTwin — l'échange refusé : notre moitié en attente part.
func (kiosk serverKiosk) DropPendingTwin(id int64) error {
	return kiosk.server.identityDelete("/internal/federation/twins/pending/" + strconv.FormatInt(id, 10))
}

// CompleteTwin — l'autre, rangé avec son jeton (POST /internal/federation/twins) ; notre moitié y est rattachée.
func (kiosk serverKiosk) CompleteTwin(pending int64, link, token string, identity remote.Identity) (federation.Entry, error) {
	var ranged struct {
		Item federation.Entry `json:"item"`
	}
	err := kiosk.server.identityItem("/internal/federation/twins", map[string]any{
		"pending": pending, "link": link, "token": token, "hostname": identity.Hostname, "identity": identity.Identity,
	}, &ranged)

	return ranged.Item, err
}

// Untwin — le jumelage retiré d'ici (DELETE /internal/federation/twins/{id}) : les deux moitiés partent.
func (kiosk serverKiosk) Untwin(id int64) error {
	return kiosk.server.identityDelete("/internal/federation/twins/" + strconv.FormatInt(id, 10))
}

// registeredServers lit le registre. Rend une liste vide plutôt qu'une
// erreur quand la fédération n'est pas configurée : un serveur sans amis
// n'est pas un serveur en panne.
// Mémorisée dix secondes (#190) : cette liste était redemandée à chaque
// affichage de jeux et à chaque frappe de recherche, AVANT toute lecture du
// cache des catalogues — donc payée même quand tout était chaud.
func (server *Server) registeredServers() ([]federation.Entry, error) {
	return server.serverRegistry.get(server.fetchRegisteredServers)
}

func (server *Server) fetchRegisteredServers() ([]federation.Entry, error) {
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return nil, nil
	}

	request, err := http.NewRequest(http.MethodGet, server.config.CredentialURL+"/internal/federation/servers", nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)

	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	if response.StatusCode != http.StatusOK {
		return nil, errors.New("cannot read the server registry: " + response.Status)
	}

	var envelope struct {
		Items []federation.Entry `json:"items"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return nil, err
	}

	// UN AMI RETIRÉ EMPORTE LA COPIE DE SON LISTING (chantier 15) : le
	// registre relu est celui qui fait foi.
	// LES SERVEURS QU'UN AMI NOUS RELAIE (chantier 83) suivent les pairs jumelés : leurs copies se gardent aussi.
	// CHAQUE COMPTE A LA SIENNE (chantier 107) : celle d'un serveur de sa liste FE, lue avec son jeton ; un compte qui
	// le retire de sa liste emporte la sienne.
	twins := slices.DeleteFunc(slices.Clone(envelope.Items), func(entry federation.Entry) bool { return entry.Token == "" })
	all := append(envelope.Items, federation.RelayedServers(server.copies(), twins)...)
	peers := federation.CopiedPeers(all)
	server.copies().Prune(peers)
	// AU PREMIER RELEVÉ DU REGISTRE, chaque copie relue en fond : ce qui a changé chez un ami sans changer la date de
	// son listing (une portée, une console coupée) se sait avant le premier affichage.
	server.peerCopiesRefreshed.Do(func() {
		go func() {
			for _, peer := range peers {
				_, _ = server.copies().Check(peer)
			}
		}()
	})
	// LES LISTINGS DES PARTAGES MONTÉS D'AVANT partent aussi (chantier 61, P6 : gameflex-federation les a remplacés) —
	// tout ce qui n'est ni le nôtre ni la copie d'un ami.
	for _, key := range listing.Prune(listingCacheDir, nil, func(header listing.Header) bool {
		return header.Source != listing.SelfSource && header.Source != listing.PeerSource
	}) {
		slog.Info("listing of a former mounted share removed", "key", key)
	}

	return all, nil
}
