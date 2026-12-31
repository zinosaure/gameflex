package retro_files

// The ROM catalog — an in-memory cache on top of scanner.go's raw disk
// scanning, giving every game a STABLE reference instead of the raw
// filename ScanConsole/ResolveRom used to hand out directly. A raw filename
// as the identifier used in URLs (ServeRom) and history was
// fragile (percent-encoding gymnastics for special characters — see
// urlParam's doc) and coupled those to the exact on-disk name forever.
//
// deriveRomID is DETERMINISTIC (UUID v5, hashed from consoleID + the entry's
// NAME ON DISK) rather than random: the same file always derives the same
// id across rescans, so a rescan (e.g. after adding new ROMs) doesn't
// invalidate existing history/session references — only an
// actual rename or delete does, exactly like the old raw-filename
// references would have.
//
// LE NOM SUR LE DISQUE, ET NON LE TITRE AFFICHÉ (2026-09-18). Le titre d'un
// fichier libre est son nom SANS extension : `Mario.nes` et `Mario.zip`
// tombaient donc sur le même identifiant et partageaient sauvegardes, favoris
// et historique. Un jeu-DOSSIER, lui, ne change pas — son titre EST le nom de
// son dossier, donc déjà son chemin.
//
// UN CATALOGUE PAR RACINE (chantier 23). La bibliothèque principale n'est plus seule : chaque disque interne
// (`/mnt/<nom>`) a ses jeux, rangés de la même façon. Chaque racine garde sa lecture et ses dates : un jeu déposé sur un
// disque ne fait pas relire les autres.
//
// IL SE RELIT QUAND LE DISQUE A BOUGÉ (stamps), sans jamais retenir une page sur un disque occupé (`#1064`,
// storage/lastknown) : elle a le jeu déposé si sa relecture prend moins d'une seconde, sinon ce qu'on savait, et la suite se
// dit aux pages ouvertes (OnChange). Seul ce qui a bougé se rouvre. Ce que pèse un jeu-dossier vient à part
// (storage/foldersize) : additionner ses fichiers est de loin le plus long. Et après un redémarrage, les pages ont ce que le
// dernier catalogue disait (KeepIn), pendant que tout se relit.
import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"gameflex/consoles"
	"gameflex/storage"
	"gameflex/storage/foldersize"
	"gameflex/storage/folderwatch"
	"gameflex/storage/lastknown"
)

// deriveRomID — `storage.RomID`, la dérivation partagée avec le téléphone
// (chantier 14) : une règle, un endroit. `entryName` est le nom SUR LE
// DISQUE — extension comprise pour un fichier libre —, pas le titre affiché.
func deriveRomID(consoleID, entryName string) string {
	return storage.RomID(consoleID, entryName)
}

// catalogEntry is the cached, per-game record — RomEntry (scanner.go) is the
// JSON shape ListRoms/ServeRom expose, derived from this one request at a
// time rather than stored directly, so the wire format can keep Reference
// as the field name (now holding ID, not Title) without this package's
// internals also being named that confusingly.
type catalogEntry struct {
	ID        string
	ConsoleID string
	Title     string // human display name — what Reference used to BE
	// Path — le nom de l'entrée SUR LE DISQUE : le nom du dossier pour un
	// jeu-dossier, le nom du fichier AVEC son extension pour un fichier
	// libre. C'est lui qui dérive l'identifiant, et non `Title` : deux
	// fichiers de même nom et d'extensions différentes sont deux jeux.
	Path  string
	Files []string
	// SizeBytes — d'un fichier libre ; un jeu-dossier a la sienne de Sizes.
	SizeBytes int64
	// IsDir — whether this entry is a FOLDER (Files lives inside
	// {consoleDir}/{Title}/) or a loose file directly inside {consoleDir}
	// (Files[0] IS the file, joined straight onto consoleDir). Set by
	// readConsole, read by ResolveCatalogRom — len(Files) alone
	// can't distinguish these two cases: a folder containing exactly ONE
	// file (a common ROM layout — one .iso per named folder) produces the
	// exact same len(Files)==1 a genuinely loose file does, which used to
	// make ResolveCatalogRom join Files[0] onto consoleDir directly for
	// BOTH cases — wrong (and a real "file not found" bug) for the folder
	// one, since that file actually lives one directory deeper.
	IsDir bool
	// Engine — le moteur du jeu (storage.GameEngine, chantier 36).
	Engine string
	// Ports — les ports qui acceptent ce jeu (storage.PortOf) : « PC (Ports) » le montre alors aussi. Vide pour un jeu qu'aucun
	// port ne joue.
	Ports []string
}

