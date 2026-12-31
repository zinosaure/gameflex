package api

// LES RESSOURCES INTERNES DANS L'API (chantier 23, #426) — les autres disques
// de jeux de cette machine, déclarés par un volume du compose
// (`<chemin>:/mnt/<nom>`, voir docker/intdisks.go).
//
// Trois règles, toutes exprimées sur la déclaration, jamais sur un nom :
//
//  1. UN JEU A LA MÊME RÉFÉRENCE PARTOUT : elle se dérive de sa console et de
//     son nom sur le disque (storage.RomID), quel que soit le disque. Favoris,
//     historique et sauvegardes le suivent donc d'un disque à l'autre.
//  2. IL SE JOUE DEPUIS LE PREMIER ENDROIT QUI L'A : la bibliothèque
//     principale, puis les disques internes dans l'ordre de leur nom. La
//     console (cœurs, BIOS, émulateur) est toujours celle de la bibliothèque
//     principale : c'est le droit qu'ont les ressources internes de « lancer
//     des jeux/consoles entre elles » (le porteur, 2026-10-22). Les cœurs et
//     les BIOS d'un disque s'importent d'abord (internal_disks_storage.go,
//     chantier 24).
//  3. UN DISQUE ABSENT EST SAUTÉ : il apparaît, sans jeux, et rien ne s'en
//     lance.
//
// Pour le propriétaire, chaque disque est une source à part dans les
// sélecteurs (`?disk=<nom>`, `disk:<nom>`). Pour un ami, la bibliothèque
// principale et les disques internes ne font qu'un, dans toutes les sections
// (le porteur : « qui pour lui apparaissent comme un seul »).

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"gameflex/consoles"
	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage"
	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
)

// disks — les disques internes déclarés, dans l'ordre de leur nom. Un test
// les donne par `server.internalDisks` ; sinon c'est le manager qui les
// découvre (/mnt).
func (server *Server) disks(ctx context.Context) []docker.InternalDisk {
	if server.internalDisks != nil {
		return server.internalDisks(ctx)
	}
	if server.manager == nil {
		return []docker.InternalDisk{}
	}

	return server.manager.InternalDisks(ctx)
}

// presentDisks — les disques internes qui portent des jeux, dans l'ordre. Un
// disque apparu ou parti depuis la dernière fois fait avancer la date du
// listing (listing_freshness.go) : c'est ici que le kernel le voit.
func (server *Server) presentDisks(ctx context.Context) []docker.InternalDisk {
	present := []docker.InternalDisk{}
	dirs := map[string]string{}
	for _, disk := range server.disks(ctx) {
		if disk.Present {
			present = append(present, disk)
			dirs[disk.Name] = disk.Dir
		}
	}
	server.freshness.Disks(dirs)
	server.followDisks(present)

	return present
}

// findCopy — où se trouve la copie d'un jeu que la page montrait : sur le disque `shown` s'il l'a (`#1067`), sinon là où findRom
// le trouve.
func (server *Server) findCopy(ctx context.Context, consoleID, reference, shown string) (path string, isDir bool, disk *docker.InternalDisk, err error) {
	for _, candidate := range server.presentDisks(ctx) {
		if shown == "" || candidate.Name != shown {
			continue
		}
		if path, isDir, err := retro_files.ResolveCatalogRom(candidate.RomsDir(), consoleID, reference); err == nil {
			return path, isDir, &candidate, nil
		}
	}

	return server.findRom(ctx, consoleID, reference)
}

// findRom — où se trouve un jeu : la bibliothèque principale d'abord, puis
// les disques internes présents dans l'ordre de leur nom. `disk` est nil
// quand il est dans la bibliothèque principale.
func (server *Server) findRom(ctx context.Context, consoleID, reference string) (path string, isDir bool, disk *docker.InternalDisk, err error) {
	if consoles.IsStore(consoleID) {
		path, found := server.storeGamePaths()[reference]
		if !found {
			return "", false, nil, os.ErrNotExist
		}

		return path, false, nil, nil
	}
	path, isDir, err = retro_files.ResolveCatalogRom(server.retroRomsRoot(), consoleID, reference)
	if err == nil || !errors.Is(err, os.ErrNotExist) {
		return path, isDir, nil, err
	}
	for _, candidate := range server.presentDisks(ctx) {
		path, isDir, err = retro_files.ResolveCatalogRom(candidate.RomsDir(), consoleID, reference)
		if err == nil {
			found := candidate

			return path, isDir, &found, nil
		}
	}

	return "", false, nil, os.ErrNotExist
}

