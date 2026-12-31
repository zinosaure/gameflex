// Retro API surface — the old retrogaming service's REST routes, now served
// by the sessions service. ROMs/BIOS/saves come straight from the shared
// storage mount through the retro_files package (pure filesystem, no
// session dependency); the session routes talk to the spawned containers.
package api

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"gameflex/storage"
	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"

	"gameflex/facade"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/libretro/biosdir"
	"time"

	"github.com/go-chi/chi/v5"

	"gameflex/consoles"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
	"gameflex/resources"
	"gameflex/storage/installs"
	"gameflex/storage/saves"
)

// retroRomsRoot/savesRoot/biosRoot/coresRoot — the sections of the storage
// folder, as this service mounts it.
func (server *Server) retroRomsRoot() string  { return filepath.Join(server.storageRoot, "roms") }
func (server *Server) retroSavesRoot() string { return filepath.Join(server.storageRoot, "saves") }
func (server *Server) retroBiosRoot() string  { return filepath.Join(server.storageRoot, "bios") }
func (server *Server) retroCoresRoot() string { return filepath.Join(server.storageRoot, "cores") }

// handleConsolesRegistry — the STATIC console registry
// (id, name, publisher, method, cores, maxPlayers) the frontend's menu,
// emulator picker and player-slot logic depend on (gameflex-consoles).
func (server *Server) handleConsolesRegistry(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, withDisabled(consoles.List(), server.disabledConsoles()))
}

// registryConsole — une console du registre, et si elle est coupée pour tout le serveur (chantier 66) : la page grise
// son bouton Jouer (« console désactivée ») et Réglages › Consoles montre son interrupteur. StreamSizes : les tailles
// du flux qu'elle propose ici (chantier 108, config.Live), celles que l'engrenage d'un de ses jeux montre ; aucune pour
// une console Remote Play, qui garde les modes de la PlayStation.
type registryConsole struct {
	consoles.Console
	Disabled    bool     `json:"disabled,omitempty"`
	StreamSizes []string `json:"streamSizes,omitempty"`
}

func withDisabled(list []consoles.Console, disabled []string) []registryConsole {
	off := map[string]bool{}
	for _, id := range disabled {
		off[id] = true
	}
	live := config.CurrentLive()
	out := make([]registryConsole, 0, len(list))
	for _, console := range list {
		entry := registryConsole{Console: console, Disabled: off[console.ID]}
		if console.Method != consoles.MethodRemotePlay {
			entry.StreamSizes = live.StreamSizesOf(console.ID)
		}
		out = append(out, entry)
	}

	return out
}

// handleRetroConsoles — {id, count} per console, cross-referenced with the
// registry by the frontend (same shape as the old service's ListConsoles).
//
// LE COMPTE VIENT DU CATALOGUE, PAS D'UN NOUVEAU PARCOURS DU DISQUE (#107) :
// c'est le même que celui de la liste (`handleRetroRoms`), donc le nombre
// annoncé est celui des jeux affichés. `ScanConsoles` relisait le disque à
// chaque affichage et comptait aussi ce qu'une console refuse — 521 jeux gbc
// annoncés pour 494 listés.
func (server *Server) handleRetroConsoles(w http.ResponseWriter, r *http.Request) {
	// LA BIBLIOTHÈQUE D'ICI, ET ELLE SEULE (chantier 14) : ce compte répond à
	// « pour quelles consoles ai-je des jeux ? », et un jeu de chez un ami ou
	// d'un partage monté n'est pas ici tant qu'on ne l'a pas ajouté. Lu dans
	// le listing de ce serveur (chantier 15), comme la liste elle-même.
	server.ensureSelf()
	header, err := listing.LoadHeader(listingCacheDir, listing.SelfKey)
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

		return
	}
	// LES DISQUES INTERNES COMPTENT AUSSI (chantier 23) : ils sont à cette
	// machine, et une console dont les jeux ne sont plus que sur l'un d'eux
	// doit rester dans le menu.
	// `hide` (répété) : les disques que ce compte a cachés — la bibliothèque
	// ne montre pas leurs jeux, son « Bibliothèque (N) » ne les compte pas.
	counts := server.mergedConsoleCounts(r.Context(), header.Sections[listing.Roms].Consoles, hiddenDisksOf(r))
	summaries := make([]retro_files.ConsoleSummary, 0, len(counts))
	for id, count := range counts {
		summaries = append(summaries, retro_files.ConsoleSummary{ID: id, Count: count})
	}
	sort.Slice(summaries, func(i, j int) bool { return summaries[i].ID < summaries[j].ID })
	writeJSON(w, http.StatusOK, summaries)
}

// handleRetroRoms — GET /api/v1/retrogaming/{consoleId}/roms?q=[&server=<id>|&exchange=<id>|&disk=<nom>|&resource=<id>]
//
// LES JEUX D'ICI, ET EUX SEULS (chantier 14, 2026-10-12). Ceux des partages
// montés et des serveurs fédérés s'y mêlaient, et se jouaient ici après une
// copie dans un cache — une seconde bibliothèque : « mettre en cache dans
// gameflex/cache/roms c'est exactement comme mettre dans gameflex/roms, ça n'a
// juste pas de sens d'avoir les jeux dans différents dossiers » (le porteur).
//
// `server` — le sélecteur de source de la page désigne UN serveur fédéré : ce
// sont alors ses jeux, et seulement les siens (`servePeerRoms`). Un partage
// monté n'a pas de liste ici : il ne sert qu'à l'import, dans Réglages › Jeux.
func (server *Server) handleRetroRoms(w http.ResponseWriter, r *http.Request) {
	consoleID := r.PathValue("consoleId")
	query := r.URL.Query().Get("q")

	if peer := r.URL.Query().Get("server"); peer != "" {
		server.servePeerRoms(r.Context(), w, auth.Username(r.Context()), peer, consoleID, query)

		return
	}
	// `exchange` — un serveur JUMELÉ (GameFlex EX, Réglages avancés › Consoles › Jeux) : ses jeux, à copier dans la
	// bibliothèque ; administrateur. Un jumelage ne s'explore pas : `server` ne désigne que la liste FE du compte.
	if twin := r.URL.Query().Get("exchange"); twin != "" {
		server.serveTwinRoms(w, r, twin, consoleID, query)

		return
	}
	// `disk` — le sélecteur désigne un disque interne (chantier 23) : ses
	// jeux, qui se jouent ici comme ceux de la bibliothèque.
	if disk := r.URL.Query().Get("disk"); disk != "" {
		server.serveDiskRoms(w, r, disk, consoleID, query)

		return
	}
	// `resource` — une ressource externe (`#808`, Réglages › Consoles › Jeux) : ses jeux, à importer ; administrateur.
	if resource := r.URL.Query().Get("resource"); resource != "" {
		server.serveResourceRoms(w, r, resource, consoleID, query)

		return
	}

	// LE LISTING DE CE SERVEUR (chantier 15), plus le disque : ce que GameFlex
	// a écrit y est déjà, ce qu'on a déposé à la main attend un parcours.
	needle := strings.ToLower(strings.TrimSpace(query))
	roms := []retro_files.RomEntry{}
	// Les statuts se lisent dans leur fichier, pas dans le listing : c'est
	// lui qui fait foi, et un signalement s'y voit sans attendre.
	statuses := server.consoleStatus(consoleID)
	// Les ports qui acceptent chaque jeu de « PC (Ports) » (RomEntry.Ports), que le listing ne garde pas.
	ports := retro_files.CatalogPorts(server.retroRomsRoot(), consoleID)
	for _, item := range server.selfItems(listing.Roms, consoleID) {
		if needle != "" && !strings.Contains(strings.ToLower(item.Name), needle) {
			continue
		}
		files := item.Files
		if files == nil {
			files = []string{}
		}
		rom := retro_files.RomEntry{
			Reference: item.ID, Title: item.Name, Files: files, SizeBytes: item.Size, Folder: item.Dir,
			Status: statusView(consoleID, statuses, item.ID), Engine: item.Engine, InstalledOnly: item.InstalledOnly,
			Console: item.Console, Ports: ports[item.ID],
		}
		roms = append(roms, rom)
	}
	annotateRoms(consoleID, roms)
	server.withInstalledCores(r.Context(), consoleID, roms)

	writeJSON(w, http.StatusOK, roms)
}

