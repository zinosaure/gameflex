// Package catalog — LE JEU QU'UN LANCEMENT DEMANDE, SUR LE DISQUE, pour une console récente (streamex).
//
// La liste (retro_files) dit qu'un jeu est une ENTRÉE du dossier de sa console : un fichier, ou un dossier. Ce paquet rend ce
// qui se LANCE dans cette entrée : le fichier lui-même, l'exécutable ou l'image qu'un dossier range, ou le dossier entier d'un
// jeu extrait. Elle seule se parcourt (`#1064`) : tous les jeux de la console se relisaient à chaque lancement, soit trois mille
// dossiers pour la PS5 d'ici, une demi-minute sur un disque dur qui ne les a pas en mémoire.
package catalog

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"gameflex/consoles"
	"gameflex/storage"
)

// Game — ce qui se lance : son nom, le dossier qui le range, et son chemin depuis le dossier de la console.
type Game struct {
	Title   string
	Folder  string
	RelPath string
}

// Catalog — les jeux d'une console sous un dossier.
type Catalog struct {
	console  string
	gamesDir string
	// store — le dossier d'une boutique (Steam, steam.go), relu à chaque usage : il suit son emplacement (chantier 99). Nil :
	// gamesDir.
	store func() string
}

// New — les jeux de `console` rangés dans `gamesDir`.
func New(console, gamesDir string) *Catalog {
	return &Catalog{console: console, gamesDir: gamesDir}
}

// For — le catalogue d'une console sous `romsDir`, le `roms/` d'un dossier ou d'un disque interne : son propre dossier.
// UNE règle, pour la bibliothèque comme pour les disques.
func For(console, romsDir string) *Catalog {
	return New(console, filepath.Join(romsDir, console))
}

// dir — le dossier des jeux de ce catalogue, maintenant.
func (catalog *Catalog) dir() string {
	if catalog.store != nil {
		return catalog.store()
	}

	return catalog.gamesDir
}

// Path — où le kernel voit ce jeu : son dossier, ou son fichier.
func (catalog *Catalog) Path(game Game) string {
	return filepath.Join(catalog.dir(), game.RelPath)
}

// Resolve — le jeu que `identifier` désigne : le titre que la liste montre (le nom d'un dossier, ou celui d'un fichier sans son
// extension), sans casse, ou sa référence, que la liste dérive du nom SUR LE DISQUE (storage.RomID).
//
// CE QU'UN DOSSIER RANGE SOUS UN AUTRE NOM EST LUI AUSSI (`#1068`) : le `code/<x>.rpx` d'un jeu Wii U extrait, un jeu PS4 un dossier trop bas
// (« Jeu/CUSA07010/eboot.bin »). La liste montrait ces jeux, et « Jouer » les refusait. Le premier, par ordre de chemin : le jeu avant sa mise à
// jour (« CUSA07010 », « CUSA07010-UPDATE »). Pas sur PC, où un dossier range aussi des programmes qui ne sont pas le jeu.
func (catalog *Catalog) Resolve(identifier string) (Game, error) {
	needle := strings.TrimSpace(identifier)
	if needle == "" {
		return Game{}, errors.New("game is required")
	}
	if catalog.store != nil {
		return catalog.resolveInStore(needle)
	}
	entries, _ := os.ReadDir(catalog.gamesDir)
	for _, entry := range entries {
		if !catalog.designates(needle, entry) {
			continue
		}
		name, title := entry.Name(), titleOf(entry)
		games := scan(catalog.console, catalog.gamesDir, name)
		for _, game := range games {
			if strings.EqualFold(game.Title, title) || strings.EqualFold(game.Folder, title) || strings.EqualFold(filepath.Base(game.RelPath), name) {
				return game, nil
			}
		}
		if len(games) > 0 && !consoles.HasInstalls(catalog.console) {
			return Game{Title: title, Folder: name, RelPath: games[0].RelPath}, nil
		}
	}

	return Game{}, fmt.Errorf("game not found: %s", identifier)
}

// designates — `needle` désigne-t-il cette entrée de la console ? Jamais une entrée cachée, que la liste ne montre pas.
func (catalog *Catalog) designates(needle string, entry fs.DirEntry) bool {
	return !strings.HasPrefix(entry.Name(), ".") && catalog.names(needle, titleOf(entry), entry.Name())
}