// storeGamePaths — LES JEUX D'UNE BOUTIQUE (Steam, chantier 98), le fichier de chacun par sa référence : ni la bibliothèque
// ni un disque ne les a. Le manifeste que Steam en garde est le jeu ; sa fiche, ses images et son préréglage se lisent par
// lui. Il ne se télécharge pas (refuseStoreDownload).
func (server *Server) storeGamePaths() map[string]string {
	library := server.selfRoots().Steam
	paths := map[string]string{}
	for _, game := range catalog.SteamGames(library) {
		paths[storage.RomID("steam", game.RelPath)] = filepath.Join(library, game.RelPath)
	}

	return paths
}

// diskNamed — le disque `name` s'il est déclaré ET présent ; sinon la
// réponse d'erreur est déjà écrite.
func (server *Server) diskNamed(w http.ResponseWriter, r *http.Request, name string) (docker.InternalDisk, bool) {
	declared := false
	for _, candidate := range server.disks(r.Context()) {
		if candidate.Name != name {
			continue
		}
		declared = true
		if candidate.Present {
			return candidate, true
		}
	}
	if declared {
		writeErrorCode(w, http.StatusServiceUnavailable, "disk_absent", "the internal disk "+name+" is not there: it has no roms folder")
	} else {
		writeErrorCode(w, http.StatusNotFound, "not_found", "no internal disk named "+name)
	}

	return docker.InternalDisk{}, false
}

// internalDiskView — un disque tel que la page le montre.
type internalDiskView struct {
	Name    string `json:"name"`
	Present bool   `json:"present"`
	// Consoles — le nombre de jeux par console, lu dans son catalogue.
	Consoles map[string]int `json:"consoles"`
	// ScannedAt — quand son catalogue a été construit.
	ScannedAt *time.Time `json:"scannedAt,omitempty"`
	storage.Space
}

// handleInternalDisks — GET /api/v1/retrogaming/disks : les disques internes,
// dans l'ordre, avec leur état et leurs jeux par console. Ouvert à tous les
// comptes, comme la liste des jeux : c'est le sélecteur de la page des jeux
// qui s'en sert. Branché ou non, relu à chaque lecture, comme sur le téléphone
// (chantier 88) : aucune surveillance des montages.
func (server *Server) handleInternalDisks(w http.ResponseWriter, r *http.Request) {
	views := []internalDiskView{}
	for _, disk := range server.disks(r.Context()) {
		views = append(views, server.diskView(disk))
	}
	writeJSON(w, http.StatusOK, views)
}

// diskView — un disque, son état et ses jeux par console.
func (server *Server) diskView(disk docker.InternalDisk) internalDiskView {
	view := internalDiskView{Name: disk.Name, Present: disk.Present, Consoles: map[string]int{}}
	if disk.Present {
		view.Space = storage.SpaceOf(disk.Dir)
		for _, summary := range retro_files.CountCatalog(disk.RomsDir()) {
			if !consoles.HasInstalls(summary.ID) {
				view.Consoles[summary.ID] = summary.Count
			}
		}
		// SES JEUX PC SONT CEUX QUI Y SONT INSTALLÉS, comme sa liste (diskRoms) et le compte des consoles
		// (mergedConsoleCounts) : compter ses installateurs faisait demander à la page le disque qui n'en a installé
		// aucun, et taire celui où ils le sont (le porteur, 2026-12-09 : « Nuxbox affiche un seul jeu »).
		if installed := len(pcRomEntries(diskRoots(disk))); installed > 0 {
			view.Consoles["pc"] = installed
		}
		if at := retro_files.CatalogScannedAt(disk.RomsDir()); !at.IsZero() {
			view.ScannedAt = &at
		}
	}

	return view
}

