package api

import (
	"net/http"

	"gameflex/emuparams"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/manager"
)

// LE PRÉRÉGLAGE D'UN JEU (chantier 95, P4) — ce que sa fiche montre avant « Jouer » : les champs que ce jeu peut changer
// pour un lancement (la résolution de la console…) et les modifications de son correctif de code, chacun à la valeur
// que le jeu lancerait (emuparams.GameForm). Le choix fait dans la fiche part avec le lancement (`choices`, handleLaunch),
// qui le revalide.
//
//	GET /api/v1/retrogaming/{consoleId}/roms/{ref}/preset?core=<cœur>[&disk=<disque>]
//
// Pour un jeu d'ici, à tout joueur : un jeu fédéré garde la fiche de son serveur (metadataGame le refuse). Sans
// paramètres pour cet émulateur (une console rétro, un émulateur que GameFlex ne règle pas) : 404 `no_preset`.
func (server *Server) handleGamePreset(w http.ResponseWriter, r *http.Request) {
	consoleID, reference, gamePath, _, ok := server.metadataGame(w, r)
	if !ok {
		return
	}
	ref, ok := docker.EmulatorParamsRef(consoleID, server.streamexCoreFor(consoleID, r.URL.Query().Get("core")))
	if !ok {
		writeErrorCode(w, http.StatusNotFound, "no_preset", "this game's emulator has no settings to choose")

		return
	}
	// Les correctifs de la bibliothèque, puis ceux de chaque disque interne présent, comme au lancement.
	var patchDirs []string
	for _, disk := range server.disks(r.Context()) {
		if disk.Present {
			patchDirs = append(patchDirs, disk.Section("patches"))
		}
	}
	store := emuparams.Store{Root: paramsRoot, PatchDirs: patchDirs}
	writeJSON(w, http.StatusOK, store.GameForm(ref, manager.GameEngine(consoleID, gamePath, reference), manager.GamePatchID(consoleID, gamePath, reference)))
}
