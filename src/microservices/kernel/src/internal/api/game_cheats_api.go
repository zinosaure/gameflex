package api

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"

	"gameflex/consoles"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/docker"
	"gameflex/libretro/cheats"
	"gameflex/metadata"
	"gameflex/storage"
)

// LES CODES DE TRICHE D'UN JEU (`#884`, chantier 102, lot 2) — son dossier, `cheats/<console>/<gameid>/` à la racine du
// serveur, et les codes de libretro-database qu'on y télécharge sur demande : `libretro.txt`, à côté des fichiers des
// comptes, que la partie lit et range (cheats.Load, cheats.Save). À tout membre qui peut lancer le jeu (décision 2 du
// porteur, 2026-12-08 : « Les membres ») ; rien n'y est allumé, l'activation se fait dans la partie.
//
//	GET  /api/v1/retrogaming/{consoleId}/roms/{ref}/cheats[?disk=<disque>&core=<cœur>]
//	POST /api/v1/retrogaming/{consoleId}/roms/{ref}/cheats/download[?disk=<disque>&core=<cœur>&source=server:<id>]
//
// Le GET rend l'état du dossier (cheats.State). Le POST télécharge, ou retélécharge, les codes de la version exacte du jeu
// (metadata.LibretroCheats) : `libretro.txt` est remplacé entier, écrit à côté puis renommé, et les autres fichiers ne
// sont jamais touchés ; il rend l'état d'après. 404 `no_cheats` si libretro-database n'a pas de codes pour cette
// version ; 502 `source_unavailable` si elle n'a pas pu être lue. Un jeu fédéré prend les codes de son serveur (lot 4) :
// 409 `federated_game` (metadataGame). L'état, la fusion et le verrou sont ceux du paquet partagé (cheats.ReadState,
// cheats.Merge, cheats.LockFolder), que le kernel du téléphone sert aussi (lot 4).
//
// `source=server:<id>` télécharge depuis un de mes serveurs fédérés au lieu de libretro-database (le porteur,
// 2026-12-09 : « télécharger depuis Libreto, télécharger depuis (nom de la fédération) ») : toute sa liste du jeu,
// rangée dans `server-<id>.txt` (cheats.Borrow, lend.go du paquet partagé). 404 `peer_no_cheats` s'il n'en a pas pour
// ce jeu ; 403 `peer_denied` s'il refuse notre jeton ; 404 `peer_cheats_not_lending` pour une version qui ne prête pas
// encore ses codes ; 502 `peer_unreachable` s'il ne répond pas.

func (server *Server) handleGameCheats(w http.ResponseWriter, r *http.Request) {
	consoleID, reference, gamePath, _, ok := server.metadataGame(w, r)
	if !ok {
		return
	}
	dir := cheats.Folder(server.storageRoot, consoleID, metadata.GameKey(gamePath, reference))
	writeJSON(w, http.StatusOK, cheatsState(dir, consoleID, r.URL.Query().Get("core")))
}

func (server *Server) handleGameCheatsDownload(w http.ResponseWriter, r *http.Request) {
	consoleID, reference, gamePath, roots, ok := server.metadataGame(w, r)
	if !ok {
		return
	}
	core := r.URL.Query().Get("core")
	if !cheats.Supported(consoleID, core) {
		writeErrorCode(w, http.StatusConflict, "cheats_unsupported", "this game's emulator does not apply cheats")

		return
	}
	gameKey := metadata.GameKey(gamePath, reference)
	dir := cheats.Folder(server.storageRoot, consoleID, gameKey)
	if serverID, fromServer := strings.CutPrefix(r.URL.Query().Get("source"), "server:"); fromServer {
		server.downloadPeerCheats(w, r, serverID, consoleID, gameKey, dir, core)

		return
	}
	defer cheats.LockFolder(dir)()

	contents, err := metadata.LibretroCheats(r.Context(), roots.Server, consoleID, gamePath, reference,
		server.playedCopy(r.Context(), auth.Username(r.Context()), consoleID, reference, gamePath, r.URL.Query().Get("language")))
	if errors.Is(err, metadata.ErrNoCheats) {
		writeErrorCode(w, http.StatusNotFound, "no_cheats", "libretro-database has no cheats for this version of the game")

		return
	}
	if err != nil {
		slog.Warn("codes de triche : libretro-database", "console", consoleID, "jeu", reference, "error", err)
		writeErrorCode(w, http.StatusBadGateway, "source_unavailable", "libretro-database could not be reached: "+err.Error())

		return
	}
	// Les fichiers de chaque appareil en une liste ; un code déjà lu est sauté.
	list := cheats.Merge(contents)
	if len(list) == 0 {
		writeErrorCode(w, http.StatusNotFound, "no_cheats", "libretro-database has no cheats for this version of the game")

		return
	}
	file := filepath.Join(dir, cheats.LibretroFile)
	err = docker.EnsureCheatsFolder(dir)
	if err == nil {
		err = cheats.WriteFile(file, list)
	}
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "cheats_write", "cheats: "+err.Error())

		return
	}
	storage.AdoptParentOwner(file)
	slog.Info("codes de triche téléchargés", "console", consoleID, "jeu", reference, "codes", len(list), "fichiers", len(contents))
	writeJSON(w, http.StatusOK, cheatsState(dir, consoleID, core))
}

