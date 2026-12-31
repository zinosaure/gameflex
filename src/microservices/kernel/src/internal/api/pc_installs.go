package api

// LES JEUX PC (chantier 99), Réglages › PC. Le porteur, 2026-12-06 : « pour un jeu pc non installé, il ne faut pas
// qu'on puisse le voir dans le front » ; puis « tu as la page jeux à installer qui liste les jeux qui se trouvent dans
// gameflex/roms/pc de chaque disque. Comme sous-titre on aura installed|not installed • source […] quand on fait
// continuer ça ouvre le streamex pour installer le jeu. C'est pour ça que seuls les administrateurs peuvent faire ça » ;
// et « dans la page jeux installés, on aura la liste des jeux de chaque provenance qui sont installés ».
//
//   - Les sources (roms/pc de ce serveur et de chaque disque présent) ne sont jamais dans la bibliothèque : elles sont
//     dans Jeux à installer (pendingInstalls), d'où un administrateur installe chacune à l'emplacement qu'il choisit.
//   - La bibliothèque d'un emplacement (ce serveur, un disque) liste les jeux qui y sont installés (pcGameItems), comme
//     un disque liste ses jeux : un jeu installé à deux endroits y est deux fois, chacun dans sa source.
//   - Un jeu sans installateur se marque installé, sans partie, sur l'emplacement de sa source (handlePCPortable).
//
//	GET  /api/v1/retrogaming/storage/installs/pc/pending    les sources, installées ou non ; administration
//	GET  /api/v1/retrogaming/storage/installs/pc/places     les emplacements, et leur place ; administration
//	GET  /api/v1/retrogaming/storage/installs/pc/programs   ?reference=&source= : ce que sa source peut lancer, et ses étapes ; administration
//	POST /api/v1/retrogaming/storage/installs/pc/portable   {reference, source} : un jeu sans installateur
//	POST /api/v1/retrogaming/storage/installs/pc/move       {name, disk, to} : un jeu installé change de disque (pc_move.go)

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"

	"gameflex/emuparams"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage"
	"gameflex/storage/foldersize"
	"gameflex/storage/gamestatus"
	"gameflex/storage/installs"
	"gameflex/storage/listing"
)

// pcGameItems — les jeux PC d'une bibliothèque `roots` (ce serveur ou un disque), au listing : ceux qui sont installés
// sous roots.Installs, chacun par son installation (sa taille, et celle de sa source pour un jeu sans installateur).
// Sa source à côté, elle voyage avec lui (ses fichiers) ; ailleurs ou partie, il ne se télécharge pas (InstalledOnly).
func pcGameItems(roots libraryRoots, reports map[string][]gamestatus.Report) []listing.Item {
	if roots.Installs == "" {
		return nil
	}
	sources := map[string]retro_files.RomEntry{}
	if roms, err := retro_files.ListCatalog(roots.Roms, "pc", ""); err == nil {
		for _, rom := range roms {
			sources[rom.Reference] = rom
		}
	}
	installed, dirs := []docker.PCInstallation{}, []string{}
	for _, installation := range docker.PCInstallations(docker.PCPlace{Root: roots.Installs}) {
		if installation.Installed && installation.Reference() != "" {
			installed, dirs = append(installed, installation), append(dirs, installation.Dir())
		}
	}
	sizes := installedSizes("pc", dirs)
	var items []listing.Item
	for _, installation := range installed {
		reference := installation.Reference()
		item := listing.Item{ID: reference, Name: installation.Name, Size: sizes[installation.Dir()], Reports: gamestatus.Public(reports[reference])}
		if source, here := sources[reference]; here {
			item.Files, item.Dir, item.Engine = source.Files, source.Folder, source.Engine
			if installation.Portable {
				item.Size += source.SizeBytes
			}
		} else {
			item.InstalledOnly = true
		}
		items = append(items, item)
	}

	return items
}

// installedSizes — ce que pèsent ces installations, par leur dossier, sans retenir la page sur un disque occupé
// (storage/foldersize).
func installedSizes(consoleID string, dirs []string) map[string]int64 {
	folders := make([]foldersize.Folder, 0, len(dirs))
	for _, dir := range dirs {
		folders = append(folders, foldersize.Folder{Path: dir, Stamp: docker.PCInstalledAt(dir)})
	}

	return retro_files.Sizes.Of(consoleID, folders, installs.Size)
}