// catalogue — une lecture d'une racine. Elle ne se modifie jamais une fois rendue : tout le monde la lit sans verrou.
type catalogue struct {
	byID      map[string]catalogEntry
	byConsole map[string][]string // consoleID -> ids, in Title-sorted order
	// at — quand son contenu a changé pour la dernière fois, ou qu'on l'a fait relire.
	at time.Time
	// stamps — la date de modification de CHAQUE dossier qui décide du contenu du catalogue : la racine des roms (une
	// console apparaît), chaque dossier de console (un jeu apparaît), et chaque jeu qui est lui-même un dossier (un fichier
	// s'y ajoute). Comparer ces dates coûte un `stat` par entrée, sans commune mesure avec une lecture.
	//
	// CE QUE ÇA NE VOIT PAS : un fichier réécrit SUR PLACE, même nom et même dossier. La date du dossier ne bouge pas. Le
	// système le dit (dropped_files.go), « Relire » aussi (RescanCatalog).
	stamps map[string]time.Time
	// changed — les consoles dont les jeux ne sont plus ceux de la lecture d'avant.
	changed []string
}

// keptCatalogue — ce qu'un catalogue garde d'un démarrage à l'autre. Pas ses dates : la première lecture ne s'y fie pas, une autre
// version de GameFlex peut lire un jeu autrement.
type keptCatalogue struct {
	At    time.Time                 `json:"at"`
	Games map[string][]catalogEntry `json:"games"`
}

func (games *catalogue) MarshalJSON() ([]byte, error) {
	kept := keptCatalogue{At: games.at, Games: make(map[string][]catalogEntry, len(games.byConsole))}
	for consoleID, ids := range games.byConsole {
		kept.Games[consoleID] = make([]catalogEntry, 0, len(ids))
		for _, id := range ids {
			kept.Games[consoleID] = append(kept.Games[consoleID], games.byID[id])
		}
	}

	return json.Marshal(kept)
}

func (games *catalogue) UnmarshalJSON(raw []byte) error {
	kept := keptCatalogue{}
	if err := json.Unmarshal(raw, &kept); err != nil {
		return err
	}
	*games = catalogue{byID: map[string]catalogEntry{}, byConsole: make(map[string][]string, len(kept.Games)), at: kept.At}
	for consoleID, entries := range kept.Games {
		games.byConsole[consoleID] = make([]string, 0, len(entries))
		for _, entry := range entries {
			games.byID[entry.ID] = entry
			games.byConsole[consoleID] = append(games.byConsole[consoleID], entry.ID)
		}
	}

	return nil
}

// catalogState — le catalogue d'une racine.
type catalogState struct {
	root  string
	games *lastknown.Value[*catalogue]
	// weighedAt — quand la taille d'un de ses jeux est arrivée après coup : un ami qui a recopié la liste avant ne l'a pas.
	weighedAt atomic.Int64
}

var (
	catalogsMu sync.Mutex
	catalogs   = map[string]*catalogState{}
	// catalogsKept — où ils se gardent d'un démarrage à l'autre (KeepIn) ; vide : nulle part.
	catalogsKept string
	// onChange — à qui dire que des jeux ont changé sans que GameFlex l'ait écrit (OnChange).
	onChange atomic.Pointer[func(consoleIDs []string)]
	// portsHere — un port tourne-t-il ici ? (PortsHere) ; oui tant que personne n'en dit rien.
	portsHere atomic.Pointer[func() bool]
)

