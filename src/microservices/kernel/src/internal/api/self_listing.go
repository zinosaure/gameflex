package api

// LE LISTING DE CE SERVEUR (chantier 15, décidé par le porteur le 2026-10-13).
//
// Ce qu'il possède — jeux, BIOS, cœurs, correctifs, paramètres — rangé dans
// `cache/listing/self/`, au format de tous les listings (gameflex/storage/
// listing). Ses propres écrans le lisent, au lieu de relire le disque : « on
// utilise ce fichier pour lister les éléments » (le porteur). Et c'est lui que
// la fédération sert à un ami.
//
// IL SUIT CE QUE GAMEFLEX ÉCRIT : un jeu importé ou supprimé, un cœur
// téléchargé, des paramètres enregistrés refont leur section (refreshSelf) ;
// et ce qu'on dépose à la main, que le système annonce (dropped_files.go,
// chantier 111). « Rescan all » reste pour ce qu'il n'annonce pas : ce qu'une
// autre machine écrit sur un partage réseau.

import (
	"log/slog"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"gameflex/consoles"
	"gameflex/emuparams"
	"gameflex/facade"
	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage"
	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
)

// selfMu — un parcours de ce serveur à la fois : deux « Rescan all » croisés
// réécriraient le même dossier.
var selfMu sync.Mutex

// patchesRoot — les correctifs que l'administrateur dépose : `patches/` du
// dossier, à côté de `params/` (voir l'entrypoint Wii U). La même
// variable que les paramètres : un test la remplace, et rien n'écrit alors
// dans la vraie bibliothèque.
func patchesRoot() string {
	return filepath.Join(paramsRoot, "patches")
}

// selfServer — qui sert ce listing : son nom, et sa version.
func (server *Server) selfServer() *listing.Server {
	return &listing.Server{
		Hostname: server.federationHostname(),
		Version:  os.Getenv("GAMEFLEX_VERSION"),
		Commit:   os.Getenv("GITHUB_COMMIT_SHA"),
	}
}

// libraryRoots — où une bibliothèque range ses sections : le dossier de ce
// serveur, ou un disque interne (chantier 24), rangés de la même façon.
type libraryRoots struct {
	Roms, Cores, Bios, Patches, Params string
	// Steam — le dossier des manifestes de Steam (catalog.SteamLibrary), pour ce serveur seulement : ses jeux ne sont
	// pas sur ses disques. Vide : aucun jeu Steam.
	Steam string
	// Installs — la racine des installations de cette bibliothèque (installs/ sous elle, chantier 99) : ses jeux PC
	// sont ceux qui y sont installés (pcGameItems), pas ses sources. Vide : aucun jeu PC.
	Installs string
	// Status — les statuts des jeux (chantier 30), toujours ceux de ce
	// serveur ; sans Backend : les jeux partent sans leurs signalements.
	Status gamestatus.Store
}

// selfRoots — les sections du dossier de ce serveur. `params/` et `patches/`
// suivent `paramsRoot`, qu'un test déplace.
func (server *Server) selfRoots() libraryRoots {
	return libraryRoots{
		Roms: server.retroRomsRoot(), Cores: server.retroCoresRoot(), Bios: server.retroBiosRoot(),
		Patches: patchesRoot(), Params: paramsRoot, Status: server.statusStore(),
		Steam:    catalog.SteamLibrary(docker.SteamHome(server.steamRoot())),
		Installs: server.storageRoot,
	}
}

// selfSection — une section de ce serveur, lue sur le disque : ce qu'on vient d'y écrire y est.
func (server *Server) selfSection(section string) map[string][]listing.Item {
	roots := server.selfRoots()
	if section == listing.Roms {
		retro_files.RefreshCatalog(roots.Roms)
	}

	return librarySection(roots, section)
}