// handleInternalDiskRescan — POST /api/v1/retrogaming/disks/{name}/rescan :
// relire un disque en entier. Le catalogue se relit déjà de lui-même quand une
// liste voit un dossier changer (retro_files) ; ce bouton sert à ce qu'il ne voit pas (un
// fichier réécrit sur place), et à ce qu'un ami voie ce qu'on a déposé à la
// main (la date du listing ne relit plus le disque, journal 629).
func (server *Server) handleInternalDiskRescan(w http.ResponseWriter, r *http.Request) {
	disk, ok := server.diskNamed(w, r, chi.URLParam(r, "name"))
	if !ok {
		return
	}
	if err := retro_files.RescanCatalog(disk.RomsDir(), nil); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "rescan_failed", "rescan failed: "+err.Error())

		return
	}
	// Ses autres sections aussi : c'est par ce bouton qu'un BIOS déposé à la
	// main sur le disque se voit chez un ami. Et les pages ouvertes relisent
	// ses consoles.
	server.readDisks(disk)
	server.gamesChanged.Mark(diskConsoleIDs(disk)...)

	writeJSON(w, http.StatusOK, map[string]any{"name": disk.Name, "rescanned": true})
}

// diskRoms — les jeux d'un disque pour une console, `query` cherché dans leurs titres. Ses jeux PC sont ceux qui y
// sont installés, pas leurs sources (chantier 99, pcRomEntries).
func diskRoms(disk docker.InternalDisk, consoleID, query string) ([]retro_files.RomEntry, error) {
	if !consoles.HasInstalls(consoleID) || consoles.IsStore(consoleID) {
		return retro_files.ListCatalog(disk.RomsDir(), consoleID, query)
	}
	needle := strings.ToLower(strings.TrimSpace(query))
	found := []retro_files.RomEntry{}
	for _, rom := range pcRomEntries(diskRoots(disk)) {
		if needle == "" || strings.Contains(strings.ToLower(rom.Title), needle) {
			found = append(found, rom)
		}
	}

	return found, nil
}

// serveDiskRoms — les jeux d'UN disque pour UNE console : ce que montre la
// liste quand son sélecteur désigne ce disque.
func (server *Server) serveDiskRoms(w http.ResponseWriter, r *http.Request, name, consoleID, query string) {
	disk, ok := server.diskNamed(w, r, name)
	if !ok {
		return
	}
	roms, err := diskRoms(disk, consoleID, query)
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", err.Error())

		return
	}
	// Le statut d'un jeu de disque vit dans le dossier de ce serveur, sous
	// son identifiant (chantier 30) : le même jeu, où qu'il soit.
	statuses := server.consoleStatus(consoleID)
	for index := range roms {
		roms[index].Disk = disk.Name
		if roms[index].Files == nil {
			roms[index].Files = []string{}
		}
		roms[index].Status = statusView(consoleID, statuses, roms[index].Reference)
	}
	annotateRoms(consoleID, roms)
	server.withInstalledCores(r.Context(), consoleID, roms)

	writeJSON(w, http.StatusOK, roms)
}