// KeepIn — le dernier état de chaque catalogue se garde dans `dir`, un fichier par racine. À appeler avant de lire le premier.
func KeepIn(dir string) {
	catalogsMu.Lock()
	defer catalogsMu.Unlock()
	catalogsKept = dir
}

// Sizes — ce que pèsent les jeux-dossiers et les jeux installés de cette machine. Le kernel lui donne son fichier.
var Sizes = &foldersize.Book{}

// OnChange — `told` (nil : personne) est appelé hors de toute requête avec les consoles dont les jeux ont changé, quand une page
// l'a découvert.
func OnChange(told func(consoleIDs []string)) {
	if told == nil {
		onChange.Store(nil)

		return
	}
	onChange.Store(&told)
}

// PortsHere — « PC (Ports) » N'A DE JEUX QUE LÀ OÙ UN PORT TOURNE (`#1102`) : l'image des ports ne se publie pas, et un serveur sans
// elle en montrait dont aucun ne partait. `asked` (nil : oui) répond à chaque lecture de la bibliothèque.
func PortsHere(asked func() bool) {
	if asked == nil {
		portsHere.Store(nil)

		return
	}
	portsHere.Store(&asked)
}

// catalogFor — l'état de la racine `root`, créé à la première demande.
func catalogFor(root string) *catalogState {
	catalogsMu.Lock()
	defer catalogsMu.Unlock()

	state, ok := catalogs[root]
	if !ok {
		state = &catalogState{root: root}
		state.games = lastknown.New(state.follow, func(found *catalogue) {
			if told := onChange.Load(); told != nil {
				(*told)(found.changed)
			}
		})
		if catalogsKept != "" {
			state.games.Keep(filepath.Join(catalogsKept, strings.ReplaceAll(strings.Trim(root, "/"), "/", "-")+".json"))
		}
		catalogs[root] = state
	}

	return state
}

// gamesOf — le catalogue de `root`, pour une page.
func gamesOf(root string) *catalogue {
	return catalogFor(root).games.Get()
}

// RefreshCatalog — pour qui vient d'écrire dans cette racine, avant de la lister : ce qui a bougé est relu, jusqu'au bout.
func RefreshCatalog(root string) {
	catalogFor(root).games.Update(nil)
}

// RescanCatalog — relit sans se fier aux dates, qu'un fichier réécrit sur place ne change pas : ces entrées de la racine, par
// console (un nom vide : toute la console), ou toutes (nil).
func RescanCatalog(root string, entries map[string][]string) error {
	reopened := func(consoleID, name string) bool {
		return entries == nil || slices.Contains(entries[consoleID], "") || slices.Contains(entries[consoleID], name)
	}
	var failed error
	catalogFor(root).games.Update(func(last *catalogue, _ bool) (*catalogue, bool) {
		found, err := readCatalog(root, last, reopened)
		if err != nil {
			failed = err

			return unread(root, last), false
		}
		for _, game := range found.byID {
			if game.IsDir && reopened(game.ConsoleID, game.Path) {
				Sizes.Again(filepath.Join(root, game.ConsoleID, game.Path))
			}
		}

		return found, len(found.changed) > 0
	})

	return failed
}

// follow — la lecture ordinaire : rien n'a bougé, et le catalogue reste tel quel ; sinon ce qui a bougé se relit.
func (state *catalogState) follow(last *catalogue, current bool) (*catalogue, bool) {
	if current && !stampsChanged(last.stamps) {
		return last, false
	}
	found, err := readCatalog(state.root, last, nil)
	if err != nil {
		return unread(state.root, last), false
	}
	if last != nil && len(found.changed) == 0 {
		// Relu n'est pas changé : la date qu'un ami compare n'avance pas.
		found.at = last.at
	}

	return found, len(found.changed) > 0
}

