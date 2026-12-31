// Lire les jeux d'un serveur fédéré — chantier 6, revu aux chantiers 14 et 15.
//
// LES JEUX D'UN PAIR NE SE MÊLENT PLUS AUX NÔTRES (2026-10-12). Ils
// apparaissaient dans la liste d'ici, à leur place sous leur console, et se
// jouaient ici après une copie dans un cache. Ce cache était une seconde
// bibliothèque : « mettre en cache dans gameflex/cache/roms c'est exactement
// comme mettre dans gameflex/roms » (le porteur). Désormais la liste montre la
// bibliothèque, et son sélecteur de source montre UN pair à la fois
// (`servePeerRoms`) ; un jeu de chez lui se télécharge, s'ajoute à la
// bibliothèque par Réglages › Jeux, ou se joue chez lui.
//
// Deux pièges, tous deux réels, tous deux désamorcés ici.
//
//  1. LES RÉFÉRENCES SE COGNENT. Une référence de jeu est dérivée de la console
//     et du NOM SUR LE DISQUE, extension comprise (storage.RomID) : deux
//     serveurs qui rangent le même jeu sous le MÊME nom de fichier portent la
//     même référence. D'où le préfixe : un jeu de chez lui s'appelle
//     "srv3:<référence>". Il ne peut pas être confondu avec un jeu d'ici, et le
//     chemin local le refuse naturellement au lieu de servir un homonyme.
//
//  2. UN LISTING COÛTE CHER. Celui de cette machine pèse plusieurs mégaoctets
//     pour 23 000 jeux. Il se COPIE donc chez nous (`remote.Copies`, partagé
//     avec le téléphone, chantier 15) : à l'ajout de l'ami, par l'icône, et
//     quand sa date avance — demandée au plus une fois par minute.
//
// UN REFUS N'EST PAS UNE PANNE. Un pair qui refuse notre jeton le dit
// franchement — `remote.ErrDenied` —, et la page affiche « ce serveur
// n'autorise pas l'accès » au lieu d'une liste vide ; un pair éteint se dit
// autrement.
package api