// mergedConsoleCounts — le nombre de jeux par console de la bibliothèque
// principale ET des disques internes : un jeu présent à deux endroits ne
// compte qu'une fois. C'est ce qui garde une console dans le menu quand ses
// jeux ne sont plus que sur un disque interne.
//
// UN JEU DE DISQUE SE COMPARE À CE QUE LA LISTE MONTRE — le listing de ce
// serveur, d'où viennent `local` et la liste elle-même —, jamais au disque.
// Le listing ne se relit qu'au parcours : des jeux retirés de la bibliothèque
// à la main y restent jusque-là. Comparés au disque, ils comptaient deux fois
// (mesuré le 2026-10-22 : 21 566 jeux NES annoncés pour 10 783).
//
// `hidden` — les disques que le compte a cachés (Réglages › Application) : ils
// ne comptent pas. Un jeu aussi sur un disque montré compte quand même, une
// fois ; c'est pourquoi la page ne les retire plus elle-même du total (*FF XVI*
// sur deux disques, l'un caché : « Bibliothèque (1) » pour deux ports,
// 2026-11-30).
func (server *Server) mergedConsoleCounts(ctx context.Context, local map[string]int, hidden map[string]bool) map[string]int {
	disks := server.presentDisks(ctx)
	if len(disks) == 0 {
		return local
	}
	merged := map[string]int{}
	seen := map[string]bool{}
	for consoleID, count := range local {
		merged[consoleID] = count
		for _, item := range server.selfItems(listing.Roms, consoleID) {
			seen[consoleID+"/"+item.ID] = true
		}
	}
	for _, disk := range disks {
		if hidden[disk.Name] {
			continue
		}
		for _, consoleID := range diskConsoleIDs(disk) {
			roms, err := diskRoms(disk, consoleID, "")
			if err != nil {
				continue
			}
			for _, rom := range roms {
				key := consoleID + "/" + rom.Reference
				if seen[key] {
					continue
				}
				seen[key] = true
				merged[consoleID]++
			}
		}
	}

	return merged
}

// diskConsoleIDs — les consoles qu'un disque interne peut porter : PC (ses jeux installés), puis chaque dossier de son
// catalogue, sauf ceux des consoles à installations (PC les lit déjà).
func diskConsoleIDs(disk docker.InternalDisk) []string {
	consoleIDs := []string{"pc"}
	for _, summary := range retro_files.CountCatalog(disk.RomsDir()) {
		if !consoles.HasInstalls(summary.ID) {
			consoleIDs = append(consoleIDs, summary.ID)
		}
	}

	return consoleIDs
}

// hiddenDisksOf — `hide` (répété) : les disques que ce compte a cachés (Réglages › Application). La bibliothèque ne montre
// pas leurs jeux, son nombre ne les compte pas, la recherche ne les parcourt pas.
func hiddenDisksOf(r *http.Request) map[string]bool {
	hidden := map[string]bool{}
	for _, name := range r.URL.Query()["hide"] {
		hidden[name] = true
	}

	return hidden
}

// withInternalDisks — le listing servi à un ami : la bibliothèque et les
// disques internes « qui pour lui apparaissent comme un seul » (le porteur).
// Un jeu présent à deux endroits n'y figure qu'une fois — sa référence est la
// même partout —, et l'ami le télécharge ou le joue là où il est
// (`findRom`). Les compteurs et la date suivent : un jeu ajouté sur un disque
// fait avancer la date, et l'ami recopie la liste.
func (server *Server) withInternalDisks(ctx context.Context, served *listing.Listing) {
	disks := server.presentDisks(ctx)
	if len(disks) == 0 {
		return
	}
	if served.Roms == nil {
		served.Roms = map[string][]listing.Item{}
	}
	seen := map[string]bool{}
	for consoleID, items := range served.Roms {
		for _, item := range items {
			seen[consoleID+"/"+item.ID] = true
		}
	}

	latest := served.Header.UpdatedAt
	grown := map[string]bool{}
	for _, disk := range disks {
		root := disk.RomsDir()
		// LES JEUX PC D'UN DISQUE (`#940`) : ceux qui y sont installés (diskRoms, chantier 99), jamais ses installateurs
		// de roms/pc — comme la bibliothèque de ce serveur (romItems) et les compteurs (mergedConsoleCounts).
		consoleIDs := []string{"pc"}
		for _, summary := range retro_files.CountCatalog(root) {
			if !consoles.HasInstalls(summary.ID) {
				consoleIDs = append(consoleIDs, summary.ID)
			}
		}
		for _, consoleID := range consoleIDs {
			roms, err := diskRoms(disk, consoleID, "")
			if err != nil {
				continue
			}
			reports := server.consoleStatus(consoleID).Games
			for _, rom := range roms {
				key := consoleID + "/" + rom.Reference
				if seen[key] {
					continue
				}
				seen[key] = true
				grown[consoleID] = true
				served.Roms[consoleID] = append(served.Roms[consoleID], listing.Item{
					ID: rom.Reference, Name: rom.Title, Files: rom.Files, Dir: rom.Folder, Size: rom.SizeBytes,
					Reports: gamestatus.Public(reports[rom.Reference]), Engine: rom.Engine, InstalledOnly: rom.InstalledOnly,
				})
			}
		}
		if at := retro_files.CatalogScannedAt(root); at.After(latest) {
			latest = at
		}
	}

	counts := map[string]int{}
	for consoleID, items := range served.Roms {
		if grown[consoleID] {
			sort.SliceStable(items, func(left, right int) bool { return items[left].Name < items[right].Name })
		}
		counts[consoleID] = len(items)
	}
	if served.Header.Sections == nil {
		served.Header.Sections = map[string]listing.SectionInfo{}
	}
	section := served.Header.Sections[listing.Roms]
	section.Consoles = counts
	if latest.After(section.UpdatedAt) {
		section.UpdatedAt = latest
	}
	served.Header.Sections[listing.Roms] = section
	if latest.After(served.Header.UpdatedAt) {
		served.Header.UpdatedAt = latest
	}

	// Les autres sections (chantier 24) : un cœur, un BIOS, un correctif ou des
	// paramètres qu'un disque est seul à avoir s'ajoutent sous leur nom ; ce
	// que la bibliothèque a déjà passe devant.
	for _, name := range diskOnlySections {
		mergeDiskSection(served, name, disks)
	}
}