// unread — la racine est illisible pour l'instant : ce qu'on savait reste, et la prochaine page réessaie.
func unread(root string, last *catalogue) *catalogue {
	kept := catalogue{}
	if last != nil {
		kept = *last
	}
	kept.stamps, kept.changed = map[string]time.Time{root: {}}, nil

	return &kept
}

// readCatalog — lit `root`. Un jeu-dossier dont la date est celle de la lecture d'avant (`last`, nil : aucune) garde ce qu'on en
// a lu, sauf ceux que `reopened` désigne (nil : aucun).
func readCatalog(root string, last *catalogue, reopened func(consoleID, name string) bool) (*catalogue, error) {
	if last == nil {
		last = &catalogue{}
	}
	found := &catalogue{
		byID: make(map[string]catalogEntry, len(last.byID)), byConsole: make(map[string][]string, len(last.byConsole)),
		stamps: make(map[string]time.Time, len(last.stamps)),
	}
	// Chaque date se relève AVANT de lire : ce qui bouge pendant la lecture se verra à la suivante.
	stampDir(found.stamps, root)
	folders, err := os.ReadDir(root)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	for _, folder := range folders {
		if folder.IsDir() && !IsHidden(folder.Name()) && !consoles.ShowsOthers(folder.Name()) {
			found.readConsole(root, folder.Name(), last, reopened)
		}
	}
	found.addPorts()
	found.at = time.Now()
	found.changed = changedConsoles(last, found)

	return found, nil
}

// addPorts — LES JEUX DE « PC (Ports) » (`#1102`) : ceux des autres consoles qu'un port accepte (catalogEntry.Ports), LES MÊMES, sous leur
// référence. Un `roms/ports` n'est pas son dossier : elle n'en a pas.
func (found *catalogue) addPorts() {
	if asked := portsHere.Load(); asked != nil && !(*asked)() {
		return
	}
	for _, source := range consoles.PortSources() {
		for _, id := range found.byConsole[source] {
			if len(found.byID[id].Ports) > 0 {
				found.byConsole[consoles.PortsID] = append(found.byConsole[consoles.PortsID], id)
			}
		}
	}
}

// game — le jeu `id` que montre cette console : le sien, ou, pour « PC (Ports) », celui d'une autre.
func (found *catalogue) game(consoleID, id string) (catalogEntry, bool) {
	entry, ok := found.byID[id]

	return entry, ok && (entry.ConsoleID == consoleID || slices.Contains(found.byConsole[consoleID], id))
}

// changedConsoles — celles dont les jeux ne sont plus les mêmes d'une lecture à l'autre, dans l'ordre.
func changedConsoles(before, after *catalogue) []string {
	changed := []string{}
	for consoleID, ids := range after.byConsole {
		same := slices.EqualFunc(before.byConsole[consoleID], ids, func(one, other string) bool {
			return one == other && reflect.DeepEqual(before.byID[one], after.byID[other])
		})
		if !same {
			changed = append(changed, consoleID)
		}
	}
	for consoleID, ids := range before.byConsole {
		if _, here := after.byConsole[consoleID]; !here && len(ids) > 0 {
			changed = append(changed, consoleID)
		}
	}
	sort.Strings(changed)

	return changed
}

// stampDir relève la date d'un dossier. Un dossier illisible ou absent est
// noté par la date zéro — sa disparition est elle aussi un changement, et
// doit déclencher une relecture plutôt que d'être silencieusement ignorée.
func stampDir(stamps map[string]time.Time, dir string) {
	info, err := os.Stat(dir)
	if err != nil {
		stamps[dir] = time.Time{}
		return
	}
	stamps[dir] = info.ModTime()
}

// stampsChanged — un des dossiers relevés a changé de date, disparu, ou est
// réapparu.
func stampsChanged(stamps map[string]time.Time) bool {
	for dir, seen := range stamps {
		info, err := os.Stat(dir)
		if err != nil {
			if !seen.IsZero() {
				return true
			}
			continue
		}
		if !info.ModTime().Equal(seen) {
			return true
		}
	}
	return false
}