// handleRetroBios — GET /api/v1/retrogaming/{consoleId}/bios
func (server *Server) handleRetroBios(w http.ResponseWriter, r *http.Request) {
	// Avec les tailles depuis le 2026-09-01 : l'écran d'administration les
	// affiche, et le sélecteur de BIOS d'une fiche de jeu n'a qu'à lire le
	// champ `name`. Une seule route, une seule forme.
	// Lus dans le listing de ce serveur (chantier 15).
	biosFiles := []retro_files.BiosEntry{}
	consoleID := r.PathValue("consoleId")
	// La fiche d'un jeu y choisit : pas pour un émulateur qui lit son propre dossier (biosdir.OwnFolder).
	if !biosdir.OwnFolder(consoleID) {
		for _, item := range server.selfItems(listing.Bios, consoleID) {
			biosFiles = append(biosFiles, retro_files.BiosEntry{Name: item.Name, SizeBytes: item.Size, IsFolder: item.Dir})
		}
	}
	writeJSON(w, http.StatusOK, biosFiles)
}

// handleRetroCores — GET /api/v1/retrogaming/{consoleId}/cores.
//
// Les cores de cette console, installés ou non. Le pendant de /roms et de
// /bios : trois ressources, trois routes de la même forme, chacune tenue par
// sa console. L'écran d'administration n'a ainsi rien à savoir du rangement
// sur le disque.
func (server *Server) handleRetroCores(w http.ResponseWriter, r *http.Request) {
	consoleID := r.PathValue("consoleId")
	entries := append(
		coreEntriesFrom(consoleID, server.selfItems(listing.Cores, consoleID)),
		server.streamexCoreEntries(r.Context(), consoleID)...)
	for index := range entries {
		if entries[index].Installed {
			entries[index].Version = server.emulatorVersion(r.Context(), consoleID, entries[index].Name)
		}
	}
	writeJSON(w, http.StatusOK, entries)
}

// streamexCoreEntries — LES ÉMULATEURS EN CONTENEUR de cette console, pour la
// fiche d'un jeu : présents ceux qu'une image de ce serveur fait tourner
// (docker.StreamexCores — Citron et Eden pour la Switch, chantier 26), absents
// les autres — Eden, du 2026-10-14 au 2026-10-16, que seul le téléphone
// faisait tourner. La fiche ne recevait aucun émulateur streamex, donc n'en
// grisait aucun : elle aurait proposé un émulateur qu'aucune image n'a, et le
// serveur lancé le sien à sa place. Hors de coreEntriesFrom : l'écran du
// stockage, qui la lit aussi, n'a rien à télécharger pour eux.
//
// Et depuis que l'image ne porte plus son émulateur (chantier 29), présent
// veut dire aussi : une de ses versions est dans cores/<console>/. `File`
// nomme celle qu'une partie prendrait, ou la version testée quand il n'y en a
// aucune.
func (server *Server) streamexCoreEntries(ctx context.Context, consoleID string) []retro_files.CoreEntry {
	running := docker.StreamexCores(consoleID)
	if len(running) == 0 {
		return nil
	}
	entries := []retro_files.CoreEntry{}
	for _, core := range consoles.CoresFor(consoleID) {
		if !strings.Contains(core, " ") {
			continue
		}
		entry := retro_files.CoreEntry{Name: core, Installed: slices.Contains(running, core)}
		if need, ok := server.requiredEmulatorFor(ctx, consoleID, core); ok {
			name, _, present := server.emulatorInUse(need)
			entry.File, entry.Installed = need.File, entry.Installed && present
			if present {
				entry.File = name
			}
		}
		entries = append(entries, entry)
	}

	return entries
}

// coreEntriesFrom — les cœurs que le registre déclare pour une console, et
// ceux qu'un listing dit présents : la forme de `retro_files.ListCoreFiles`,
// que l'écran et la fiche d'un jeu lisent.
func coreEntriesFrom(consoleID string, items []listing.Item) []retro_files.CoreEntry {
	present := map[string]listing.Item{}
	for _, item := range items {
		present[item.Name] = item
	}
	entries := []retro_files.CoreEntry{}
	for _, core := range consoles.CoresFor(consoleID) {
		if strings.Contains(core, " ") {
			continue // un émulateur en conteneur, pas un core libretro
		}
		entry := retro_files.CoreEntry{Name: core, File: retro_files.CoreFileName(core)}
		if item, ok := present[core]; ok {
			if size, linux := item.Variants["linux"]; linux {
				entry.Installed, entry.Scoped, entry.SizeBytes = true, true, size
			}
			if size, android := item.Variants["android"]; android {
				entry.AndroidInstalled, entry.AndroidSizeBytes = true, size
			}
		}
		entries = append(entries, entry)
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Name < entries[j].Name })

	return entries
}

// handleRetroLibrary — GET /api/v1/retrogaming/library/{section}.
//
// L'inventaire d'une section du stockage (bios ou cores), lue comme un
// dossier et non comme une console : c'est ce que « Ma bibliothèque »
// montre. Les jeux ont déjà leur route par console — un jeu EST un dossier
// ou un fichier de ce dossier-là, la question ne se pose pas pour eux.
func (server *Server) handleRetroLibrary(w http.ResponseWriter, r *http.Request) {
	var (
		entries []retro_files.LibraryEntry
		err     error
	)
	switch r.PathValue("section") {
	case "bios":
		entries, err = retro_files.ListBiosTree(server.retroBiosRoot())
	case "cores":
		entries, err = retro_files.ListCoreTree(server.retroCoresRoot())
	default:
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "unknown section")
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "failed to read section: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, entries)
}

// handleRetroBiosDirs — GET /api/v1/retrogaming/library/bios-dirs.
//
// La table « console → dossier de BIOS », telle quelle. L'interface en a
// besoin pour l'INVERSE : elle voit un dossier « psx » et doit savoir qu'il
// désigne la PlayStation, sinon un jeu de BIOS parfaitement rangé passe
// tout entier pour inconnu. Recopier cette table côté page l'aurait fait
// diverger au premier ajout.
func (server *Server) handleRetroBiosDirs(w http.ResponseWriter, r *http.Request) {
	dirs := map[string]string{}
	for _, console := range consoles.All() {
		if folder := consoles.BiosDir(console.ID); folder != "" {
			dirs[console.ID] = folder
		}
	}
	writeJSON(w, http.StatusOK, dirs)
}