// pcRomEntries — les mêmes, comme les sert la liste d'un disque (serveDiskRoms) et ses comptes.
func pcRomEntries(roots libraryRoots) []retro_files.RomEntry {
	entries := []retro_files.RomEntry{}
	for _, item := range pcGameItems(roots, nil) {
		entries = append(entries, retro_files.RomEntry{
			Reference: item.ID, Title: item.Name, Files: item.Files, SizeBytes: item.Size, Folder: item.Dir, Engine: item.Engine,
			InstalledOnly: item.InstalledOnly,
		})
	}

	return entries
}

// pcPlaces — les emplacements des jeux PC : ce serveur, puis chaque disque interne présent.
func (server *Server) pcPlaces(ctx context.Context) []docker.PCPlace {
	return docker.PCPlaces(server.storageRoot, server.disks(ctx))
}

// pendingInstall — une source de jeu PC, telle que Réglages › PC › Jeux à installer la montre.
type pendingInstall struct {
	// Title — ce que le lancement reçoit (le titre de la liste, comme pour tout jeu) : l'installation part de lui.
	Title     string `json:"title"`
	Reference string `json:"reference"`
	SizeBytes int64  `json:"sizeBytes"`
	// Disk — le disque interne où est la source ; vide : ce serveur.
	Disk string `json:"disk,omitempty"`
	// InstalledOn — les emplacements où il est installé (vide : ce serveur), dans leur ordre.
	InstalledOn []string `json:"installedOn"`
	// Updatable — ceux où il l'est par son installateur : une mise à jour s'y installe (un jeu sans installateur se lance
	// depuis sa source, rien à mettre à jour dans son préfixe).
	Updatable []string `json:"updatable"`
	// Updates — ses mises à jour (storage.PCUpdates) : les programmes du dossier updates de sa source.
	Updates []string `json:"updates"`
	// Unfinished — ses installations inachevées (un installateur interrompu) : l'installer de nouveau au même endroit
	// les reprend, ou elles se suppriment depuis sa pré-installation — Réglages › Consoles › PC › Installations, qui les
	// montrait, est retirée (le porteur, 2026-12-06 : « les installations se font que sur réglages > PC > jeux à
	// installer »).
	Unfinished []unfinishedInstall `json:"unfinished"`
}

// unfinishedInstall — une installation inachevée : son emplacement, et son dossier (la désinstallation les prend).
type unfinishedInstall struct {
	Disk string `json:"disk"`
	Name string `json:"name"`
}

// handleStoragePendingInstalls — GET /api/v1/retrogaming/storage/installs/pc/pending.
func (server *Server) handleStoragePendingInstalls(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"consoleId": "pc", "console": consoleDisplayName("pc"), "entries": server.pendingInstalls(r.Context())})
}

// pendingInstalls — les sources de jeux PC de ce serveur puis des disques présents, chacune où elle est.
func (server *Server) pendingInstalls(ctx context.Context) []pendingInstall {
	places := server.pcPlaces(ctx)
	sources := []struct{ roms, disk string }{{roms: server.retroRomsRoot()}}
	for _, disk := range server.presentDisks(ctx) {
		sources = append(sources, struct{ roms, disk string }{disk.RomsDir(), disk.Name})
	}
	pending := []pendingInstall{}
	for _, at := range sources {
		roms, _ := retro_files.ListCatalog(at.roms, "pc", "")
		gameCatalog := catalog.For("pc", at.roms)
		for _, rom := range roms {
			entry := pendingInstall{Title: rom.Title, Reference: rom.Reference, SizeBytes: rom.SizeBytes, Disk: at.disk, InstalledOn: []string{},
				Updatable: []string{}, Updates: []string{}, Unfinished: []unfinishedInstall{}}
			if game, err := gameCatalog.Resolve(rom.Title); err == nil {
				for _, place := range places {
					installation, ok := docker.PCInstallationOf(place, game.RelPath)
					switch {
					case !ok:
					case !installation.Installed:
						entry.Unfinished = append(entry.Unfinished, unfinishedInstall{Disk: place.Disk, Name: installation.Name})
					default:
						entry.InstalledOn = append(entry.InstalledOn, place.Disk)
						if !installation.Portable {
							entry.Updatable = append(entry.Updatable, place.Disk)
						}
					}
				}
				dir, _ := storage.PCSource(gameCatalog.Path(game), game.RelPath)
				entry.Updates = storage.PCUpdates(dir)
			}
			pending = append(pending, entry)
		}
	}

	return pending
}