// ListCatalog returns the games of one console, optionally filtered by a
// case-insensitive title substring.
func ListCatalog(root, consoleID, query string) ([]RomEntry, error) {
	games := gamesOf(root)

	query = strings.ToLower(strings.TrimSpace(query))
	out := []RomEntry{}
	// Les jeux-dossiers, par la console à qui ils sont : ce qu'ils pèsent se garde sous elle.
	folders := map[string][]foldersize.Folder{}
	dirOf := map[string]string{}
	for _, id := range games.byConsole[consoleID] {
		e := games.byID[id]
		if query != "" && !strings.Contains(strings.ToLower(e.Title), query) {
			continue
		}
		rom := RomEntry{Reference: e.ID, Title: e.Title, Files: e.Files, SizeBytes: e.SizeBytes, Folder: e.IsDir, Engine: e.Engine}
		if e.ConsoleID != consoleID {
			rom.Console, rom.Ports = e.ConsoleID, e.Ports
		}
		out = append(out, rom)
		if e.IsDir {
			dir := filepath.Join(root, e.ConsoleID, e.Path)
			folders[e.ConsoleID] = append(folders[e.ConsoleID], foldersize.Folder{Path: dir, Stamp: games.stamps[dir]})
			dirOf[e.ID] = dir
		}
	}
	sizes := map[string]int64{}
	for source, theirs := range folders {
		maps.Copy(sizes, Sizes.Of(source, theirs, foldersize.Tree))
	}
	for index := range out {
		if out[index].Folder {
			out[index].SizeBytes = sizes[dirOf[out[index].Reference]]
		}
	}

	return out, nil
}

// CatalogScannedAt — quand ce que dit le catalogue de cette racine a changé pour la dernière fois : un ami y voit que la
// liste a bougé (chantier 23).
func CatalogScannedAt(root string) time.Time {
	gamesOf(root)

	return CatalogLastScan(root)
}

// CatalogLastScan — la même date, DE MÉMOIRE : sans regarder si un dossier a
// changé, et sans attendre une lecture en cours. La date zéro tant que ce
// catalogue n'a jamais été lu. C'est ce que lit la question de
// fraîcheur d'un ami (journal 629) : elle ne réveille pas un disque endormi.
func CatalogLastScan(root string) time.Time {
	state := catalogFor(root)
	last, known := state.games.Known()
	if !known {
		return time.Time{}
	}
	if weighed := time.Unix(0, state.weighedAt.Load()); weighed.After(last.at) {
		return weighed
	}

	return last.at
}

// CatalogsWeighed — des tailles de cette console sont arrivées après coup : les racines qui ont de ses jeux ont changé.
func CatalogsWeighed(consoleID string) {
	catalogsMu.Lock()
	defer catalogsMu.Unlock()
	for _, state := range catalogs {
		if last, known := state.games.Known(); known && len(last.byConsole[consoleID]) > 0 {
			state.weighedAt.Store(time.Now().UnixNano())
		}
	}
}

// CountCatalog — le nombre de jeux par console, lu dans le MÊME catalogue que
// la liste (#107).
//
// Le compteur des consoles relisait le disque à chaque affichage et comptait
// tout fichier non caché ; la liste, elle, passe
// par ce catalogue, qui écarte ce qu'une console n'accepte pas (`Accepts`).
// Deux chemins, deux nombres : mesuré le 2026-09-28 sur la pile de dev, gbc
// annonçait 521 jeux et en listait 494. Lire le même catalogue supprime à la
// fois le parcours du disque et l'écart. Trié par identifiant.
func CountCatalog(root string) []ConsoleSummary {
	games := gamesOf(root)
	summaries := make([]ConsoleSummary, 0, len(games.byConsole))
	for consoleID, ids := range games.byConsole {
		summaries = append(summaries, ConsoleSummary{ID: consoleID, Count: len(ids)})
	}

	sort.Slice(summaries, func(left, right int) bool {
		return summaries[left].ID < summaries[right].ID
	})

	return summaries
}

