package api

// METTRE À JOUR LES ÉMULATEURS RÉTRO (`#1069`, issue #220 ; le porteur, 2026-12-30, à la question « émulateur par émulateur, ou aussi “Tout mettre à
// jour” ? » : « Tout mettre à jour ») : la même commande pour un seul ou pour tous, l'un après l'autre, chez la source officielle. Celui d'avant
// reste à côté, et l'on y revient d'un geste (gameflex/libretro/nightly). Un émulateur de console récente n'en est pas : sa version va avec celle de
// GameFlex (chantier 63).
//
//	GET  /api/v1/retrogaming/storage/cores/updates[?consoleId=]        {cores: [{consoleId, core, latest, previous}], sourceReached}
//	POST /api/v1/retrogaming/storage/cores/previous {consoleId, core}  la version d'avant reprend sa place
//	la route `coreUpdates` de la commande `download` (facade_ws.go)    {cores: [{consoleId, core}]} → {updated, failed: [{consoleId, core, code}]}

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strings"

	"gameflex/consoles"
	"gameflex/facade"
	"gameflex/kernel/internal/retro_files"
	"gameflex/libretro/coreabi"
	"gameflex/libretro/nightly"
	"gameflex/storage"
	"gameflex/storage/listing"
)

// installedCore — un cœur d'ici, avec les fichiers qu'il a : sa version Linux, et celle des téléphones de ce serveur.
func (server *Server) installedCore(consoleID, name string) nightly.Core {
	core := nightly.Core{ConsoleID: consoleID, Name: name}
	for _, variant := range []struct {
		file, source string
		download     func(ctx context.Context, url, target string) (int64, error)
	}{
		{retro_files.CoreFileName(name), coreBuildbotURL(name), downloadCore},
		{retro_files.AndroidCoreFileName(name), coreAndroidBuildbotURL(name), downloadAndroidCore},
	} {
		path := filepath.Join(server.retroCoresRoot(), consoleID, variant.file)
		if nightly.Version(path) == "" {
			continue
		}
		core.Files = append(core.Files, nightly.File{Path: path, Source: variant.source, Replace: func(ctx context.Context) error {
			_, err := variant.download(ctx, variant.source, path)

			return err
		}})
	}

	return core
}

// installedCores — les cœurs rétro d'ici, ceux d'une console quand on la nomme.
func (server *Server) installedCores(only string) []nightly.Core {
	cores := []nightly.Core{}
	for _, console := range consoles.All() {
		if console.Method != consoles.MethodRetroGaming || (only != "" && console.ID != only) {
			continue
		}
		for _, name := range consoles.CoresFor(console.ID) {
			if core := server.installedCore(console.ID, name); len(core.Files) > 0 {
				cores = append(cores, core)
			}
		}
	}

	return cores
}

func (server *Server) handleCoreUpdates(w http.ResponseWriter, r *http.Request) {
	states, reached := nightly.States(r.Context(), server.installedCores(strings.ToLower(strings.TrimSpace(r.URL.Query().Get("consoleId")))))
	writeJSON(w, http.StatusOK, map[string]any{"cores": states, "sourceReached": reached})
}

// coreRef — un cœur, tel que la page le nomme.
type coreRef struct {
	ConsoleID string `json:"consoleId"`
	Core      string `json:"core"`
}

type coreFailure struct {
	coreRef
	Code string `json:"code"`
}

// handleCoresUpdate — chacun son tour. Un seul montre ses octets ; plusieurs, combien sont faits. Tous en échec, la réponse est celle du premier.
func (server *Server) handleCoresUpdate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Cores []coreRef `json:"cores"`
	}
	if json.NewDecoder(r.Body).Decode(&body) != nil || len(body.Cores) == 0 {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "cores is required")

		return
	}
	cores := []nightly.Core{}
	for _, wanted := range body.Cores {
		core := server.installedCore(wanted.ConsoleID, wanted.Core)
		if !coreBelongsTo(wanted.ConsoleID, wanted.Core) || len(core.Files) == 0 {
			writeErrorCode(w, http.StatusNotFound, "not_found", "ce fichier n'est pas installé ici")

			return
		}
		cores = append(cores, core)
	}

	ctx, step := r.Context(), func(int) {}
	if len(cores) > 1 {
		ctx, step = facade.Untracked(ctx), func(done int) { facade.ReportPhase(r.Context(), "update", int64(done), int64(len(cores))) }
	}
	updated, failures := nightly.UpdateAll(ctx, cores, step)
	answer := struct {
		Updated []coreRef     `json:"updated"`
		Failed  []coreFailure `json:"failed"`
	}{Updated: []coreRef{}, Failed: []coreFailure{}}
	for _, core := range updated {
		answer.Updated = append(answer.Updated, coreRef{core.ConsoleID, core.Name})
		storage.AdoptParentOwner(nightly.Folder(core.Files[0].Path))
		// SES FICHIERS SUIVENT (biosdir, `#1059`) : ceux de Dolphin et de PPSSPP se refont avec eux. Sans eux, il garde ceux qu'il avait.
		server.completeCore(ctx, listing.Cores, core.Name)
	}
	for _, failure := range failures {
		_, code := coreRefusal(failure.Err)
		answer.Failed = append(answer.Failed, coreFailure{coreRef{failure.Core.ConsoleID, failure.Core.Name}, code})
	}
	if len(updated) == 0 && len(failures) > 0 {
		status, code := coreRefusal(failures[0].Err)
		writeErrorCode(w, status, code, failures[0].Err.Error())

		return
	}
	writeJSON(w, http.StatusOK, answer)
}

// coreRefusal — pourquoi un cœur n'est pas arrivé. UNE INCOMPATIBILITÉ N'EST PAS UNE PANNE : le fichier est arrivé entier, il est seulement trop
// récent pour l'image de session. 412, sous son code : la page dit que cette version ne tourne pas ici, au lieu d'un échec à réessayer.
func coreRefusal(err error) (status int, code string) {
	if errors.Is(err, coreabi.ErrIncompatible) {
		return http.StatusPreconditionFailed, "emulator_incompatible"
	}

	return http.StatusBadGateway, "download_failed"
}

func (server *Server) handleCorePrevious(w http.ResponseWriter, r *http.Request) {
	var wanted coreRef
	if json.NewDecoder(r.Body).Decode(&wanted) != nil || !coreBelongsTo(wanted.ConsoleID, wanted.Core) {
		writeErrorCode(w, http.StatusBadRequest, "emulator_unknown", "this core is not declared for this console")

		return
	}
	switch err := nightly.RestoreCore(server.installedCore(wanted.ConsoleID, wanted.Core)); {
	case errors.Is(err, nightly.ErrNoPrevious):
		writeErrorCode(w, http.StatusNotFound, "not_found", err.Error())
	case err != nil:
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", err.Error())
	default:
		writeJSON(w, http.StatusOK, wanted)
	}
}