// downloadPeerCheats — les codes du jeu chez le serveur fédéré `rawID` de mon registre, rangés dans son fichier ; rend
// l'état d'après.
func (server *Server) downloadPeerCheats(w http.ResponseWriter, r *http.Request, rawID, consoleID, gameKey, dir, core string) {
	peer, entry, found := server.metadataPeerNamed(w, rawID)
	if !found {
		return
	}
	lender, lends := peer.Client.(cheats.Lender)
	if !lends {
		writeErrorCode(w, http.StatusBadGateway, "peer_unreachable", "this federated server has no usable client")

		return
	}
	list, err := cheats.Borrow(r.Context(), lender, consoleID, gameKey)
	switch {
	case errors.Is(err, fs.ErrPermission):
		writeErrorCode(w, http.StatusForbidden, "peer_denied", peer.Name+": this federated server refuses our token")

		return
	case errors.Is(err, fs.ErrNotExist):
		writeErrorCode(w, http.StatusNotFound, "peer_cheats_not_lending", peer.Name+": this federated server does not lend its cheats yet")

		return
	case err != nil:
		slog.Warn("codes de triche : serveur fédéré", "serveur", peer.Name, "console", consoleID, "jeu", gameKey, "error", err)
		writeErrorCode(w, http.StatusBadGateway, "peer_unreachable", peer.Name+": "+err.Error())

		return
	case len(list) == 0:
		writeErrorCode(w, http.StatusNotFound, "peer_no_cheats", peer.Name+" has no cheats for this game")

		return
	}
	defer cheats.LockFolder(dir)()
	file := filepath.Join(dir, cheats.ServerFile(entry.ID))
	err = docker.EnsureCheatsFolder(dir)
	if err == nil {
		err = cheats.WriteFile(file, list)
	}
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "cheats_write", "cheats: "+err.Error())

		return
	}
	storage.AdoptParentOwner(file)
	slog.Info("codes de triche téléchargés d'un serveur fédéré", "serveur", peer.Name, "console", consoleID, "jeu", gameKey, "codes", len(list))
	writeJSON(w, http.StatusOK, cheatsState(dir, consoleID, core))
}

// handleFederationCheats — GET /api/v1/federation/cheats/{consoleId}/{gameId} : LES CODES D'UN JEU, PRÊTÉS À UN PAIR,
// sous la portée du catalogue comme ses fiches (catalogRoutes) — toute la liste de son dossier, sans le fichier qui porte
// chaque code (cheats.Lent). Le jeu se désigne par son `gameId`, que le dossier porte : un jeu sans codes prête une liste
// vide. En lecture seule.
func (server *Server) handleFederationCheats(w http.ResponseWriter, r *http.Request) {
	consoleID, gameKey := r.PathValue("consoleId"), r.PathValue("gameId")
	if !consoles.Exists(consoleID) {
		writeErrorCode(w, http.StatusBadRequest, "console_unknown", "unknown console")

		return
	}
	if !cheats.ValidGameKey(gameKey) {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid game id")

		return
	}
	list, err := cheats.Lent(cheats.Folder(server.storageRoot, consoleID, gameKey))
	if err != nil {
		slog.Warn("codes de triche prêtés : lecture du dossier", "console", consoleID, "jeu", gameKey, "error", err)
	}
	writeJSON(w, http.StatusOK, list)
}

// LES CODES EUX-MÊMES, HORS D'UNE PARTIE (`#902`, Réglages › Consoles › un jeu › Codes de triche ; le porteur,
// 2026-12-08 : « à rajouter la page cheats code dans settings/consoles/games/(gameid) ») :
//
//	GET    /api/v1/retrogaming/{consoleId}/roms/{ref}/cheats/codes[?disk=<disque>]
//	POST   /api/v1/retrogaming/{consoleId}/roms/{ref}/cheats/codes[?disk=<disque>&core=<cœur>]   {code, description}
//	DELETE /api/v1/retrogaming/{consoleId}/roms/{ref}/cheats/codes?code=<code>[&disk=<disque>]
//
// Le GET rend la liste du jeu pour ce compte (cheats.Load) : chaque code, son fichier, s'il est à lui. Le POST ajoute un
// code au fichier du compte, `<compte>.txt`, éteint (cheats.Add) ; le DELETE en retire un (cheats.Remove). Tous deux
// rendent la liste relue. Aucun code ne s'allume d'ici : l'activation se fait dans la partie (décision du chantier 102).
// 400 `bad_cheat` (vide, trop long), 409 `cheat_exists` (déjà dans la liste), 404 `not_your_cheat` (un code de la base
// ou d'un autre compte), 409 `cheats_unsupported` pour un ajout quand l'émulateur n'applique pas de codes. À tout membre,
// comme la partie. Les règles sont au paquet partagé, que le kernel du téléphone sert aussi (game_cheats.go).