// handleRetroServeRom — GET/HEAD /api/v1/retrogaming/{consoleId}/roms/{ref}.
// Un jeu d'un seul fichier part tel quel ; un dossier, en archive (sendStored).
func (server *Server) handleRetroServeRom(w http.ResponseWriter, r *http.Request) {
	server.serveRomFile(w, r, r.PathValue("consoleId"), r.PathValue("ref"))
}

// serveRomFile — LE MÊME CODE POUR LES DEUX CHEMINS.
//
// Deux routes mènent au même fichier : celle qui exige un en-tête (la fiche,
// via `fetch`) et celle qui consomme un ticket (le navigateur, sans en-tête —
// voir retro_download_ticket.go). Elles servent donc par CE corps commun, et
// non par deux copies : deux chemins qui ne résolvent pas pareil, c'est un
// téléchargement qui marche d'un côté et 404 de l'autre, sans que rien ne le
// dise. La console et la référence arrivent en argument parce qu'elles viennent
// de l'URL dans un cas et du ticket dans l'autre.
func (server *Server) serveRomFile(w http.ResponseWriter, r *http.Request, consoleID, ref string) {
	if refuseStoreDownload(w, consoleID) {
		return
	}
	// UN JEU D'UNE RESSOURCE EXTERNE (`res<id>:`, le Catalogue, `#808`) : servi depuis elle.
	if _, _, ok := resources.ParseReference(ref); ok {
		if catalog, id, inner, found := server.resourceGame(consoleID, ref); found &&
			catalog.ServeGame(w, r, id, consoleID, inner, func(status int, code, message string) { writeErrorCode(w, status, code, message) }) {
			return
		}
		writeErrorCode(w, http.StatusNotFound, "game_not_found", "rom not found")

		return
	}
	// La bibliothèque, puis les disques internes (chantier 23) : un ami voit
	// les deux comme une seule, et télécharge un jeu là où il est.
	path, _, _, err := server.findRom(r.Context(), consoleID, ref)
	if errors.Is(err, os.ErrNotExist) {
		writeErrorCode(w, http.StatusNotFound, "game_not_found", "rom not found")
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid rom reference: "+err.Error())
		return
	}
	sendStored(w, r, path)
}

// sendStored — UN FICHIER OU UN DOSSIER DE LA BIBLIOTHÈQUE, en un seul téléchargement (gamecopy.Download) : un jeu, un BIOS ou
// un correctif en dossier. Son nom, avec son extension, est celui du disque.
func sendStored(w http.ResponseWriter, r *http.Request, path string) {
	shelf, err := gamecopy.Local(path)
	if err == nil {
		err = gamecopy.Download(w, r, shelf)
	}
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "storage_failed", "this cannot be read: "+err.Error())
	}
}

// handleRetroDeleteRom — DELETE /api/v1/retrogaming/{consoleId}/roms/{ref}.
//
// SYMÉTRIQUE DU GET, volontairement : même résolveur, même identifiant, mêmes
// formes d'erreur. Un jeu se désigne d'une seule façon, qu'on le lise ou qu'on
// l'efface — c'est ce qui évite qu'une des deux routes accepte une référence
// que l'autre refuse.
//
// `RemoveAll` et non `Remove` : un jeu peut ÊTRE un dossier (un .cue et ses
// pistes, un dump en plusieurs fichiers). `ResolveCatalogRom` le dit déjà par
// son `isDir`, dont le GET se sert pour zipper à la volée ; ici les deux cas
// s'effacent pareil, donc il n'y a rien de plus à décider.
//
// Aucune invalidation de catalogue à appeler : il se rafraîchit sur l'âge des
// dossiers (`catalogIsStale`), et supprimer change justement la date du dossier
// parent. Le jeu aura disparu au prochain listage.
func (server *Server) handleRetroDeleteRom(w http.ResponseWriter, r *http.Request) {
	consoleID := r.PathValue("consoleId")
	reference := r.PathValue("ref")

	// `?disk=<nom>` — la copie de CE disque interne (chantier 23), celle que
	// l'administrateur regarde ; sans lui, celle de la bibliothèque.
	romsRoot := server.retroRomsRoot()
	if name := r.URL.Query().Get("disk"); name != "" {
		disk, ok := server.diskNamed(w, r, name)
		if !ok {
			return
		}
		romsRoot = disk.RomsDir()
	}

	path, _, err := retro_files.ResolveCatalogRom(romsRoot, consoleID, reference)
	if errors.Is(err, os.ErrNotExist) {
		writeErrorCode(w, http.StatusNotFound, "game_not_found", "rom not found")

		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid rom reference: "+err.Error())

		return
	}

	// Ce que streamex en a déballé (un jeu PS4), lu AVANT de supprimer.
	var stems []string
	if consoleID == "ps4" {
		stems = pkgStems(path)
	}
	// EN TÂCHE SUIVIE (le porteur, 2026-11-17 : « La suppression des gros jeux c'est long. Il faudra le mettre dans
	// notifications avec la progression ») : un gros jeu PS4 mettait des minutes à partir, la page attendait sans rien
	// dire. La suppression part comme un téléchargement (`Kind: remove`, facade.RemoveTree) ; la réponse donne son
	// identifiant tout de suite (202), sa progression se lit au sujet `download/<id>` et dans la liste `downloads`.
	label := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
	removeID, err := server.downloads.Start(facade.DownloadJob{
		Owner: auth.Username(r.Context()), Label: label, Key: "remove:" + romsRoot + ":" + consoleID + ":" + reference, Kind: "remove",
		Run: func(ctx context.Context) (int, []byte) {
			if err := facade.RemoveTree(ctx, path); err != nil {
				return http.StatusInternalServerError, facade.ErrorBody("delete_failed", "suppression impossible : "+err.Error())
			}
			server.forgetUnpacked(ctx, stems)
			server.gameRemoved(romsRoot, consoleID)

			return http.StatusOK, facade.OKBody(map[string]any{"consoleId": consoleID, "reference": reference, "removed": true})
		},
	})
	if errors.Is(err, facade.ErrDownloadPending) {
		writeErrorCode(w, http.StatusConflict, "delete_pending", "this game is already being removed")

		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{
		"consoleId": consoleID, "reference": reference, "downloadId": removeID,
	})
}

// gameRemoved — un jeu de cette console vient de quitter `romsRoot` : il part de la liste avec lui, sans attendre que le
// système dise que le dossier a changé (dropped_files.go), ce qu'il ne dit pas d'un partage réseau.
func (server *Server) gameRemoved(romsRoot, consoleID string) {
	if romsRoot == server.retroRomsRoot() {
		server.refreshConsoleRoms(consoleID)

		return
	}
	retro_files.RefreshCatalog(romsRoot)
	server.gamesChanged.Mark(consoles.WithShowing([]string{consoleID})...)
}