// CatalogTitle — le titre d'un jeu du catalogue de cette racine, tel que la
// liste le montre. Le titre d'une partie rétro vient d'ici et plus de la
// requête de lancement : il s'affiche aux autres dans « Live now », et un
// compte y écrivait ce qu'il voulait (revue de sécurité du kernel, #601).
func CatalogTitle(root, consoleID, id string) (string, bool) {
	e, ok := gamesOf(root).game(consoleID, id)
	if !ok {
		return "", false
	}

	return e.Title, true
}

// CatalogConsole — la console à qui est le jeu `id` que montre `consoleID` : elle-même, ou, pour « PC (Ports) », celle d'où il vient.
// Faux quand elle ne le montre pas. De mémoire : chaque image d'une liste le demande, et une référence ne change pas de console.
func CatalogConsole(root, consoleID, id string) (string, bool) {
	games, known := catalogFor(root).games.Known()
	if !known {
		games = gamesOf(root)
	}
	e, ok := games.game(consoleID, id)
	if !ok {
		return "", false
	}

	return e.ConsoleID, true
}

// CatalogPorts — les ports qui acceptent les jeux de « PC (Ports) » (catalogEntry.Ports), par leur référence. Le listing de la
// bibliothèque ne les connaît pas : la liste les reprend ici. Rien pour une autre console.
func CatalogPorts(root, consoleID string) map[string][]string {
	ports := map[string][]string{}
	if !consoles.ShowsOthers(consoleID) {
		return ports
	}
	games := gamesOf(root)
	for _, id := range games.byConsole[consoleID] {
		ports[id] = games.byID[id].Ports
	}

	return ports
}

// ResolveCatalogRom translates a catalog id back to its on-disk path: a
// folder for a multi-file game (Files lives inside), a file otherwise.
func ResolveCatalogRom(root, consoleID, id string) (path string, isDir bool, err error) {
	e, ok := gamesOf(root).game(consoleID, id)
	if !ok {
		return "", false, os.ErrNotExist
	}

	return entryPath(root, e)
}

// CatalogPaths — le chemin de chaque jeu d'une console (référence → chemin,
// celui de ResolveCatalogRom), lu dans le catalogue de cette racine TEL QU'IL
// EST EN MÉMOIRE : rien n'est parcouru, et les dates de ses dossiers ne se
// relisent qu'une fois pour tous — ResolveCatalogRom les relit à chaque jeu
// (les ~200 dossiers de Gamebox pour chacune de ses 10 785 ROM NES : 5 s,
// chantier 53). `current` : il est construit, et rien n'a bougé depuis ; faux,
// il faut le refaire (ListCatalog) avant de s'y fier. Les dates jugées sont
// celles de CES jeux, prises avec eux : une reconstruction qui croise ne fait
// pas passer une liste d'avant pour à jour.
func CatalogPaths(root, consoleID string) (paths map[string]string, current bool) {
	paths = map[string]string{}
	last, known := catalogFor(root).games.Known()
	if !known || last.stamps == nil {
		return paths, false // jamais lu, ou seulement gardé d'avant le démarrage
	}
	for _, id := range last.byConsole[consoleID] {
		if path, _, err := entryPath(root, last.byID[id]); err == nil {
			paths[id] = path
		}
	}

	return paths, !stampsChanged(last.stamps)
}

