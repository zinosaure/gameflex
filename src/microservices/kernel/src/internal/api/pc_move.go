package api

// DÉPLACER UN JEU PC INSTALLÉ (`#1065`), depuis sa fiche dans Réglages avancés › PC et Steam › Jeux installés. Un jeu pèse
// souvent des dizaines de Go : c'est une tâche suivie, comme une suppression (`kind: move`), qui se lit dans les notifications et
// s'annule. Rien ne change tant que la copie n'est pas entière (storage/relocate) ; le jeu ne se lance pas pendant ce temps
// (docker.PCMoving).
//
//	POST /api/v1/retrogaming/storage/installs/pc/move {name, disk, to}   → 202 {name, disk, to, downloadId}

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"gameflex/facade"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/docker"
	"gameflex/storage/installs"
	"gameflex/storage/relocate"
)

// handlePCMove — l'installation `name` de l'emplacement `disk` (vide : ce serveur) part pour `to`.
func (server *Server) handlePCMove(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name string `json:"name"`
		Disk string `json:"disk"`
		To   string `json:"to"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "name est requis")

		return
	}
	name, places := strings.TrimSpace(body.Name), server.pcPlaces(r.Context())
	from, here := docker.PCPlaceNamed(places, strings.TrimSpace(body.Disk))
	to, there := docker.PCPlaceNamed(places, strings.TrimSpace(body.To))
	if !here || !there {
		writeErrorCode(w, http.StatusConflict, "installs_disk_absent", "ce disque n'est pas branché")

		return
	}
	if server.installInUse("pc", pcInstallReference(installs.InstalledDir(from.Root, "pc", name))) {
		writeErrorCode(w, http.StatusConflict, "game_running", "sa partie est en cours")

		return
	}
	if err := docker.CanMovePC(from, to, name); err != nil {
		status, code := moveRefusal(err)
		writeErrorCode(w, status, code, err.Error())

		return
	}
	by := auth.Username(r.Context())
	moveID, err := server.downloads.Start(facade.DownloadJob{
		Owner: by, Label: name, Key: "move:pc:" + from.Disk + ":" + name, Kind: "move",
		Run: func(ctx context.Context) (int, []byte) {
			err := docker.MovePC(ctx, from, to, name, func(moved, total int64) { facade.ReportPhase(ctx, "move", moved, total) })
			if err != nil {
				slog.Warn("pc game not moved", "game", name, "from", from.Disk, "to", to.Disk, "error", err)
				status, code := moveRefusal(err)

				return status, facade.ErrorBody(code, err.Error())
			}
			slog.Info("pc game moved", "game", name, "from", from.Disk, "to", to.Disk, "by", by)
			// L'emplacement de ce serveur est dans son listing ; ceux des disques se relisent.
			server.refreshConsoleRoms("pc")
			server.gamesChanged.Mark("pc")

			return http.StatusOK, facade.OKBody(map[string]any{"name": name, "disk": to.Disk})
		},
	})
	if errors.Is(err, facade.ErrDownloadPending) {
		writeErrorCode(w, http.StatusConflict, "game_moving", docker.ErrPCMoving.Error())

		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"name": name, "disk": from.Disk, "to": to.Disk, "downloadId": moveID})
}

// moveRefusal — le statut et le code d'un déplacement refusé ou manqué.
func moveRefusal(err error) (int, string) {
	var noRoom *relocate.NoRoomError
	switch {
	case errors.Is(err, installs.ErrUnknown):
		return http.StatusNotFound, "not_found"
	case errors.Is(err, docker.ErrPCAlreadyInstalled), errors.Is(err, relocate.ErrHere):
		return http.StatusConflict, "installed_there"
	case errors.Is(err, docker.ErrPCPortable):
		return http.StatusUnprocessableEntity, "portable_game"
	case errors.Is(err, docker.ErrPCMoving):
		return http.StatusConflict, "game_moving"
	case errors.Is(err, docker.ErrPCInUse):
		return http.StatusConflict, "game_running"
	case errors.As(err, &noRoom):
		return http.StatusInsufficientStorage, "disk_full"
	case errors.Is(err, relocate.ErrNoLinks):
		return http.StatusConflict, "disk_without_links"
	}

	return http.StatusInternalServerError, "storage_failed"
}