// pkgStems — les .pkg d'un jeu PS4 (un fichier, ou un dossier qui en porte
// plusieurs : le jeu et sa mise à jour), sous le nom où streamex les déballe :
// `cache/installs/ps4/<nom sans .pkg>` (adapter/generic.go).
func pkgStems(path string) []string {
	stems := []string{}
	_ = filepath.WalkDir(path, func(file string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() && strings.EqualFold(filepath.Ext(file), ".pkg") {
			stems = append(stems, strings.TrimSuffix(filepath.Base(file), filepath.Ext(file)))
		}

		return nil
	})

	return stems
}

// forgetUnpacked — LE DÉBALLÉ D'UN JEU PS4 PART AVEC LUI (chantier 22) :
// partagé par tous les comptes, il restait sinon orphelin pour toujours (FF7
// Remake : 145 Go). Sauf si un autre .pkg du même nom reste, dans la
// bibliothèque ou sur un disque interne : streamex le déballerait au même
// endroit, et il servirait encore.
func (server *Server) forgetUnpacked(ctx context.Context, stems []string) {
	if len(stems) == 0 {
		return
	}
	remaining := map[string]bool{}
	roots := []string{server.retroRomsRoot()}
	for _, disk := range server.presentDisks(ctx) {
		roots = append(roots, disk.RomsDir())
	}
	for _, root := range roots {
		for _, stem := range pkgStems(filepath.Join(root, "ps4")) {
			remaining[stem] = true
		}
	}
	for _, stem := range stems {
		if remaining[stem] {
			continue
		}
		unpacked := installs.Dir(server.storageRoot, "ps4", stem)
		for _, leftover := range []string{unpacked, unpacked + ".partial", unpacked + ".lock"} {
			if err := os.RemoveAll(leftover); err != nil {
				slog.Warn("déballé non retiré", "path", leftover, "error", err)
			}
		}
		slog.Info("déballé retiré avec son jeu", "game", stem)
	}
}

// serveWritten rend un fichier qu'une partie a écrit (storage.OpenWritten) ; faux quand il n'y en a pas : rien n'est encore répondu.
func serveWritten(w http.ResponseWriter, r *http.Request, path string) bool {
	file, err := storage.OpenWritten(path)
	if err != nil {
		return false
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return false
	}
	http.ServeContent(w, r, path, info.ModTime(), file)

	return true
}

// handleRetroScreenshot — GET /api/v1/retrogaming/savestate/screenshot
func (server *Server) handleRetroScreenshot(w http.ResponseWriter, r *http.Request) {
	consoleID := r.URL.Query().Get("consoleId")
	reference := r.URL.Query().Get("reference")
	// From the token, never the query string — see retroRouter's own doc.
	username := auth.Username(r.Context())
	if consoleID == "" || reference == "" || username == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId and reference are required")
		return
	}
	root, owner, ok := server.saveTree(w, r)
	if !ok {
		return
	}
	slot, err := strconv.Atoi(r.URL.Query().Get("slot"))
	if err != nil {
		slot = retro_files.AutoSaveSlot()
	}
	path, err := retro_files.StateFilePath(root, owner, consoleID, reference, slot, ".png")
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid path")
		return
	}
	if !serveWritten(w, r, path) {
		writeErrorCode(w, http.StatusNotFound, "no_image", "no screenshot found")
	}
}

// handleRetroSaveFile — GET /api/v1/retrogaming/savestate/file
//
// L'ÉTAT LUI-MÊME, et c'est ce qui manquait pour synchroniser (#181). On savait
// lister les emplacements, lire la vignette d'un créneau et en supprimer un,
// mais jamais obtenir l'état ni le déposer : écrire ne passait que par le
// WebSocket d'une session EN COURS, donc supposait un émulateur qui tourne —
// inutilisable pour copier une sauvegarde d'un serveur à l'autre.
//
// C'EST LE NAVIGATEUR QUI TRANSFÈRE, et cette route est donc appelée aussi
// depuis une AUTRE origine. Lui seul tient les deux clés — notre jeton et le
// compte chez le pair —, ce dernier ne vivant que dans son `localStorage` : il
// n'existe aucune session de pair côté serveur. Rien à ouvrir pour autant, le
// kernel répond déjà en cross-origin, pré-vol compris (`withCORS`, api.go).
func (server *Server) handleRetroSaveFile(w http.ResponseWriter, r *http.Request) {
	consoleID := r.URL.Query().Get("consoleId")
	reference := r.URL.Query().Get("reference")
	// Du jeton, jamais de la requête — voir la doc de retroRouter.
	username := auth.Username(r.Context())
	if consoleID == "" || reference == "" || username == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId and reference are required")
		return
	}
	root, owner, ok := server.saveTree(w, r)
	if !ok {
		return
	}
	slot, err := strconv.Atoi(r.URL.Query().Get("slot"))
	if err != nil || slot < 0 || slot >= retro_files.MaxSaveSlots() {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "slot is required")
		return
	}
	path, err := retro_files.StateFilePath(root, owner, consoleID, reference, slot, ".state")
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid path")
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	if !serveWritten(w, r, path) {
		writeErrorCode(w, http.StatusNotFound, "save_not_found", "no save in this slot")
	}
}

// maxSaveStateBytes — le plus gros état reçu. Le plus lourd mesuré pèse
// 104 Mo (une Wii, 2026-10-28) ; sans plafond, un compte remplissait le
// disque d'un seul envoi (revue de sécurité du kernel, #601).
const maxSaveStateBytes = 512 << 20