// romItems — les jeux d'UNE console d'une bibliothèque, avec leurs
// signalements (chantier 30), sans les versions : ce que le listing publie.
// Nil quand la console est illisible ou vide.
func romItems(roots libraryRoots, consoleID string) []listing.Item {
	// Une boutique n'a pas de dossier sous roms/ : ses jeux sont ceux qu'elle a installés (chantier 98, S3).
	if consoles.IsStore(consoleID) {
		return steamItems(roots.Steam)
	}
	var reports map[string][]gamestatus.Report
	if roots.Status.Backend != nil {
		console, err := roots.Status.Load(consoleID)
		if err != nil {
			slog.Warn("game status unreadable", "console", consoleID, "error", err)
		}
		reports = console.Games
	}
	// LES JEUX PC (chantier 99) : ceux qui sont installés ici, pas leurs sources (Réglages › PC).
	if consoles.HasInstalls(consoleID) {
		return pcGameItems(roots, reports)
	}
	roms, err := retro_files.ListCatalog(roots.Roms, consoleID, "")
	if err != nil {
		return nil // une console illisible n'emporte pas les autres
	}
	var items []listing.Item
	for _, rom := range roms {
		items = append(items, listing.Item{
			ID: rom.Reference, Name: rom.Title, Files: rom.Files, Dir: rom.Folder, Size: rom.SizeBytes,
			Reports: gamestatus.Public(reports[rom.Reference]), Engine: rom.Engine, Console: rom.Console,
		})
	}

	return items
}

// librarySection — une section d'une bibliothèque, lue sur le disque, à la
// forme de tous les listings. Rien n'y est écrit : un disque interne se lit
// de la même façon que le dossier de ce serveur.
func librarySection(roots libraryRoots, section string) map[string][]listing.Item {
	items := map[string][]listing.Item{}
	switch section {
	case listing.Roms:
		for _, summary := range retro_files.CountCatalog(roots.Roms) {
			// Les sources des jeux PC ne sont pas des jeux de la bibliothèque (pcGameItems, plus bas).
			if summary.Count == 0 || consoles.HasInstalls(summary.ID) {
				continue
			}
			if found := romItems(roots, summary.ID); len(found) > 0 {
				items[summary.ID] = found
			}
		}
		// LES JEUX STEAM (chantier 98, S3) : ceux que Steam a installés. Ils se jouent ici et depuis un serveur ami, et
		// ne se téléchargent pas (le porteur, 2026-12-06 : « Je suis d'accord avec le fait de ne pas partager les jeux à
		// télécharger. Mais en Fédération on doit pouvoir y jouer »).
		if found := romItems(roots, "steam"); len(found) > 0 {
			items["steam"] = found
		}
		// LES JEUX PC INSTALLÉS (chantier 99), pas leurs sources.
		if found := romItems(roots, "pc"); len(found) > 0 {
			items["pc"] = found
		}
	case listing.Cores:
		for _, console := range consoles.All() {
			entries, err := retro_files.ListCoreFiles(roots.Cores, console.ID)
			if err != nil {
				continue
			}
			for _, entry := range entries {
				// Rangé sous sa console, comme GameFlex les dépose : un cœur à
				// plat (`cores/<fichier>`) est l'ancien rangement, qui n'a plus
				// cours (aucun sur les deux piles, 2026-10-13).
				if !entry.Scoped && !entry.AndroidInstalled {
					continue
				}
				variants := map[string]int64{}
				if entry.Scoped {
					variants["linux"] = entry.SizeBytes
				}
				if entry.AndroidInstalled {
					variants["android"] = entry.AndroidSizeBytes
				}
				items[console.ID] = append(items[console.ID], listing.Item{
					Name: entry.Name, Size: entry.SizeBytes, Variants: variants,
				})
			}
			// LES FICHIERS DES ÉMULATEURS DE BUREAU : un élément par fichier, sous
			// son nom. Les paquets du téléphone (chantier 28) sous la variante
			// « bundle » — un téléphone y cherche le nom exact que son APK
			// attend —, ceux du serveur sous « emulator » (chantier 29) : c'est
			// par eux qu'un ami prend la dernière version chez nous.
			for _, file := range retro_files.ListEmulatorFiles(roots.Cores, console.ID) {
				variant := "emulator"
				if file.Phone {
					variant = "bundle"
				}
				items[console.ID] = append(items[console.ID], listing.Item{
					Name: file.File, Size: file.SizeBytes,
					Variants: map[string]int64{variant: file.SizeBytes},
				})
			}
		}
	case listing.Bios:
		for _, console := range consoles.All() {
			entries, err := retro_files.ListBiosEntries(roots.Bios, console.ID)
			if err != nil {
				continue
			}
			for _, entry := range entries {
				items[console.ID] = append(items[console.ID], listing.Item{
					Name: entry.Name, Dir: entry.IsFolder, Size: entry.SizeBytes,
				})
			}
		}
	case listing.Patches:
		items = listing.LocalTree(roots.Patches)
	case listing.Params:
		items = paramsItems(emuparams.Store{Root: roots.Params}.Inventory())
	}

	return items
}

