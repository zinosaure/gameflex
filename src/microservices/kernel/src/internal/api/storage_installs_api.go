package api

// LES INSTALLATIONS DES JEUX PC (chantier 99) : ce qu'un installateur a installé, et qui ne se refait pas seul. Réglages
// › PC › Jeux installés les montre ; un jeu se désinstalle depuis sa fiche, une installation inachevée depuis la
// pré-installation de sa source. Le cache (storage_cache_api.go) ne les montre plus : les vider par Réglages › Cache,
// c'était perdre le jeu.
//
// UN JEU STEAM SE DÉSINSTALLE DANS STEAM MÊME : la page Réglages › Consoles › <console> › Installations, qui le faisait
// aussi, est retirée (le porteur, 2026-12-06 : « il faut enlever dans "Réglages › Consoles › PC › Installations", les
// installations se font que sur reglages > PC > jeux a installer », puis « Il faut aussi enlever le lien Installations
// dans settings> consoles > steam »). Une boutique n'a donc pas d'installations ici (404).

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"gameflex/consoles"
	"gameflex/kernel/internal/docker"
	"gameflex/storage/installs"
	"github.com/go-chi/chi/v5"
)

// Les natures d'une installation, ce que l'écran en dit.
const (
	installKindGame   = "game"   // un jeu installé
	installKindPrefix = "prefix" // le préfixe d'un jeu PC lancé tel quel, ou d'une installation inachevée
)

// installEntry — une installation telle que l'écran la montre.
type installEntry struct {
	// Name — ce que la désinstallation reçoit : le dossier du jeu sous installs/pc.
	Name  string `json:"name"`
	Title string `json:"title"`
	// Reference — la référence du jeu dans la bibliothèque (storage.RomID) : sa pochette, ses métadonnées. Vide pour un
	// préfixe d'avant le chantier 99 qui n'a pas encore été relancé.
	Reference string `json:"reference,omitempty"`
	Kind      string `json:"kind"`
	SizeBytes int64  `json:"sizeBytes"`
	// Disk — l'emplacement d'une installation PC (chantier 99) : le disque interne où elle est ; vide, ce serveur. Ce
	// que la désinstallation reçoit avec Name.
	Disk string `json:"disk,omitempty"`
	// InUse — sa partie tourne : il ne se désinstalle pas.
	InUse bool `json:"inUse"`
	// Portable — un jeu sans installateur : il se lance depuis sa source, là où elle est.
	Portable bool `json:"portable,omitempty"`
	// Moving — il est en train de partir pour un autre disque (pc_move.go).
	Moving bool `json:"moving,omitempty"`
}

// handleStorageInstalls — GET /api/v1/retrogaming/storage/installs/{consoleId}.
func (server *Server) handleStorageInstalls(w http.ResponseWriter, r *http.Request) {
	consoleID := chi.URLParam(r, "consoleId")
	if !hasInstallsHere(consoleID) {
		writeErrorCode(w, http.StatusNotFound, "not_found", "cette console n'a pas d'installations")

		return
	}
	entries := []installEntry{}
	for _, place := range server.pcPlaces(r.Context()) {
		entries = append(entries, pcInstalls(place, consoleID)...)
	}
	var total int64
	for index := range entries {
		entries[index].InUse = server.installInUse(consoleID, entries[index].Reference)
		total += entries[index].SizeBytes
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"consoleId": consoleID, "console": consoleDisplayName(consoleID), "sizeBytes": total, "entries": entries,
	})
}

// handleStorageInstallsDelete — DELETE /api/v1/retrogaming/storage/installs/{consoleId}?name=…[&disk=…] : un jeu PC à
// son emplacement (`disk` vide : ce serveur).
//
// Refusé pendant une partie de ce jeu (409). Les profils des comptes restent (saves/) : réinstallé, le jeu retrouve
// les sauvegardes.
func (server *Server) handleStorageInstallsDelete(w http.ResponseWriter, r *http.Request) {
	consoleID := chi.URLParam(r, "consoleId")
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if !hasInstallsHere(consoleID) {
		writeErrorCode(w, http.StatusNotFound, "not_found", "cette console n'a pas d'installations")

		return
	}
	if name == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "name est requis")

		return
	}
	place, ok := docker.PCPlaceNamed(server.pcPlaces(r.Context()), strings.TrimSpace(r.URL.Query().Get("disk")))
	if !ok {
		writeErrorCode(w, http.StatusConflict, "installs_disk_absent", "ce disque n'est pas branché")

		return
	}
	prefix := installs.InstalledDir(place.Root, consoleID, name)
	if server.installInUse(consoleID, pcInstallReference(prefix)) {
		writeErrorCode(w, http.StatusConflict, "game_running", "sa partie est en cours")

		return
	}
	if docker.PCMoving(prefix) {
		writeErrorCode(w, http.StatusConflict, "game_moving", docker.ErrPCMoving.Error())

		return
	}
	err := installs.RemoveInstalled(place.Root, consoleID, name)
	if errors.Is(err, installs.ErrUnknown) {
		writeErrorCode(w, http.StatusNotFound, "not_found", "installation inconnue")

		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", err.Error())

		return
	}
	server.refreshConsoleRoms(consoleID)

	writeJSON(w, http.StatusOK, map[string]any{"consoleId": consoleID, "name": name, "removed": true})
}

// hasInstallsHere — une console dont les installations se montrent et se retirent ici : une console qui installe ses
// jeux (le PC), pas une boutique (Steam, qui les gère lui-même).
func hasInstallsHere(consoleID string) bool {
	return consoles.HasInstalls(consoleID) && !consoles.IsStore(consoleID)
}

// installInUse — une partie de cette console tient-elle l'installation de ce jeu ? Une boutique est tenue en entier
// par sa partie ; un jeu PC par la sienne, et toute partie PC quand on ne sait pas de quel jeu il s'agit.
func (server *Server) installInUse(consoleID, reference string) bool {
	if server.manager == nil {
		return false
	}
	for _, session := range server.manager.List() {
		if session.Console != consoleID {
			continue
		}
		if consoles.IsStore(consoleID) || reference == "" || session.Reference == reference {
			return true
		}
	}

	return false
}

// pcInstalls — les installations d'une console PC à un emplacement : un préfixe par jeu, un jeu installé quand son
// installateur a fini ou qu'il n'en a pas.
func pcInstalls(place docker.PCPlace, consoleID string) []installEntry {
	names, dirs := installs.Installed(place.Root, consoleID), []string{}
	for _, name := range names {
		dirs = append(dirs, installs.InstalledDir(place.Root, consoleID, name))
	}
	sizes := installedSizes(consoleID, dirs)
	entries := []installEntry{}
	for index, name := range names {
		dir := dirs[index]
		shown := installEntry{Name: name, Title: name, Reference: pcInstallReference(dir), Kind: installKindPrefix, SizeBytes: sizes[dir], Disk: place.Disk, Moving: docker.PCMoving(dir)}
		for _, marker := range []string{docker.PCInstalledFile, docker.PCPortableFile} {
			if _, err := os.Stat(filepath.Join(dir, marker)); err == nil {
				shown.Kind, shown.Portable = installKindGame, marker == docker.PCPortableFile
			}
		}
		entries = append(entries, shown)
	}

	return entries
}

// pcInstallReference — la référence de bibliothèque d'une installation PC, de sa source (docker.PCSourceFile) ; vide
// sans elle.
func pcInstallReference(dir string) string {
	return docker.PCInstallation{Source: docker.PCInstallSource(dir)}.Reference()
}