// names — `needle` désigne-t-il l'entrée `name`, que la liste montre sous `title` ?
func (catalog *Catalog) names(needle, title, name string) bool {
	return strings.EqualFold(needle, title) || strings.EqualFold(needle, name) || strings.EqualFold(needle, storage.RomID(catalog.console, name))
}

// titleOf — le titre que la liste donne à une entrée : le nom d'un dossier, ou celui d'un fichier sans son extension.
func titleOf(entry fs.DirEntry) string {
	if entry.IsDir() {
		return entry.Name()
	}

	return strings.TrimSuffix(entry.Name(), filepath.Ext(entry.Name()))
}

// scan — ce qui se lance dans l'entrée `entry` de `gamesDir`, par ordre de chemin : ses fichiers de jeu, à toute profondeur, et
// un jeu extrait, qui est son dossier.
func scan(console, gamesDir, entry string) []Game {
	games := []Game{}
	seenDirs := map[string]bool{}
	_ = filepath.WalkDir(filepath.Join(gamesDir, entry), func(path string, item fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil //nolint:nilerr
		}
		name := item.Name()
		if item.IsDir() {
			// UN DOSSIER CACHÉ N'EST PAS UN JEU, comme pour la liste
			// (storage.ScanConvention) : un `.extraction` en cours, plein d'un
			// jeu PS5 qui s'archive (#431), y passait pour un jeu de plus.
			if strings.HasPrefix(name, ".") {
				return fs.SkipDir
			}

			return nil
		}
		relativePath, err := filepath.Rel(gamesDir, path)
		if err != nil {
			return nil //nolint:nilerr
		}

		// Folder-format dumps: EBOOT.BIN (PS4, PS5, PS3) or a redump-style folder
		// holding its .iso files (Xbox) is listed as ONE game.
		//
		// SAUF SUR PC (chantier 97) : l'ISO y est le jeu lui-même, que run-pc.sh monte ; un dossier ne s'y lance que
		// par son .exe. Le dossier qui la range se résout donc sur elle (son nom est le `Folder` de l'ISO).
		isEboot := strings.EqualFold(name, "EBOOT.BIN")
		if isEboot || (strings.EqualFold(filepath.Ext(name), ".iso") && console != "pc") {
			parent := gameFolder(filepath.Dir(relativePath))
			if parent != "." && !seenDirs[parent] {
				seenDirs[parent] = true
				games = append(games, Game{Title: filepath.Base(parent), Folder: filepath.Base(parent), RelPath: parent})
			}
		}
		if isEboot || !isGameFile(console, name) {
			return nil
		}
		games = append(games, Game{Title: strings.TrimSuffix(name, filepath.Ext(name)), Folder: filepath.Base(filepath.Dir(path)), RelPath: relativePath})

		return nil
	})
	sort.Slice(games, func(i, j int) bool { return games[i].RelPath < games[j].RelPath })

	return games
}

// gameFolder — le dossier qui EST le jeu, depuis celui de son programme : le même, sauf sur PS3, où il est dans `PS3_GAME/USRDIR/` (`USRDIR/` pour
// un jeu dématérialisé).
func gameFolder(dir string) string {
	for _, inside := range []string{"USRDIR", "PS3_GAME"} {
		if outer := filepath.Dir(dir); outer != "." && strings.EqualFold(filepath.Base(dir), inside) {
			dir = outer
		}
	}

	return dir
}

// isGameFile — un fichier que l'émulateur de la console lance : les formats que le registre lui déclare. Une archive (`.zip`), que la liste montre
// (consoles.Accepts), n'en est pas un : rien ne la déplie pour une console récente.
func isGameFile(console, name string) bool {
	return slices.Contains(consoles.ExtensionsFor(console), strings.TrimPrefix(strings.ToLower(filepath.Ext(name)), "."))
}

// Formats — les fichiers que le catalogue lance pour cette console, pour le journal d'un lancement refusé : « .elf, .zar ».
func Formats(console string) string {
	return "." + strings.Join(consoles.ExtensionsFor(console), ", .")
}

// Holds — la console range-t-elle une entrée de ce nom ? Quand Resolve échoue, elle distingue le jeu absent du jeu présent dont aucun fichier ne se
// lance : un paquet PS5, que Kyty ne lit pas (#431), une archive.
func (catalog *Catalog) Holds(identifier string) bool {
	entries, _ := os.ReadDir(catalog.dir())

	return slices.ContainsFunc(entries, func(entry fs.DirEntry) bool { return catalog.designates(strings.TrimSpace(identifier), entry) })
}