// diskOnlySections — ce qu'un disque apporte au-delà des jeux.
var diskOnlySections = []string{listing.Cores, listing.Bios, listing.Patches, listing.Params}

// mergeDiskSection — une section du listing servi, et ce que les disques
// ajoutent. Sa date avance avec le dernier changement d'un disque : l'ami
// recopie alors la liste.
func mergeDiskSection(served *listing.Listing, name string, disks []docker.InternalDisk) {
	items := map[string][]listing.Item{}
	seen := map[string]bool{}
	for consoleID, list := range served.Section(name) {
		items[consoleID] = append([]listing.Item{}, list...)
		for _, item := range list {
			seen[consoleID+"/"+item.Name] = true
		}
	}
	latest := served.Header.Sections[name].UpdatedAt
	for _, disk := range disks {
		for consoleID, list := range librarySection(diskRoots(disk), name) {
			for _, item := range list {
				key := consoleID + "/" + item.Name
				if seen[key] {
					continue
				}
				seen[key] = true
				items[consoleID] = append(items[consoleID], item)
			}
		}
		if at := sectionChangedAt(disk.Section(name)); at.After(latest) {
			latest = at
		}
	}
	served.SetSection(name, items, latest)
}

// sectionChangedAt — le dernier changement d'une section d'un disque : le plus
// récent de son dossier, de ses dossiers de console et de ce qu'ils
// contiennent. Un fichier ajouté, retiré ou réécrit le fait avancer. Rien
// n'est lu au-delà : un dossier de jeu ou de correctif compte pour un.
func sectionChangedAt(dir string) time.Time {
	var latest time.Time
	note := func(info os.FileInfo) {
		if info.ModTime().After(latest) {
			latest = info.ModTime()
		}
	}
	info, err := os.Stat(dir)
	if err != nil {
		return latest
	}
	note(info)
	consoleDirs, _ := os.ReadDir(dir)
	for _, consoleDir := range consoleDirs {
		if info, err := consoleDir.Info(); err == nil {
			note(info)
		}
		if !consoleDir.IsDir() {
			continue
		}
		entries, _ := os.ReadDir(filepath.Join(dir, consoleDir.Name()))
		for _, entry := range entries {
			if info, err := entry.Info(); err == nil {
				note(info)
			}
		}
	}

	return latest.UTC()
}

// libraryRootsInOrder — où chercher un élément pour un ami : la bibliothèque,
// puis les disques internes présents, dans l'ordre de leur nom.
func (server *Server) libraryRootsInOrder(ctx context.Context) []libraryRoots {
	roots := []libraryRoots{server.selfRoots()}
	for _, disk := range server.presentDisks(ctx) {
		roots = append(roots, diskRoots(disk))
	}

	return roots
}