import (
	"context"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"gameflex/consoles"
	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage"
	"gameflex/storage/gamecopy"
	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// remotePrefix — ce qui distingue une référence distante d'une locale (federation.RemoteReference l'écrit).
const remotePrefix = "srv"

// parseRemoteReference défait le préfixe. ok est faux pour une référence
// locale, ce qui est le cas normal et pas une erreur.
func parseRemoteReference(reference string) (serverID int64, remote string, ok bool) {
	if !strings.HasPrefix(reference, remotePrefix) {
		return 0, "", false
	}
	rest := strings.TrimPrefix(reference, remotePrefix)
	colon := strings.Index(rest, ":")
	if colon <= 0 {
		return 0, "", false
	}
	id, err := strconv.ParseInt(rest[:colon], 10, 64)
	if err != nil {
		return 0, "", false
	}

	return id, rest[colon+1:], true
}

// copies — les copies des listings des amis, rangées avec les autres listings.
// Le dossier se fixe au premier usage : les tests posent `listingCacheDir`
// avant de construire leur serveur.
func (server *Server) copies() *remote.Copies {
	server.copiesOnce.Do(func() { server.peerCopies.Dir = listingCacheDir })

	return &server.peerCopies
}

// peerRomEntry — un jeu d'un pair, sous la forme des nôtres : la liste n'a
// qu'une sorte d'entrée, et l'origine se lit dans `Kind`/`ServerID`/`Source`.
//
// Son statut est celui que l'ami a établi chez lui, sur sa machine
// (chantier 30) : ses signalements, et le statut de sa console.
func peerRomEntry(entry federation.Entry, source, consoleID, consoleStatus string, item listing.Item) retro_files.RomEntry {
	// Jamais nil : une liste nulle fait tomber la liste des jeux (le piège
	// « System Volume Information » du 2026-09-03).
	files := item.Files
	if files == nil {
		files = []string{}
	}
	view := gamestatus.Resolve(consoleID, consoleStatus, item.Reports)

	return retro_files.RomEntry{
		Reference: federation.RemoteReference(entry.ID, item.ID),
		Title:     item.Name,
		Files:     files,
		Folder:    item.Dir,
		SizeBytes: item.Size,
		// Un jeu PC qui ne reste que par son installation se joue chez l'ami, et ne se télécharge pas (chantier 99).
		InstalledOnly: item.InstalledOnly,
		Console:       item.Console,
		Source:        firstNonEmpty(source, entry.Hostname),
		Kind:          storage.KindServer,
		Identity:      entry.Identity,
		ServerID:      entry.ID,
		Status:        &view,
		Engine:        item.Engine,
		Sources:       item.Sources,
	}
}

// servePeerRoms — les jeux d'UN pair pour UNE console : ce que montre la liste
// quand son sélecteur de source désigne ce serveur (chantier 14), lus dans la
// copie de son listing (chantier 15).
//
// Ce que le serveur montre à CE compte (chantier 107) : le serveur de sa liste
// FE, lu avec le jeton de sa connexion là-bas — les jeux des consoles qu'il y
// peut lancer.
//
// 403 quand il refuse notre jeton, 502 quand il ne répond pas : la page dit
// alors pourquoi il n'y a rien, au lieu d'une liste vide qui ne dit rien.
func (server *Server) servePeerRoms(ctx context.Context, w http.ResponseWriter, member, rawID, consoleID, query string) {
	if entry, ok := federation.MemberServer(w, server.kiosk(), member, rawID); ok {
		server.writePeerRoms(ctx, w, entry, consoleID, query, nil)
	}
}

// serveTwinRoms — les jeux d'un serveur JUMELÉ (GameFlex EX) : ceux qu'un administrateur copie dans la bibliothèque
// (Réglages avancés › Consoles › Jeux), lus avec le jeton du jumelage.
func (server *Server) serveTwinRoms(w http.ResponseWriter, r *http.Request, rawID, consoleID, query string) {
	if !auth.IsAdmin(r.Context()) {
		writeErrorCode(w, http.StatusForbidden, "admin_only", "only an administrator reads the games of a twinned server")

		return
	}
	if entry, ok := federation.ExchangeServer(w, server.kiosk(), rawID); ok {
		server.writePeerRoms(r.Context(), w, entry, consoleID, query, server.pausedCopies(consoleID))
	}
}

// writePeerRoms — la réponse des deux : les jeux d'une console chez ce serveur, d'après la copie de son listing. `paused` : les
// copies arrêtées en route, pour qui peut les relancer.
func (server *Server) writePeerRoms(ctx context.Context, w http.ResponseWriter, entry federation.Entry, consoleID, query string, paused map[string]gamecopy.Paused) {
	peer := entry.Peer()
	items, err := server.copies().Items(peer, listing.Roms, consoleID)
	if err != nil {
		refused := remote.Refusal(err)
		writeErrorCode(w, refused.Status, codeOr(refused.Code, "peer_failed"), refused.Message)

		return
	}
	header, _ := server.copies().Header(peer)

	// Par titre : la copie l'est déjà, comme tout listing.
	needle := strings.ToLower(strings.TrimSpace(query))
	// « DÉJÀ ICI » (chantier 53, #674) : le même jeu, par son identifiant, dans
	// la bibliothèque ou sur un disque interne — l'écran ne propose plus de le
	// télécharger.
	here := server.gamesHere(ctx, consoleID)
	roms := []retro_files.RomEntry{}
	for _, item := range items {
		if needle != "" && !strings.Contains(strings.ToLower(item.Name), needle) {
			continue
		}
		rom := peerRomEntry(entry, header.Name, consoleID, header.Statuses[consoleID], item)
		rom.Here = item.ID != "" && here[item.ID]
		rom.Paused = pausedOf(paused, peer.GameKey(consoleID, item.ID))
		roms = append(roms, rom)
	}
	annotateRoms(consoleID, roms)

	writeJSON(w, http.StatusOK, roms)
}

// pausedCopies — les copies d'un jeu de cette console, arrêtées en route (gamecopy.PausedIn).
func (server *Server) pausedCopies(consoleID string) map[string]gamecopy.Paused {
	if !consoles.Exists(consoleID) {
		return nil
	}

	return gamecopy.PausedIn(filepath.Join(server.retroRomsRoot(), consoleID))
}

func pausedOf(paused map[string]gamecopy.Paused, key string) *gamecopy.Paused {
	if held, found := paused[key]; found {
		return &held
	}

	return nil
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}

	return ""
}
