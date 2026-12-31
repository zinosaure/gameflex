package api

// CE QU'ON POSE À LA MAIN APPARAÎT DE LUI-MÊME (chantier 111, `#1038` ; le porteur, 2026-12-28 : « tout me convient ») : un jeu copié
// dans `roms/snes/`, un BIOS, un émulateur, un correctif, dans le dossier de ce serveur ou sur un de ses disques. Il attendait
// « Tout rescanner ». Le système prévient (storage/folderwatch), la section touchée se relit, et les pages ouvertes le
// savent :
//
//   - le sujet `library` du canal (facade_ws.go) : par console, l'instant où ses jeux ont changé. Tout ce qui écrit la
//     bibliothèque le fait avancer (un téléchargement, une suppression, un rescan), pas seulement un fichier posé ;
//   - au démarrage, ce qui a été posé pendant que le serveur était arrêté (refreshSelf de chaque section).
//
// OÙ LE POSER, les pages « Ajouter un jeu » et « BIOS » le disent : ces dossiers tels que cette machine les voit, pas le
// conteneur.
//
//	GET /api/v1/retrogaming/storage/folders   (administration) {roms, bios}

import (
	"context"
	"log/slog"
	"maps"
	"net/http"
	"slices"

	"gameflex/consoles"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage/folderwatch"
	"gameflex/storage/listing"
)

// droppedSections — ce qu'une personne pose elle-même ; les paramètres s'écrivent depuis GameFlex.
var droppedSections = []string{listing.Roms, listing.Bios, listing.Cores, listing.Patches}

// startLibraryWatch — au démarrage, avant de relire la bibliothèque : ce qui se pose pendant la lecture se voit aussi.
func (server *Server) startLibraryWatch() {
	watcher, err := folderwatch.Start(server.filesDropped)
	if err != nil {
		slog.Warn("files dropped in the library are not followed: rescan after copying", "error", err)

		return
	}
	server.watch.Store(watcher)
	for _, section := range droppedSections {
		watcher.Follow(server.selfFolder(section))
	}
	// Regarder les disques les suit (followDisks).
	server.presentDisks(context.Background())
}

// followDisks — les disques présents, chaque fois que le kernel les regarde : un disque branché se suit aussitôt.
func (server *Server) followDisks(disks []docker.InternalDisk) {
	watcher := server.watch.Load()
	if watcher == nil {
		return
	}
	for _, disk := range disks {
		for _, section := range droppedSections {
			watcher.Follow(disk.Section(section))
		}
	}
}

// selfFolder — le dossier d'une section de ce serveur (selfRoots).
func (server *Server) selfFolder(section string) string {
	roots := server.selfRoots()

	return map[string]string{listing.Roms: roots.Roms, listing.Bios: roots.Bios, listing.Cores: roots.Cores, listing.Patches: roots.Patches}[section]
}

// gamesMoved — les jeux de ces consoles ont changé sans que GameFlex l'ait écrit ni que le système l'ait dit : une page l'a
// découvert (retro_files.OnChange), et une relecture plus longue que sa patience a fini après elle.
func (server *Server) gamesMoved(consoleIDs []string) {
	for _, consoleID := range consoleIDs {
		if consoles.Exists(consoleID) {
			server.refreshConsoleRoms(consoleID)
		}
	}
	server.gamesChanged.Mark(consoles.WithShowing(consoleIDs)...)
}

// sizesArrived — ce que pèsent des jeux de cette console est arrivé après que sa liste est partie (storage/foldersize) : le
// listing le prend, un ami aussi, et les pages ouvertes la relisent.
func (server *Server) sizesArrived(consoleID string) {
	retro_files.CatalogsWeighed(consoleID)
	server.gamesMoved([]string{consoleID})
}

// filesDropped — une section où l'on vient de poser, de retirer ou de renommer quelque chose, et ses entrées, par console
// (folderwatch.Posed).
func (server *Server) filesDropped(folder string, entries map[string][]string) {
	consoleIDs := slices.Sorted(maps.Keys(entries))
	slog.Info("library folder changed", "folder", folder, "consoles", consoleIDs)
	for _, section := range droppedSections {
		if folder != server.selfFolder(section) {
			continue
		}
		if section != listing.Roms {
			server.refreshSelf(section)

			return
		}
		server.rescanDropped(folder, entries)
		for _, consoleID := range consoleIDs {
			if consoles.Exists(consoleID) {
				server.refreshConsoleRoms(consoleID)
			}
		}

		return
	}
	for _, disk := range server.presentDisks(context.Background()) {
		for _, section := range droppedSections {
			if folder != disk.Section(section) {
				continue
			}
			if section == listing.Roms {
				server.rescanDropped(folder, entries)
				server.gamesChanged.Mark(consoles.WithShowing(consoleIDs)...)
			}
			// La date que lit un ami.
			server.readDisks(disk)

			return
		}
	}
}

// rescanDropped — ces entrées, relues même si aucun dossier n'a changé de date : un fichier réécrit sur place, ou qui vient de
// finir de se copier, n'en change aucune. Les autres jeux ne se rouvrent pas.
func (server *Server) rescanDropped(folder string, entries map[string][]string) {
	if err := retro_files.RescanCatalog(folder, entries); err != nil {
		slog.Warn("dropped files not read", "folder", folder, "error", err)
	}
}

// handleStorageFolders — GET /api/v1/retrogaming/storage/folders ; vides quand le compose ne dit pas le dossier de l'hôte.
func (server *Server) handleStorageFolders(w http.ResponseWriter, _ *http.Request) {
	folders := map[string]string{listing.Roms: "", listing.Bios: ""}
	if server.config.StorageHostDir != "" {
		for section := range folders {
			folders[section] = server.config.StorageHostSection(section)
		}
	}
	writeJSON(w, http.StatusOK, folders)
}