// installsPlace — un emplacement où installer, et sa place.
type installsPlace struct {
	// Disk — le disque interne ; vide : le dossier de ce serveur.
	Disk string `json:"disk"`
	storage.Space
}

// installsPlaces — les emplacements où installer, et leur place.
func (server *Server) installsPlaces(ctx context.Context) []installsPlace {
	shown := []installsPlace{}
	for _, place := range server.pcPlaces(ctx) {
		shown = append(shown, installsPlace{Disk: place.Disk, Space: storage.SpaceOf(place.Root)})
	}

	return shown
}

// handleStorageInstallsPlaces — GET /api/v1/retrogaming/storage/installs/pc/places.
func (server *Server) handleStorageInstallsPlaces(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"places": server.installsPlaces(r.Context())})
}

// pcSourceOn — la source de référence `reference`, sur le disque `source` (vide : ce serveur) : son emplacement, le dossier roms où elle est, et le jeu. Faux après avoir
// répondu : 409, le disque n'est pas branché ; 404, le jeu est inconnu.
func (server *Server) pcSourceOn(w http.ResponseWriter, r *http.Request, reference, source string) (docker.PCPlace, string, catalog.Game, bool) {
	place, ok := docker.PCPlaceNamed(server.pcPlaces(r.Context()), strings.TrimSpace(source))
	if !ok {
		writeErrorCode(w, http.StatusConflict, "installs_disk_absent", "le disque de sa source n'est pas branché")

		return place, "", catalog.Game{}, false
	}
	roms := server.retroRomsRoot()
	if place.Disk != "" {
		roms = docker.InternalDisk{Dir: place.Root}.RomsDir()
	}
	game, found := pcSourceGame(roms, strings.TrimSpace(reference))
	if !found {
		writeErrorCode(w, http.StatusNotFound, "not_found", "jeu inconnu")
	}

	return place, roms, game, found
}

// pcInstallPlan — L'INSTALLATION D'UN JEU PC EN PLUSIEURS ÉTAPES (`#1103`), telle que sa page la propose.
type pcInstallPlan struct {
	// Programs — ce que sa source peut lancer (storage.PCPrograms).
	Programs []string `json:"programs"`
	// Steps — les étapes de sa dernière installation, que garde son correctif, si sa source les a encore ; sinon son installateur, puis ses mises à jour.
	Steps []string `json:"steps"`
	// Several — elle en avait : l'option est déjà choisie.
	Several bool `json:"several"`
	// Core — l'émulateur de sa dernière installation, d'après son correctif (docker.PCInstalledCores) : une installation inachevée se reprend avec lui. Vide sans elle.
	Core string `json:"core"`
}

// handlePCPrograms — GET /api/v1/retrogaming/storage/installs/pc/programs?reference=&source=.
func (server *Server) handlePCPrograms(w http.ResponseWriter, r *http.Request) {
	reference := strings.TrimSpace(r.URL.Query().Get("reference"))
	_, roms, game, ok := server.pcSourceOn(w, r, reference, r.URL.Query().Get("source"))
	if !ok {
		return
	}
	dir, program := storage.PCSource(catalog.For("pc", roms).Path(game), game.RelPath)
	plan := pcInstallPlan{Programs: storage.PCPrograms(dir, program), Steps: []string{}}
	var patchDirs []string
	for _, disk := range server.presentDisks(r.Context()) {
		patchDirs = append(patchDirs, disk.Section("patches"))
	}
	for _, step := range (emuparams.Store{Root: paramsRoot, PatchDirs: patchDirs}).InstallSteps("pc", reference) {
		if slices.Contains(plan.Programs, step) {
			plan.Steps, plan.Several = append(plan.Steps, step), true
		}
	}
	if !plan.Several && dir != "" {
		plan.Steps = storage.PCFirstSteps(dir, program)
	}
	plan.Core = docker.PCInstalledCores(paramsRoot, patchDirs, []string{reference})[reference]
	writeJSON(w, http.StatusOK, plan)
}