// steamItems — les jeux Steam installés sous `library`, à la forme des jeux du listing : la référence de leur manifeste
// (celle que le kernel retrouve au lancement, catalog.Steam), leur nom, leur taille. Rien sans dossier.
func steamItems(library string) []listing.Item {
	if library == "" {
		return nil
	}
	var items []listing.Item
	for _, game := range catalog.SteamGames(library) {
		items = append(items, listing.Item{ID: storage.RomID("steam", game.RelPath), Name: game.Title, Size: game.SizeBytes})
	}

	return items
}

// paramsItems — ce que les paramètres d'ici ont de propre, à la forme du
// listing : un élément par émulateur. Le même chez le téléphone.
func paramsItems(inventory []emuparams.Shared) map[string][]listing.Item {
	items := map[string][]listing.Item{}
	for _, shared := range inventory {
		item := listing.Item{Name: shared.Ref.Emulator, Values: shared.Values}
		for _, preset := range shared.Presets {
			item.Presets = append(item.Presets, listing.Preset{ID: preset.ID, Name: preset.Name})
		}
		items[shared.Ref.ConsoleID] = append(items[shared.Ref.ConsoleID], item)
	}

	return items
}

// rebuildSelf refait le listing de ce serveur : ces sections, ou tout — et
// tout quand il n'existe pas encore, puisqu'une section n'a rien où se poser.
func (server *Server) rebuildSelf(sections ...string) error {
	selfMu.Lock()
	defer selfMu.Unlock()
	if len(sections) == 0 || slices.Contains(sections, listing.Roms) {
		// Ce que les dates ne disent pas : un fichier réécrit sur place, par cette machine ou par une autre.
		if err := retro_files.RescanCatalog(server.retroRomsRoot(), nil); err != nil {
			slog.Warn("library not read again", "error", err)
		}
		// Toute console qui a, ou avait, des jeux : les pages ouvertes les relisent.
		server.gamesChanged.Mark(server.listedConsoles()...)
		defer func() { server.gamesChanged.Mark(server.listedConsoles()...) }()
	}

	return server.rebuildSelfLocked(sections...)
}

// listedConsoles — les consoles qui ont des jeux dans le listing de ce serveur.
func (server *Server) listedConsoles() []string {
	header, err := listing.LoadHeader(listingCacheDir, listing.SelfKey)
	if err != nil {
		return nil
	}

	return slices.Collect(maps.Keys(header.Sections[listing.Roms].Consoles))
}

