package api

// L'EMPLACEMENT DE STEAM (chantier 99 ; Réglages › PC › Steam). Le porteur, 2026-12-06 : « Pour Steam, ce serait le même
// concept de préinstall quand on lance la première configuration. Ça nous demande où on veut stocker les jeux, sur quel
// disque. Mais par contre, on a la possibilité de changer le pointage du disque par la suite sans devoir tout
// réinstaller. Avec les conditions légales de Steam bien sûr. »
//
// Steam (son client, ses jeux, le compte qu'il garde connecté) vit sous installs/steam du dossier de ce serveur, ou d'un
// disque interne présent. La première connexion le choisit ; changer ensuite ne déplace rien : le Steam de l'emplacement
// choisi devient celui de ce serveur — ses jeux et son compte, ou un Steam neuf où l'on se reconnecte. Toujours un seul
// compte Steam par serveur. Gardé dans databases/steam.json, lu au démarrage (LoadSteamPlace).
//
//	GET /api/v1/steam/place   l'emplacement, choisi ou non, et ceux qu'on peut choisir avec leur place
//	PUT /api/v1/steam/place   {disk} — vide : le dossier de ce serveur ; administration

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
	"gameflex/storage"
)

var steamPlaceMu sync.Mutex

// steamPlaceFile — ce qui est gardé : le disque, vide pour le dossier de ce serveur.
type steamPlaceFile struct {
	Disk string `json:"disk"`
}

func steamPlacePath(root string) string {
	return filepath.Join(root, "databases", "steam.json")
}

// LoadSteamPlace — l'emplacement enregistré, mis en vigueur au démarrage ; sans fichier, rien n'est choisi. Un disque
// débranché reste choisi : Steam revient avec lui, et ne se lance pas en attendant (docker.ErrInstallsDiskAbsent).
func LoadSteamPlace(root string) {
	raw, err := os.ReadFile(steamPlacePath(root))
	if errors.Is(err, fs.ErrNotExist) {
		return
	}
	var saved steamPlaceFile
	if err == nil {
		err = json.Unmarshal(raw, &saved)
	}
	if err != nil {
		slog.Warn("steam place unreadable: Steam is not configured", "error", err)

		return
	}
	config.SetSteamOn(saved.Disk)
}

// steamRoot — la racine sous laquelle vit Steam (docker.SteamRoot).
func (server *Server) steamRoot() string {
	return docker.SteamRoot(server.storageRoot)
}

// handleGetSteamPlace — GET /api/v1/steam/place.
func (server *Server) handleGetSteamPlace(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"configured": config.SteamConfigured(), "disk": config.SteamOn(), "places": server.installsPlaces(r.Context()),
	})
}

// handlePutSteamPlace — PUT /api/v1/steam/place {disk}. Un disque débranché est refusé, comme un changement
// pendant une partie Steam (Steam tient ses fichiers).
func (server *Server) handlePutSteamPlace(w http.ResponseWriter, r *http.Request) {
	var wanted steamPlaceFile
	if err := json.NewDecoder(r.Body).Decode(&wanted); err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid request body")

		return
	}
	wanted.Disk = strings.TrimSpace(wanted.Disk)
	if _, ok := docker.PCPlaceNamed(server.pcPlaces(r.Context()), wanted.Disk); !ok {
		writeErrorCode(w, http.StatusConflict, "installs_disk_absent", "ce disque n'est pas branché")

		return
	}
	if server.installInUse("steam", "") {
		writeErrorCode(w, http.StatusConflict, "game_running", "une partie Steam est en cours")

		return
	}

	steamPlaceMu.Lock()
	defer steamPlaceMu.Unlock()
	if err := writeSteamPlace(server.storageRoot, wanted); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", err.Error())

		return
	}
	config.SetSteamOn(wanted.Disk)
	slog.Info("steam place set", "disk", wanted.Disk, "by", auth.Username(r.Context()))
	// Les jeux Steam de la bibliothèque sont ceux de cet emplacement.
	server.refreshConsoleRoms("steam")
	server.handleGetSteamPlace(w, r)
}

func writeSteamPlace(root string, place steamPlaceFile) error {
	path := steamPlacePath(root)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	encoded, err := json.MarshalIndent(place, "", "  ")
	if err != nil {
		return err
	}
	temporary := path + ".part"
	if err := os.WriteFile(temporary, encoded, 0o644); err != nil {
		return err
	}
	if err := os.Rename(temporary, path); err != nil {
		return err
	}
	storage.AdoptParentOwner(path)

	return nil
}