// pcSourceGame — la source de référence `reference` (celle de la liste, storage.RomID) sous `roms`.
func pcSourceGame(roms, reference string) (catalog.Game, bool) {
	entries, _ := retro_files.ListCatalog(roms, "pc", "")
	for _, rom := range entries {
		if rom.Reference == reference {
			game, err := catalog.For("pc", roms).Resolve(rom.Title)

			return game, err == nil
		}
	}

	return catalog.Game{}, false
}

// handlePCPortable — POST /api/v1/retrogaming/storage/installs/pc/portable {reference, source} : le jeu de référence
// `reference`, dont la source est sur `source` (vide : ce serveur), est un jeu sans installateur. Il se lance depuis sa
// source : il n'a pas d'emplacement à choisir (le porteur, 2026-12-06 : « Les jeux sans installeur n'ont pas besoin de
// connaître l'emplacement »), il est marqué installé là où elle est. Déjà marqué : 409.
func (server *Server) handlePCPortable(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Reference string `json:"reference"`
		Source    string `json:"source"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Reference) == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "reference est requis")

		return
	}
	place, _, game, ok := server.pcSourceOn(w, r, body.Reference, body.Source)
	if !ok {
		return
	}
	installation, err := docker.MarkPCPortable(place, game.RelPath)
	if errors.Is(err, docker.ErrPCAlreadyInstalled) {
		writeErrorCode(w, http.StatusConflict, "already_installed", "ce jeu est déjà installé à cet emplacement")

		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", err.Error())

		return
	}
	slog.Info("pc game marked without installer", "game", installation.Name, "disk", place.Disk, "by", auth.Username(r.Context()))
	server.refreshConsoleRoms("pc")
	writeJSON(w, http.StatusOK, map[string]any{"name": installation.Name, "reference": installation.Reference(), "disk": place.Disk})
}

// handlePCConfirmInstall — POST /api/v1/retrogaming/storage/installs/pc/confirm {name, disk} : UNE INSTALLATION
// INACHEVÉE QUI A RÉUSSI (le porteur, 2026-12-09 : « On choisit si c'est bon ou pas. Si c'est pas bon on supprime les
// inachevé et si c'est bon ça passe en installed ») — l'administrateur le dit, et le jeu que le raccourci de son
// installateur lance devient le jeu installé (docker.ConfirmPCInstall). Refusé pendant une partie de ce jeu (409), sans
// raccourci de l'installateur (422 `no_shortcut` : rien ne dit quel programme lancer).
func (server *Server) handlePCConfirmInstall(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name string `json:"name"`
		Disk string `json:"disk"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "name est requis")

		return
	}
	name := strings.TrimSpace(body.Name)
	place, ok := docker.PCPlaceNamed(server.pcPlaces(r.Context()), strings.TrimSpace(body.Disk))
	if !ok {
		writeErrorCode(w, http.StatusConflict, "installs_disk_absent", "ce disque n'est pas branché")

		return
	}
	if server.installInUse("pc", pcInstallReference(installs.InstalledDir(place.Root, "pc", name))) {
		writeErrorCode(w, http.StatusConflict, "game_running", "sa partie est en cours")

		return
	}
	target, err := docker.ConfirmPCInstall(place, name, docker.PCProfiles(server.retroSavesRoot(), name))
	switch {
	case errors.Is(err, installs.ErrUnknown):
		writeErrorCode(w, http.StatusNotFound, "not_found", "installation inconnue")

		return
	case errors.Is(err, docker.ErrPCAlreadyInstalled):
		writeErrorCode(w, http.StatusConflict, "already_installed", "ce jeu est déjà installé à cet emplacement")

		return
	case errors.Is(err, docker.ErrPCNoShortcut):
		writeErrorCode(w, http.StatusUnprocessableEntity, "no_shortcut", err.Error())

		return
	case err != nil:
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", err.Error())

		return
	}
	slog.Info("pc install confirmed", "game", name, "disk", place.Disk, "program", target, "by", auth.Username(r.Context()))
	server.refreshConsoleRoms("pc")
	writeJSON(w, http.StatusOK, map[string]any{"name": name, "disk": place.Disk, "program": target})
}