func (server *Server) handleGameCheatCodes(w http.ResponseWriter, r *http.Request) {
	consoleID, reference, gamePath, _, ok := server.metadataGame(w, r)
	if !ok {
		return
	}
	dir, activation, username := server.cheatPlaces(r, consoleID, gamePath, reference)
	list, err := cheats.Load(dir, activation, username)
	if err != nil {
		slog.Warn("codes de triche : lecture du dossier", "dossier", dir, "error", err)
	}
	if list == nil {
		list = []cheats.Cheat{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (server *Server) handleGameCheatAdd(w http.ResponseWriter, r *http.Request) {
	consoleID, reference, gamePath, _, ok := server.metadataGame(w, r)
	if !ok {
		return
	}
	if !cheats.Supported(consoleID, r.URL.Query().Get("core")) {
		writeErrorCode(w, http.StatusConflict, "cheats_unsupported", "this game's emulator does not apply cheats")

		return
	}
	var body struct {
		Code        string `json:"code"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid JSON body")

		return
	}
	dir, activation, username := server.cheatPlaces(r, consoleID, gamePath, reference)
	defer cheats.LockFolder(dir)()
	if err := docker.EnsureCheatsFolder(dir); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "cheats_write", "cheats: "+err.Error())

		return
	}
	list, err := cheats.Add(dir, activation, username, body.Code, body.Description)
	writeCheatChange(w, list, err, dir, username)
}

func (server *Server) handleGameCheatRemove(w http.ResponseWriter, r *http.Request) {
	consoleID, reference, gamePath, _, ok := server.metadataGame(w, r)
	if !ok {
		return
	}
	dir, activation, username := server.cheatPlaces(r, consoleID, gamePath, reference)
	defer cheats.LockFolder(dir)()
	list, err := cheats.Remove(dir, activation, username, r.URL.Query().Get("code"))
	writeCheatChange(w, list, err, dir, username)
}

// cheatPlaces — le dossier des codes d'un jeu, le fichier de ce que le compte de la requête y a allumé, et ce compte.
func (server *Server) cheatPlaces(r *http.Request, consoleID, gamePath, reference string) (dir, activation, username string) {
	gameKey := metadata.GameKey(gamePath, reference)
	username = auth.Username(r.Context())

	return cheats.Folder(server.storageRoot, consoleID, gameKey), cheats.ActivationFile(server.retroSavesRoot(), username, consoleID, gameKey), username
}

// writeCheatChange — la réponse d'un ajout ou d'un retrait. Réussi, le fichier du compte (réécrit à côté puis renommé,
// donc neuf) prend le propriétaire du dossier du jeu, comme `libretro.txt`. Le fichier d'activation reste à celui du
// kernel, comme quand la partie l'écrit.
func writeCheatChange(w http.ResponseWriter, list []cheats.Cheat, err error, dir, username string) {
	switch {
	case errors.Is(err, cheats.ErrEmpty), errors.Is(err, cheats.ErrTooLong):
		writeErrorCode(w, http.StatusBadRequest, "bad_cheat", err.Error())
	case errors.Is(err, cheats.ErrExists):
		writeErrorCode(w, http.StatusConflict, "cheat_exists", err.Error())
	case errors.Is(err, cheats.ErrNotYours):
		writeErrorCode(w, http.StatusNotFound, "not_your_cheat", err.Error())
	case err != nil:
		writeErrorCode(w, http.StatusInternalServerError, "cheats_write", "cheats: "+err.Error())
	default:
		storage.AdoptParentOwner(filepath.Join(dir, cheats.OwnFile(username)))
		writeJSON(w, http.StatusOK, list)
	}
}

// cheatsState — l'état du dossier pour la page (cheats.ReadState) ; un fichier illisible se dit au journal.
func cheatsState(dir, consoleID, core string) cheats.State {
	state, err := cheats.ReadState(dir, cheats.Supported(consoleID, core))
	if err != nil {
		slog.Warn("codes de triche : lecture du dossier", "dossier", dir, "error", err)
	}

	return state
}