// handleRetroSaveFileUpload — POST /api/v1/retrogaming/savestate/file
//
// LE CORPS EST LES OCTETS, PAS DU JSON, et cette convention est CHOISIE faute
// de précédent : aucune route de ce kernel ne recevait de fichier jusqu'ici,
// tout `r.Body` y étant du JSON de commande. Un état de PS2 pèse des dizaines
// de mégaoctets, que du base64 gonflerait d'un tiers en les gardant tous en
// mémoire ; ils s'écrivent au fil de l'eau, et la lecture ci-dessus rend
// déjà des octets bruts — les deux sens se ressemblent.
//
// DANS UNE COPIE, JAMAIS DANS LE PRINCIPAL (chantier 38, le porteur,
// 2026-10-29 : « chaque upload qu'on fera sur des serveurs fédérés, ça ne va
// pas remplacer la sauvegarde principale, ça va juste aller dans le
// sous-dossier sources/{nom serveur} »). `source` est le nom que la fédération
// donne à l'expéditeur (saves.SourceName) ; `title`, le titre du jeu, gardé
// avec la copie pour un jeu qu'ici n'a pas ; `screenshot=1` dépose la vignette
// de l'emplacement au lieu de son état. Seule la restauration
// (`POST /api/v1/saves/states/restore`), un geste d'ici, écrit le principal.
func (server *Server) handleRetroSaveFileUpload(w http.ResponseWriter, r *http.Request) {
	consoleID := r.URL.Query().Get("consoleId")
	reference := r.URL.Query().Get("reference")
	username := auth.Username(r.Context())
	if consoleID == "" || reference == "" || username == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId and reference are required")
		return
	}
	slot, err := strconv.Atoi(r.URL.Query().Get("slot"))
	if err != nil || slot < 0 || slot >= retro_files.MaxSaveSlots() {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "slot is required")
		return
	}
	// LA DATE DE L'ORIGINAL, quand on copie (storage.ParseSaveTimestamp, #395).
	saved, err := storage.ParseSaveTimestamp(r.URL.Query().Get("timestamp"))
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "storage_failed", err.Error())
		return
	}
	source := saves.SourceName(r.URL.Query().Get("source"))
	if source == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "source is required: an upload only writes into a copy")
		return
	}
	root, owner, err := saves.TreeParts(server.retroSavesRoot(), username, source)
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid save source")
		return
	}
	ext := ".state"
	if r.URL.Query().Get("screenshot") == "1" {
		ext = ".png"
	}
	path, err := retro_files.StateFilePath(root, owner, consoleID, reference, slot, ext)
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid path")
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "saves_failed", "cannot create the save directory")
		return
	}

	// VIDE, IL NE S'ÉCRIT PAS : l'état d'avant reste. Un transfert coupé non plus (storage.WriteFrom) : il laisserait un état
	// tronqué SOUS LE NOM D'UN ÉTAT VALIDE, que le prochain chargement accepterait avant de planter l'émulateur.
	body := bufio.NewReader(http.MaxBytesReader(w, r.Body, maxSaveStateBytes))
	if _, err := body.Peek(1); errors.Is(err, io.EOF) {
		writeErrorCode(w, http.StatusBadRequest, "save_empty", "the save is empty")
		return
	}
	written, err := storage.WriteFrom(path, body, 0o644)
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		writeErrorCode(w, http.StatusRequestEntityTooLarge, "save_too_large", "the save is too large")
		return
	case storage.IsFull(err):
		writeErrorCode(w, http.StatusInsufficientStorage, "disk_full", "cannot write the save: the disk is full")
		return
	case err != nil:
		writeErrorCode(w, http.StatusInternalServerError, "saves_failed", "cannot write the save")
		return
	}

	if err := storage.KeepSaveTimestamp(path, saved); err != nil {
		slog.Warn("save timestamp not kept", "path", path, "error", err)
	}
	if err := saves.Remember(filepath.Join(root, owner), saves.Named{Console: consoleID, Save: reference, Game: saves.Announced(r.URL.Query(), reference)}); err != nil {
		slog.Warn("save title not kept", "source", source, "error", err)
	}

	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sizeBytes": written})
}

// handleRetroSaveSlots — GET /api/v1/retrogaming/savestate/slots
func (server *Server) handleRetroSaveSlots(w http.ResponseWriter, r *http.Request) {
	consoleID := r.URL.Query().Get("consoleId")
	reference := r.URL.Query().Get("reference")
	username := auth.Username(r.Context())
	if consoleID == "" || reference == "" || username == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId and reference are required")
		return
	}
	root, owner, ok := server.saveTree(w, r)
	if !ok {
		return
	}

	slots := make([]retroSaveSlotInfo, retro_files.MaxSaveSlots())
	for i := range slots {
		slots[i] = retroSaveSlotInfo{Slot: i}
		path, err := retro_files.StateFilePath(root, owner, consoleID, reference, i, ".state")
		if err != nil {
			continue
		}
		if info, err := os.Stat(path); err == nil {
			slots[i].Exists = true
			modTime := info.ModTime()
			slots[i].Timestamp = &modTime
			slots[i].SizeBytes = info.Size()
		}
	}
	writeJSON(w, http.StatusOK, slots)
}

// retroSaveSlotInfo — one entry in the slots list; Timestamp is a pointer
// (null, not Go's zero date) when the slot is empty.
type retroSaveSlotInfo struct {
	Slot      int        `json:"slot"`
	Exists    bool       `json:"exists"`
	Timestamp *time.Time `json:"timestamp,omitempty"`
	// SizeBytes et Timestamp reconnaissent une sauvegarde déjà copiée : une
	// copie garde la date de l'original (`timestamp` à l'envoi, #395).
	SizeBytes int64 `json:"sizeBytes,omitempty"`
}

// handleRetroUserSaves — GET /api/v1/retrogaming/savestate/user?username=
func (server *Server) handleRetroUserSaves(w http.ResponseWriter, r *http.Request) {
	username := auth.Username(r.Context())
	if username == "" {
		writeErrorCode(w, http.StatusUnauthorized, "auth_required", "authentication required")
		return
	}
	root, owner, ok := server.saveTree(w, r)
	if !ok {
		return
	}
	diskRoots := []string{}
	for _, disk := range server.presentDisks(r.Context()) {
		diskRoots = append(diskRoots, disk.RomsDir())
	}
	entries, err := retro_files.ListUserSaveStates(server.retroRomsRoot(), root, owner, diskRoots...)
	if err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "saves_failed", fmt.Sprintf("failed to list saves: %v", err))
		return
	}
	// LE NOM SE GARDE AVEC LA SAUVEGARDE (chantier 76) : ce que le catalogue
	// nomme s'écrit dans `titles.json` du rangement, avec la référence et le
	// chemin du jeu ; un jeu qu'ici n'a pas (parti de la bibliothèque, ou venu
	// d'ailleurs avec une copie) y retrouve son nom.
	tree := filepath.Join(root, owner)
	known := saves.Known(tree)
	named := []saves.Named{}
	pathOf := retroPaths(append([]string{server.retroRomsRoot()}, diskRoots...))
	for index, entry := range entries {
		game, found := known(entry.ConsoleID, entry.Reference)
		entries[index].Copy = game.Copy
		if entry.Title != entry.Reference {
			named = append(named, saves.Named{Console: entry.ConsoleID, Save: entry.Reference,
				Game: saves.KnownGame{Title: entry.Title, ID: entry.Reference, Path: pathOf(entry.ConsoleID, entry.Reference), Copy: game.Copy}})
		} else if found {
			entries[index].Title = game.Title
		}
	}
	if err := saves.Remember(tree, named...); err != nil {
		slog.Warn("save titles not kept", "error", err)
	}
	writeJSON(w, http.StatusOK, entries)
}

// retroPaths — le chemin d'un jeu du rétro depuis son dossier des jeux
// (« nes/Metroid.nes »), dans la bibliothèque puis sur les disques : une
// lecture du catalogue par console et par dossier.
func retroPaths(roots []string) func(consoleID, reference string) string {
	read := map[string][]map[string]string{}

	return func(consoleID, reference string) string {
		if _, done := read[consoleID]; !done {
			for _, root := range roots {
				paths, _ := retro_files.CatalogPaths(root, consoleID)
				read[consoleID] = append(read[consoleID], paths)
			}
		}
		for index, paths := range read[consoleID] {
			if path, found := paths[reference]; found {
				return relativeTo(roots[index], path)
			}
		}

		return ""
	}
}