func (server *Server) rebuildSelfLocked(sections ...string) error {
	defer server.rememberSelfListing()
	now := time.Now()
	if len(sections) == 0 || !listing.Scanned(listingCacheDir, listing.SelfKey) {
		built := listing.New(listing.SelfSource, server.federationHostname())
		built.Header.Server = server.selfServer()
		machine := listing.ReadMachine()
		built.Header.Machine = &machine
		for _, section := range listing.Sections {
			built.SetSection(section, server.selfSection(section), now)
		}
		built.Header.Statuses = server.statusStore().Statuses()

		return listing.Save(listingCacheDir, listing.SelfKey, built)
	}
	for _, section := range sections {
		if err := listing.SaveSection(listingCacheDir, listing.SelfKey, section, server.selfSection(section), now); err != nil {
			return err
		}
	}

	return nil
}

// refreshSelf — après ce que GameFlex vient d'écrire, ou qu'on vient de poser :
// la section touchée, si elle a changé (listing.Update). L'écriture elle-même
// a réussi ; un listing qui ne suit pas se dit au journal, et le bouton le
// rattrapera.
func (server *Server) refreshSelf(sections ...string) {
	selfMu.Lock()
	defer selfMu.Unlock()
	if !listing.Scanned(listingCacheDir, listing.SelfKey) {
		if err := server.rebuildSelfLocked(); err != nil {
			slog.Warn("self listing not built", "error", err)
		}
		server.gamesChanged.Mark(server.listedConsoles()...)

		return
	}
	defer server.rememberSelfListing()
	for _, section := range sections {
		changed, err := listing.Update(listingCacheDir, listing.SelfKey, section, server.selfSection(section), time.Now())
		if err != nil {
			slog.Warn("self listing not refreshed", "section", section, "error", err)
		}
		if section == listing.Roms {
			server.gamesChanged.Mark(changed...)
		}
	}
}

// ensureSelf — le listing existe avant qu'on le lise : la toute première
// lecture le construit, et deux premières lectures croisées ne le
// construisent qu'une fois.
func (server *Server) ensureSelf() {
	if listing.Scanned(listingCacheDir, listing.SelfKey) {
		return
	}
	selfMu.Lock()
	defer selfMu.Unlock()
	if !listing.Scanned(listingCacheDir, listing.SelfKey) {
		if err := server.rebuildSelfLocked(); err != nil {
			slog.Warn("self listing not built", "error", err)
		}
	}
}

// selfItems — une section d'une console, lue dans le listing de ce serveur.
func (server *Server) selfItems(section, consoleID string) []listing.Item {
	server.ensureSelf()
	items, err := listing.LoadSection(listingCacheDir, listing.SelfKey, consoleID, section)
	if err != nil {
		slog.Warn("self listing unreadable", "section", section, "console", consoleID, "error", err)

		return []listing.Item{}
	}

	return items
}

// selfSectionAll — une section entière, toutes consoles.
func (server *Server) selfSectionAll(section string) map[string][]listing.Item {
	server.ensureSelf()
	items, err := listing.LoadSectionAll(listingCacheDir, listing.SelfKey, section)
	if err != nil {
		slog.Warn("self listing unreadable", "section", section, "error", err)

		return map[string][]listing.Item{}
	}

	return items
}

// startSelfListing — au démarrage : le listing s'il manque, sinon son en-tête
// (la version a pu changer, la machine aussi — et sa date avance alors, pour
// qu'un ami le voie) et ce qu'on a posé dans la bibliothèque pendant l'arrêt
// (dropped_files.go). En fond : un premier parcours d'une grande bibliothèque
// ne retient pas le démarrage. Puis la date que rend la question d'un ami,
// tenue en mémoire dès lors (listing_freshness.go).
func (server *Server) startSelfListing() {
	retro_files.OnChange(server.gamesMoved)
	retro_files.PortsHere(server.portsHere)
	kept := filepath.Join(server.storageRoot, "cache", "games")
	retro_files.KeepIn(kept)
	retro_files.Sizes.Open(filepath.Join(kept, "sizes.json"), server.sizesArrived)
	go func() {
		defer server.startListingFreshness()
		server.startLibraryWatch()
		if !listing.Scanned(listingCacheDir, listing.SelfKey) {
			started := time.Now()
			server.ensureSelf()
			slog.Info("self listing built", "duration", time.Since(started))

			return
		}
		machine := listing.ReadMachine()
		if err := listing.SaveServer(listingCacheDir, listing.SelfKey, server.federationHostname(),
			server.selfServer(), &machine, time.Now()); err != nil {
			slog.Warn("self listing header not refreshed", "error", err)
		}
		server.refreshSelf(droppedSections...)
	}()
}