// entryPath — où un jeu du catalogue de `root` vit sur le disque : son
// dossier, ou son fichier.
func entryPath(root string, e catalogEntry) (path string, isDir bool, err error) {
	// Le dossier qui porte le jeu : celui de sa console.
	folder := e.ConsoleID
	consoleDir, err := safeJoin(root, folder)
	if err != nil {
		return "", false, err
	}

	if e.IsDir {
		// Folder-based game (one file or several) — Title IS the folder
		// name (see scanConsoleEntries), Files live inside it.
		folderPath, err := safeJoin(root, folder, e.Title)
		if err != nil {
			return "", false, err
		}
		return folderPath, true, nil
	}
	if len(e.Files) == 1 {
		return filepath.Join(consoleDir, e.Files[0]), false, nil
	}
	return "", false, os.ErrNotExist
}

// readConsole — les jeux d'une console : chaque dossier en est un, chaque fichier libre qu'elle accepte aussi. Une console
// illisible n'emporte pas les autres.
//
// LE RUNTIME RÉTRO LIT PAR LA MÊME RÈGLE (`runtimes/retrogaming/.../catalog.go`) : c'est lui qui retrouve un jeu au
// lancement, et deux lectures qui ne listent pas la même chose, c'est un jeu listé qui ne se lance pas.
func (found *catalogue) readConsole(root, consoleID string, last *catalogue, reopened func(consoleID, name string) bool) {
	consoleDir := filepath.Join(root, consoleID)
	stampDir(found.stamps, consoleDir)
	entries, err := os.ReadDir(consoleDir)
	if err != nil {
		return
	}
	games := make([]catalogEntry, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		path := filepath.Join(consoleDir, name)
		// Un jeu qu'on est en train de copier n'est pas encore là (`#1038`).
		if IsHidden(name) || folderwatch.Arriving(path) {
			continue
		}
		id := deriveRomID(consoleID, name)
		if entry.IsDir() {
			stampDir(found.stamps, path)
			game, known := last.byID[id]
			if !known || !found.stamps[path].Equal(last.stamps[path]) || reopened != nil && reopened(consoleID, name) {
				if game, err = readGameFolder(consoleID, path); err != nil {
					continue
				}
				game.ID, game.ConsoleID = id, consoleID
			}
			games = append(games, game)
			continue
		}
		// UN FICHIER QUE LA CONSOLE N'ACCEPTE PAS N'EST PAS UN JEU.
		//
		// Ce filtre manquait, et le défaut était vivant (mesuré le 2026-09-18
		// sur la bibliothèque réelle) : 39 fichiers étaient listés comme des
		// jeux — 9 `.mp3`, 9 `.ogg`, 6 `.xml`, des `.sav`, `.sa1`, `.sqlite`,
		// `.torrent`, `.txt`. Pire, comme le titre est le nom SANS extension,
		// ils partageaient l'identifiant de la ROM voisine : sur `gbc`, 14
		// titres s'effondraient sur une seule référence, et celui qui gagnait
		// n'était pas la ROM. « Pokemon - Yellow Version » résolvait vers une
		// sauvegarde de 8 Ko, « Blade (U) [C][!] » vers un `.ogg` de 7 Ko —
		// donc injouables, sans qu'aucune erreur ne le dise.
		//
		// `consoles.Accepts` laisse passer les archives, et accepte tout
		// d'une console qui ne déclare aucune extension — les consoles
		// streamex ne perdent donc rien.
		//
		// SEULS LES FICHIERS LIBRES SONT FILTRÉS. Un jeu-dossier n'a pas
		// d'extension (la branche ci-dessus), et un `.sav` RANGÉ DANS le
		// dossier d'un jeu en fait légitimement partie : readGameFolder
		// continue de tout lister.
		if !consoles.Accepts(consoleID, name) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		games = append(games, catalogEntry{ID: id, ConsoleID: consoleID, Title: strings.TrimSuffix(name, filepath.Ext(name)), Path: name, Files: []string{name}, SizeBytes: info.Size()})
	}
	sort.Slice(games, func(i, j int) bool { return games[i].Title < games[j].Title })
	ids := make([]string, 0, len(games))
	for _, game := range games {
		found.byID[game.ID] = game
		ids = append(ids, game.ID)
	}
	found.byConsole[consoleID] = ids
}