// handleRetroDeleteSave — DELETE /api/v1/retrogaming/savestate
func (server *Server) handleRetroDeleteSave(w http.ResponseWriter, r *http.Request) {
	consoleID := r.URL.Query().Get("consoleId")
	reference := r.URL.Query().Get("reference")
	username := auth.Username(r.Context())
	if consoleID == "" || reference == "" || username == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId and reference are required")
		return
	}
	root, owner, ok := server.saveTree(w, r)
	if !ok {
		return
	}
	slot, err := strconv.Atoi(r.URL.Query().Get("slot"))
	if err != nil || slot < 0 || slot >= retro_files.MaxSaveSlots() {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid slot")
		return
	}
	if err := retro_files.RemoveSaveFiles(root, owner, consoleID, reference, slot); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "delete_failed", fmt.Sprintf("failed to delete: %v", err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// handleRetroDeleteGameSaves — DELETE /api/v1/retrogaming/savestate/game
func (server *Server) handleRetroDeleteGameSaves(w http.ResponseWriter, r *http.Request) {
	consoleID := r.URL.Query().Get("consoleId")
	reference := r.URL.Query().Get("reference")
	username := auth.Username(r.Context())
	if consoleID == "" || reference == "" || username == "" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "consoleId and reference are required")
		return
	}
	root, owner, ok := server.saveTree(w, r)
	if !ok {
		return
	}
	for i := 0; i < retro_files.MaxSaveSlots(); i++ {
		if err := retro_files.RemoveSaveFiles(root, owner, consoleID, reference, i); err != nil {
			writeErrorCode(w, http.StatusInternalServerError, "delete_failed", fmt.Sprintf("failed to delete: %v", err))
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// retroRouter — chi subrouter for the /api/v1/retrogaming/* surface (mounted
// by Routes). chi resolves the overlapping wildcard patterns by static
// segments; the stdlib ServeMux rejects them outright.
// retroRouter — the whole /api/v1/retrogaming surface, behind the SAME JWT
// middleware as /api/v1. It used to be mounted with no authentication at all
// while the /api/v1 routes right beside it were guarded, which is the kind of
// asymmetry nobody re-reads: launching a container, downloading a ROM and
// deleting someone's save states were all reachable from the LAN without a
// token (the port is published on 0.0.0.0).
//
// Two consequences worth knowing:
//
//   - every handler here takes the username from auth.Username(ctx), never
//     from a query parameter. A caller-supplied username was both an
//     impersonation vector (launch a session as someone else) and the source
//     of the path traversal in retro_files.stateFilePath;
//   - /stream/ws is registered OUTSIDE this middleware and does its own check
//     on ?token=. A browser cannot attach an Authorization header to a
//     WebSocket handshake — same reason /api/v1/facade/ws authenticates that
//     way.
func (server *Server) retroRouter() http.Handler {
	router := chi.NewRouter()

	// WebSocket first, on its own auth path (see the doc above).
	router.Get("/stream/ws", server.handleRetroStreamWS)

	// LE TÉLÉCHARGEMENT PAR TICKET, hors middleware pour la MÊME raison que le
	// WebSocket juste au-dessus : un navigateur qui navigue vers un lien ne
	// peut pas y attacher d'en-tête Authorization. Ce n'est pas une brèche mais
	// l'inverse — le ticket ne porte aucune identité, ne vaut que pour UN jeu
	// nommé à l'émission, expire en une minute et se consomme au premier usage
	// (retro_download_ticket.go). Son ÉMISSION, elle, est authentifiée.
	//
	// Un segment statique l'emporte sur un paramètre chez chi : `/downloads/x`
	// ne peut donc pas être capté par `/{id}/status`, exactement comme
	// `/stream/ws`.
	router.Get("/downloads/{ticket}", server.handleRetroDownloadByTicket)
	router.Head("/downloads/{ticket}", server.handleRetroDownloadByTicket)
	// L'archive des métadonnées d'un jeu, par la même mécanique et ses propres tickets (metadata_archive.go).
	router.Get("/downloads/metadata/{ticket}", server.handleMetadataArchiveByTicket)
	router.Head("/downloads/metadata/{ticket}", server.handleMetadataArchiveByTicket)
	// CE SERVEUR, SANS COMPTE (chantier 107, self_listing.go) : ce que la page À propos › Ce serveur montre à un
	// visiteur — rien de privé.
	router.Get("/listing/public", server.handlePublicListing)

	// Group, not Use: chi panics if middleware is declared after a route on
	// the same mux, and /stream/ws above has to stay outside it.
	router.Group(func(guarded chi.Router) {
		guarded.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(auth.Middleware(server.config.JWTSecret, next.ServeHTTP))
		})

		guarded.Get("/consoles", server.handleRetroConsoles)
		// L'image d'une console (console_images.go, chantier 49) : la lire est
		// ouvert à tous, la remplacer est un geste d'administration.
		guarded.Get("/consoles/{consoleId}/image", server.handleConsoleImage)
		guarded.Get("/consoles/{consoleId}/image/source", server.handleConsoleImageSource)
		guarded.Put("/consoles/{consoleId}/image", adminOnly(server.handleConsoleImageUpload))
		guarded.Delete("/consoles/{consoleId}/image", adminOnly(server.handleConsoleImageDelete))
		// Le fond de son écran : les images de metadata/<console>/background/.
		// Huit emplacements, chacun rempli d'une image choisie chez un
		// fournisseur (chantier 53, P9 : remarques d et e du porteur).
		guarded.Get("/consoles/{consoleId}/backgrounds", server.handleConsoleBackgrounds)
		guarded.Get("/consoles/{consoleId}/backgrounds/search", adminOnly(server.handleConsoleBackgroundSearch))
		guarded.Get("/consoles/{consoleId}/backgrounds/{name}", server.handleConsoleBackground)
		guarded.Post("/consoles/{consoleId}/backgrounds/reset", adminOnly(server.handleConsoleBackgroundsReset))
		guarded.Put("/consoles/{consoleId}/backgrounds/slots/{slot}", adminOnly(server.handleConsoleBackgroundSet))
		guarded.Post("/consoles/{consoleId}/backgrounds/slots/{slot}/reset", adminOnly(server.handleConsoleBackgroundSlotReset))
		// LES RESSOURCES INTERNES (chantier 23) : les autres disques de jeux
		// de cette machine. Les lister est ouvert à tous (le sélecteur de la
		// page des jeux) ; les relire est un geste d'administration.
		guarded.Get("/disks", server.handleInternalDisks)
		// Les ressources externes (`#808`, resources_api.go) : administrateur seulement.
		guarded.Get("/resources", adminOnly(server.handleListResources))
		guarded.Get("/resources/catalog", server.handleLentResources)
		guarded.Post("/resources", adminOnly(server.handleAddResource))
		guarded.Patch("/resources/{id}", adminOnly(server.handleUpdateResource))
		guarded.Delete("/resources/{id}", adminOnly(server.handleRemoveResource))
		guarded.Post("/resources/{id}/rescan", adminOnly(server.handleRescanResource))
		guarded.Post("/resources/{id}/storage/{section}", adminOnly(server.handleResourceStorageImport))
		guarded.Delete("/resources/{id}/storage/roms", adminOnly(server.handleResourceCopyDiscard))
		guarded.Post("/disks/{name}/rescan", adminOnly(server.handleInternalDiskRescan))
		// Ce qu'un disque apporte d'autre que des jeux (chantier 24) — ses
		// cœurs, BIOS, paramètres et correctifs. L'importer dans le dossier
		// est la commande `download` (facadeDownload, route `disk`), qui
		// rejoue handleDiskStorageImport ; le POST d'avant est parti
		// (chantier 53).
		guarded.Get("/disks/{name}/storage/{section}", adminOnly(server.handleDiskStorage))
		// LE LANCEMENT EST PARTI SUR LA PORTE UNIQUE (`POST /api/v1/launch`,
		// #195). `handleRetroLaunch` vit toujours : c'est l'aiguillage qui
		// l'appelle désormais. Le GET ci-dessous RESTE — même chemin, autre
		// verbe, et les confondre coûterait le listage des sessions.
		guarded.Get("/sessions", server.handleRetroList)
		guarded.Get("/{consoleId}/roms", server.handleRetroRoms)
		// Un jeu sur tous les serveurs, le serveur principal compris, ou sur certains, et les consoles où chercher : des gestes
		// du module de la fédération depuis le chantier 107 (search.go), montés avec les autres (api.go).
		// LE STATUT DES JEUX (chantier 30, game_status.go) : un jeu, ou toute
		// sa console d'un geste. Administration seulement ; le lire est ouvert
		// à tous par la liste ci-dessus.
		guarded.Get("/{consoleId}/roms/{ref}/status", adminOnly(server.handleGameStatus))
		guarded.Post("/{consoleId}/roms/{ref}/status", adminOnly(server.handleReportGame))
		guarded.Delete("/{consoleId}/roms/{ref}/status", adminOnly(server.handleRemoveReport))
		guarded.Get("/{consoleId}/status", adminOnly(server.handleGetConsoleStatus))
		guarded.Post("/{consoleId}/status", adminOnly(server.handleConsoleStatus))
		// LE DÉFAUT D'UNE CONSOLE (console_defaults.go, chantier 53) :
		// l'émulateur en service et le BIOS par défaut. Le lire est ouvert à
		// tous (la fiche part de lui) ; le changer est un geste
		// d'administration.
		guarded.Get("/{consoleId}/defaults", server.handleGetConsoleDefaults)
		guarded.Put("/{consoleId}/defaults", adminOnly(server.handlePutConsoleDefaults))
		guarded.Get("/{consoleId}/bios", server.handleRetroBios)
		guarded.Get("/{consoleId}/cores", server.handleRetroCores)
		guarded.Get("/library/bios-dirs", server.handleRetroBiosDirs)
		// Gestion du stockage (storage_admin_api.go) — ce que la machine
		// contient et ce qui lui manque.
		guarded.Get("/storage/cores", adminOnly(server.handleStorageCores))
		guarded.Get("/storage/cores/updates", adminOnly(server.handleCoreUpdates))
		guarded.Post("/storage/cores/previous", adminOnly(server.refreshing(sectionNamed(listing.Cores), server.handleCorePrevious)))
		// Télécharger un cœur ou un émulateur : la commande `download`
		// (facadeDownload, route `cores`), qui rejoue
		// handleStorageCoreDownload ; le POST d'avant est parti (chantier 53).
		// Supprimer un cœur ou un BIOS (#146) : sans ces deux routes, revenir
		// à une version qui marche demandait un accès shell — et le refus
		// d'écraser (#143) donnait une consigne que rien ne savait suivre.
		guarded.Delete("/storage/cores", adminOnly(server.refreshing(sectionNamed(listing.Cores), server.handleStorageCoreDelete)))
		guarded.Get("/storage/bios", adminOnly(server.handleStorageBios))
		// Qui l'a, demandé à chaque source (storage_availability.go, chantier 53).
		guarded.Get("/storage/availability", adminOnly(server.handleStorageAvailability))
		guarded.Delete("/storage/bios", adminOnly(server.refreshing(sectionNamed(listing.Bios), server.handleStorageBiosDelete)))
		guarded.Get("/storage/logs", adminOnly(server.handleStorageLogs))
		guarded.Get("/storage/logs/tail", adminOnly(server.handleStorageLogTail))
		guarded.Get("/storage/logs/file", adminOnly(server.handleStorageLogFile))
		guarded.Delete("/storage/logs", adminOnly(server.handleStorageLogDelete))
		// CE QUI S'ÉCRIT (log_settings.go) : le journal du kernel, ses niveaux,
		// les requêtes, les journaux des parties.
		guarded.Get("/storage/logs/settings", adminOnly(server.handleGetLogSettings))
		guarded.Put("/storage/logs/settings", adminOnly(server.handlePutLogSettings))
		guarded.Get("/storage/server-config", adminOnly(server.handleGetServerConfig))
		guarded.Put("/storage/server-config", adminOnly(server.handlePutServerConfig))
		guarded.Get("/storage/server-update", adminOnly(server.handleServerUpdate))
		guarded.Get("/storage/folders", adminOnly(server.handleStorageFolders))
		// SIGNALER, ce n'est pas LIRE (#191). Les quatre routes ci-dessus sont
		// réservées aux administrateurs parce qu'elles exposent les journaux de
		// tout le monde ; celle-ci n'ajoute qu'une ligne sur ce qui vient
		// d'échouer à celui qui la poste. La réserver aux administrateurs ne
		// laisserait de signalements que de celui qui n'en a pas besoin.
		guarded.Post("/storage/logs/report", server.handleStorageLogReport)
		guarded.Get("/storage/saves", adminOnly(server.handleStorageSaves))
		guarded.Get("/storage/saves/archive", adminOnly(server.handleStorageSavesArchive))
		guarded.Delete("/storage/saves", adminOnly(server.handleStorageSavesDelete))
		// Le cache du dossier (storage_cache_api.go, #448) : ce que le premier
		// lancement d'un jeu installe, montré et vidé entrée par entrée.
		guarded.Get("/storage/cache", adminOnly(server.handleStorageCache))
		guarded.Delete("/storage/cache", adminOnly(server.handleStorageCacheDelete))
		// Les installations (chantier 99) : un jeu PC, Steam et ses jeux — hors du cache.
		guarded.Get("/storage/installs/{consoleId}", adminOnly(server.handleStorageInstalls))
		guarded.Delete("/storage/installs/{consoleId}", adminOnly(server.handleStorageInstallsDelete))
		// Les jeux PC à installer (pc_installs.go) et l'emplacement des jeux installés (installs_place.go), chantier 99.
		guarded.Get("/storage/installs/pc/pending", adminOnly(server.handleStoragePendingInstalls))
		guarded.Get("/storage/installs/pc/places", adminOnly(server.handleStorageInstallsPlaces))
		guarded.Get("/storage/installs/pc/programs", adminOnly(server.handlePCPrograms))
		guarded.Post("/storage/installs/pc/portable", adminOnly(server.handlePCPortable))
		guarded.Post("/storage/installs/pc/confirm", adminOnly(server.handlePCConfirmInstall))
		guarded.Post("/storage/installs/pc/move", adminOnly(server.handlePCMove))
		// Les paramètres des émulateurs (storage_params_api.go, #347) : les
		// mêmes routes que sur le téléphone.
		guarded.Get("/storage/params", adminOnly(server.handleStorageParams))
		// LE LISTING DE CE SERVEUR (chantier 15) : son en-tête — les dates —
		// pour les textes d'aide ; et le refaire, en entier (« Rescan all »)
		// ou une section (l'icône d'un sélecteur de source).
		guarded.Get("/listing", server.handleSelfListing)
		guarded.Post("/listing/rescan", adminOnly(server.handleSelfRescan))
		guarded.Put("/storage/params/{consoleId}/{emulator}", adminOnly(server.refreshing(sectionNamed(listing.Params), server.handleStorageParamsWrite)))
		guarded.Delete("/storage/params/{consoleId}/{emulator}/presets/{preset}", adminOnly(server.refreshing(sectionNamed(listing.Params), server.handleStorageParamsPresetDelete)))
		// Les correctifs (storage_patches_api.go, chantier 15) : ceux d'ici,
		// et en supprimer un.
		guarded.Get("/storage/patches", adminOnly(server.handleStoragePatches))
		guarded.Delete("/storage/patches", adminOnly(server.refreshing(sectionNamed(listing.Patches), server.handleStoragePatchDelete)))
		guarded.Get("/library/{section}", server.handleRetroLibrary)
		guarded.Get("/{consoleId}/roms/{ref}", server.handleRetroServeRom)
		guarded.Head("/{consoleId}/roms/{ref}", server.handleRetroServeRom)
		// L'ÉMISSION d'un ticket de téléchargement : ici, donc authentifiée.
		// C'est la seule moitié du mécanisme qui exige un compte — la
		// consommation se fait sans en-tête, par nécessité de plateforme.
		guarded.Post("/{consoleId}/roms/{ref}/ticket", server.handleRetroMintDownloadTicket)
		// Le ticket de l'archive de ses métadonnées, d'ici ou d'un pair (metadata_archive.go ; le Catalogue).
		guarded.Post("/{consoleId}/roms/{ref}/metadata/ticket", server.handleMintMetadataArchiveTicket)
		// Les images d'un jeu (game_images.go, chantier 49).
		guarded.Get("/{consoleId}/roms/{ref}/images/{kind}", server.handleGameImage)
		// Le texte de sa fiche (game_metadata.go, chantier 49).
		guarded.Get("/{consoleId}/roms/{ref}/metadata", server.handleGameMetadata)
		// Ses gestes d'administration (game_metadata.go, chantier 49 §7).
		guarded.Put("/{consoleId}/roms/{ref}/metadata/manual", adminOnly(server.handleGameMetadataManual))
		guarded.Put("/{consoleId}/roms/{ref}/metadata/manual/images/{kind}", adminOnly(server.handleGameMetadataManualImage))
		guarded.Get("/{consoleId}/roms/{ref}/metadata/images/search", adminOnly(server.handleGameImageSearch))
		// Le correctif d'un jeu, et qui l'a (storage_patches_api.go, chantier 53).
		guarded.Get("/{consoleId}/roms/{ref}/patch", adminOnly(server.handleGamePatch))
		// Son préréglage, que sa fiche montre avant « Jouer » (game_preset_api.go, chantier 95) : à tout joueur.
		guarded.Get("/{consoleId}/roms/{ref}/preset", server.handleGamePreset)
		// Ses codes de triche, et ceux de libretro-database téléchargés sur demande (game_cheats_api.go, chantier 102) :
		// à tout joueur.
		guarded.Get("/{consoleId}/roms/{ref}/cheats", server.handleGameCheats)
		guarded.Post("/{consoleId}/roms/{ref}/cheats/download", server.handleGameCheatsDownload)
		// Ses codes, lus, ajoutés, retirés hors d'une partie (Réglages › Consoles › un jeu, `#902`).
		guarded.Get("/{consoleId}/roms/{ref}/cheats/codes", server.handleGameCheatCodes)
		guarded.Post("/{consoleId}/roms/{ref}/cheats/codes", server.handleGameCheatAdd)
		guarded.Delete("/{consoleId}/roms/{ref}/cheats/codes", server.handleGameCheatRemove)
		guarded.Get("/{consoleId}/roms/{ref}/metadata/candidates", adminOnly(server.handleGameMetadataCandidates))
		guarded.Post("/{consoleId}/roms/{ref}/metadata/fetch", adminOnly(server.handleGameMetadataFetch))
		// La fiche d'un jeu fédéré, copiée dans mes métadonnées sans le jeu (federation_metadata.go ; 2026-11-16).
		guarded.Post("/{consoleId}/roms/{ref}/metadata/copy", adminOnly(server.handleFederatedSheetCopy))
		guarded.Delete("/{consoleId}/roms/{ref}/metadata", adminOnly(server.handleGameMetadataDrop))
		// Les métadonnées sans jeu d'une console (metadata_orphans.go, chantier 53).
		guarded.Get("/{consoleId}/metadata/orphans", adminOnly(server.handleMetadataOrphans))
		guarded.Get("/{consoleId}/metadata/orphans/{gameId}/cover", adminOnly(server.handleMetadataOrphanCover))
		guarded.Delete("/{consoleId}/metadata/orphans/{gameId}", adminOnly(server.handleMetadataOrphanDelete))
		guarded.Get("/savestate/screenshot", server.handleRetroScreenshot)
		guarded.Get("/savestate/slots", server.handleRetroSaveSlots)
		guarded.Get("/savestate/user", server.handleRetroUserSaves)
		guarded.Delete("/savestate", server.handleRetroDeleteSave)
		guarded.Delete("/savestate/game", server.handleRetroDeleteGameSaves)
		// LE FICHIER, dans les deux sens — ce que la synchronisation d'une
		// sauvegarde vers un pair demandait (#181) ; l'envoi n'écrit que dans
		// une copie (chantier 38). Un segment statique l'emporte sur un
		// paramètre chez chi, donc `/savestate/file` ne peut pas être capté
		// ailleurs. Toutes ces routes prennent `?source=` : sans lui le
		// principal, avec lui cette copie (saves_api.go).
		guarded.Get("/savestate/file", server.handleRetroSaveFile)
		guarded.Post("/savestate/file", server.handleRetroSaveFileUpload)
		// SUPPRIMER UN JEU EST OUVERT AUX ADMINISTRATEURS depuis le
		// 2026-09-17, et la raison compte plus que la règle : c'est le
		// RAPATRIEMENT qui l'a rendu réversible.
		//
		// La règle inverse était écrite ici, et elle était juste tant
		// qu'elle a duré. La racine froide était montée en lecture seule,
		// puis, passée en écriture le 2026-09-09, ce commentaire est resté
		// le seul gardien. Son argument : une suppression n'a pas de retour
		// en arrière. Ce n'est plus vrai — on sait reprendre un jeu chez un
		// serveur fédéré ou une ressource distante, et le rapatriement le
		// range tout seul dans le bon dossier. Effacer pour faire de la
		// place redevient donc un geste normal d'administration.
		//
		// CE QUI N'A PAS CHANGÉ : un rôle `user` n'écrit ni n'efface jamais
		// dans la bibliothèque. Le disque est celui de tout le monde, d'où
		// `adminOnly` et non la simple authentification de ses voisines.
		//
		// La liste se refait quand le jeu est parti (gameRemoved), pas à la réponse : la suppression ne fait que commencer.
		guarded.Delete("/{consoleId}/roms/{ref}", adminOnly(server.handleRetroDeleteRom))
	})

	return server.atItsConsole(router)
}