// handleSelfListing — GET /api/v1/retrogaming/listing : l'en-tête du listing
// de ce serveur — sa date, celle de chaque section —, pour les textes d'aide
// sous « Rescan all » et sous chaque sélecteur de source.
func (server *Server) handleSelfListing(w http.ResponseWriter, r *http.Request) {
	server.ensureSelf()
	header, err := listing.LoadHeader(listingCacheDir, listing.SelfKey)
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

		return
	}

	writeJSON(w, http.StatusOK, header)
}

// handlePublicListing — GET /api/v1/retrogaming/listing/public, SANS COMPTE (chantier 107, À propos › Ce serveur) :
// l'en-tête du listing réduit à ce qu'un visiteur peut lire (listing.Header.Public) — son nom, sa version, ses consoles
// et leurs jeux, sa machine ; ni adresse, ni chemin, ni date.
func (server *Server) handlePublicListing(w http.ResponseWriter, r *http.Request) {
	server.ensureSelf()
	header, err := listing.LoadHeader(listingCacheDir, listing.SelfKey)
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

		return
	}

	writeJSON(w, http.StatusOK, header.Public())
}

// handleSelfRescan — POST /api/v1/retrogaming/listing/rescan[?section=…] :
// « Rescan all » sans section, l'icône d'un sélecteur avec la sienne.
// Administrateurs seulement : c'est la bibliothèque de tout le monde.
func (server *Server) handleSelfRescan(w http.ResponseWriter, r *http.Request) {
	var sections []string
	if section := r.URL.Query().Get("section"); section != "" {
		if !listing.IsSection(section) {
			writeErrorCode(w, http.StatusBadRequest, "bad_request", "unknown section: "+section)

			return
		}
		sections = append(sections, section)
	}
	started := time.Now()
	if err := server.rebuildSelf(sections...); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "rescan_failed", "the listing could not be rebuilt: "+err.Error())

		return
	}
	header, _ := listing.LoadHeader(listingCacheDir, listing.SelfKey)
	slog.Info("self listing rescanned", "sections", sections, "duration", time.Since(started))

	writeJSON(w, http.StatusOK, header)
}

// refreshing — cette route écrit dans la bibliothèque : après une réponse
// réussie, la section qu'elle touche se refait dans le listing, AVANT que la
// réponse ne parte — la page qui relit aussitôt lit déjà le nouveau.
func (server *Server) refreshing(section func(*http.Request) string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next(recorder, r)
		if recorder.status < http.StatusMultipleChoices {
			if name := section(r); listing.IsSection(name) {
				// L'ÉTAPE « Ajout à la bibliothèque » d'un téléchargement suivi : sa ligne reste jusqu'à ce que le jeu soit
				// dans la liste (le porteur, 2026-11-17 : « La ligne du téléchargement doit rester jusqu'à que celui ci soit
				// dans la bibliothèque »).
				facade.ReportPhase(r.Context(), "library", -1, 0)
				server.refreshSelf(name)
			}
		}
	}
}

// sectionNamed — une route qui touche toujours la même section.
func sectionNamed(name string) func(*http.Request) string {
	return func(*http.Request) string { return name }
}

// statusRecorder retient le statut que le gestionnaire a écrit.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (recorder *statusRecorder) WriteHeader(status int) {
	recorder.status = status
	recorder.ResponseWriter.WriteHeader(status)
}

// Flush — un gestionnaire qui pousse en continu le peut encore.
func (recorder *statusRecorder) Flush() {
	if flusher, ok := recorder.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}
