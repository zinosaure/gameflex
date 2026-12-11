package api

// LES DISQUES ET LA SÉRIE DE CHAQUE JEU DE LA LISTE (chantier 49) — posés sur
// GET /api/v1/retrogaming/{consoleId}/roms, quelle que soit la source (la
// bibliothèque, un disque interne, un ami). La règle est partagée avec le
// téléphone depuis le chantier 57 (`#716`) : gameflex/metadata, rom_groups.go.

import (
	"context"

	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
	"gameflex/metadata"
)

func annotateRoms(consoleID string, roms []retro_files.RomEntry) {
	groups := metadata.GroupRoms(consoleID, len(roms), func(index int) (string, string) {
		return roms[index].Reference, roms[index].Title
	})
	for index := range roms {
		roms[index].RomGroups = groups[index]
	}
}

// withInstalledCores — l'émulateur de l'installation de chaque jeu PC de cette liste, d'après son correctif
// (RomEntry.InstalledWith) : la fiche le montre verrouillé, et le lancement le prend de toute façon.
func (server *Server) withInstalledCores(ctx context.Context, consoleID string, roms []retro_files.RomEntry) {
	if consoleID != "pc" || len(roms) == 0 {
		return
	}
	references := make([]string, len(roms))
	for index := range roms {
		references[index] = roms[index].Reference
	}
	var patchDirs []string
	for _, disk := range server.disks(ctx) {
		if disk.Present {
			patchDirs = append(patchDirs, disk.Section("patches"))
		}
	}
	cores := docker.PCInstalledCores(paramsRoot, patchDirs, references)
	for index := range roms {
		roms[index].InstalledWith = cores[roms[index].Reference]
	}
}
