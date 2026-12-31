// Package installs — ce que le premier lancement d'un jeu installe, une fois
// pour tous les comptes (chantier 22).
//
// DEUX SORTES, DEUX DOSSIERS (chantier 99, le porteur, 2026-12-06 : « il suffit
// d'aller dans settings/cache et supprimer le dossier pour que le jeu soit
// supprimé. Ce qui peut porter confusion entre ce qui est du cache et de
// l'installation ») :
//
//   - LE CACHE, `cache/installs/<console>/…` (Dir) : ce que GameFlex refait
//     seul au lancement — un jeu PS4 se redéballe depuis son .pkg, le firmware
//     de la PS3 se réinstalle, un jeu PS3 réinstalle ses données (#448, le
//     porteur, 2026-10-24 : « ça évitera de grossir le stockage sans savoir
//     d'où ça vient »). Le serveur et le téléphone y rangent de la même façon,
//     et Réglages › Stockage › Cache le montre et le vide, entrée par entrée ;
//   - LES INSTALLATIONS, `installs/<console>/…` (InstalledDir) : ce qu'une
//     personne a installé, et qui ne se refait pas seul — un jeu PC passé par
//     son installateur, Steam et ses jeux. Elles se gèrent par Réglages ›
//     Consoles › Installations, jamais par le cache.
package installs

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

// Dir — `<root>/cache/installs/<console>[/<sous-chemin>…]` : le cache, ce que GameFlex refait seul.
func Dir(root, consoleID string, sub ...string) string {
	return filepath.Join(append([]string{root, "cache", "installs", consoleID}, sub...)...)
}

// InstalledDir — `<root>/installs/<console>[/<sous-chemin>…]` : les installations, ce qu'une personne a installé (le
// préfixe Wine d'un jeu PC, le dossier de Steam).
func InstalledDir(root, consoleID string, sub ...string) string {
	return filepath.Join(append([]string{root, "installs", consoleID}, sub...)...)
}

// PCGame — le nom d'un jeu PC pour ses dossiers (son préfixe Wine, le profil Windows de chaque compte, ses shaders) :
// son dossier sous roms/pc (le premier segment de son chemin depuis là), ou son exécutable ou son ISO sans l'extension
// quand il est posé seul. « jeu » pour un chemin vide ou qui remonterait. Le kernel en nomme les dossiers d'une partie,
// et Mes sauvegardes y retrouve le jeu de la bibliothèque (metadata.SaveKey, `#900`).
func PCGame(relPath string) string {
	relPath = strings.Trim(filepath.ToSlash(relPath), "/")
	game, _, folder := strings.Cut(relPath, "/")
	if ext := strings.ToLower(filepath.Ext(game)); !folder && (ext == ".exe" || ext == ".iso") {
		game = strings.TrimSuffix(game, filepath.Ext(game))
	}
	if game == "" || game == "." || game == ".." {
		return "jeu"
	}

	return game
}

// Les natures d'une entrée, ce que l'écran en dit.
const (
	KindUnpacked    = "unpacked"    // un jeu PS4 déballé de son .pkg
	KindFirmware    = "firmware"    // le firmware de la PS3 (dev_flash)
	KindGameData    = "game-data"   // un jeu PS3 installé, ou ses données installées par lui
	KindCompilation = "compilation" // les modules compilés par RPCS3
	KindShaders     = "shaders"     // le cache de shaders de Mesa
	KindOther       = "other"
)

// Entry — une entrée du cache d'une console.
type Entry struct {
	// Name — son chemin sous `cache/installs/<console>/`, tel que la suppression
	// le reçoit (`dev_flash`, `game/NPUB30423`, le nom d'un .pkg sans extension).
	Name string `json:"name"`
	// Label — ce qu'on en lit : le titre d'un jeu PS3 (son PARAM.SFO), sinon le nom.
	Label     string `json:"label"`
	Kind      string `json:"kind"`
	SizeBytes int64  `json:"sizeBytes"`
}

// Console — les entrées d'une console, et ce qu'elles pèsent ensemble.
type Console struct {
	ConsoleID string  `json:"consoleId"`
	SizeBytes int64   `json:"sizeBytes"`
	Entries   []Entry `json:"entries"`
}

// List — tout ce que `cache/installs/` contient, console par console. Un
// dossier absent n'est pas une erreur : rien n'a encore été installé.
func List(root string) ([]Console, error) {
	base := filepath.Join(root, "cache", "installs")
	consoles, err := os.ReadDir(base)
	if errors.Is(err, fs.ErrNotExist) {
		return []Console{}, nil
	}
	if err != nil {
		return nil, err
	}

	listed := []Console{}
	for _, console := range consoles {
		if !console.IsDir() || hidden(console.Name()) {
			continue
		}
		entries := entriesOf(base, console.Name())
		if len(entries) == 0 {
			continue
		}
		item := Console{ConsoleID: console.Name(), Entries: entries}
		for _, entry := range entries {
			item.SizeBytes += entry.SizeBytes
		}
		listed = append(listed, item)
	}
	sort.Slice(listed, func(i, j int) bool { return listed[i].ConsoleID < listed[j].ConsoleID })

	return listed, nil
}

// entriesOf — les entrées d'une console. La PS3 range par usage (`dev_flash`,
// `game/<jeu>`, `cache`, `mesa_shader_cache`) ; ailleurs, chaque dossier est un
// jeu (la PS4 : `<nom du .pkg>`). Les verrous et les déballages inachevés
// (`.lock`, `.partial`) ne sont pas des entrées : ils partent avec la leur.
func entriesOf(base, consoleID string) []Entry {
	dir := filepath.Join(base, consoleID)
	children, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}

	entries := []Entry{}
	add := func(name, kind, label string) {
		size := Size(filepath.Join(dir, name))
		if size == 0 {
			return // un dossier vide n'occupe rien : rien à montrer
		}
		if label == "" {
			label = name
		}
		entries = append(entries, Entry{Name: name, Label: label, Kind: kind, SizeBytes: size})
	}
	for _, child := range children {
		name := child.Name()
		if !child.IsDir() || hidden(name) || strings.HasSuffix(name, ".partial") {
			continue
		}
		if consoleID != "ps3" {
			kind := KindOther
			if consoleID == "ps4" {
				kind = KindUnpacked
			}
			add(name, kind, "")

			continue
		}
		switch name {
		case "dev_flash":
			add(name, KindFirmware, "")
		case "cache":
			add(name, KindCompilation, "")
		case "mesa_shader_cache":
			add(name, KindShaders, "")
		case "game":
			games, _ := os.ReadDir(filepath.Join(dir, name))
			for _, game := range games {
				if game.IsDir() && !hidden(game.Name()) && !strings.HasPrefix(game.Name(), "＄") {
					add("game/"+game.Name(), KindGameData, SFOTitle(filepath.Join(dir, name, game.Name(), "PARAM.SFO")))
				}
			}
		default:
			add(name, KindOther, "")
		}
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Name < entries[j].Name })

	return entries
}

// ErrUnknown — le nom ne désigne aucune entrée de ce cache.
var ErrUnknown = errors.New("entrée inconnue")

// Remove — retire une entrée. Le nom doit être l'une de celles que List rend :
// rien d'autre ne s'efface par ici, et rien hors du dossier. L'entrée part
// d'abord dans la corbeille (Discard : instantané, elle quitte la liste), puis
// s'efface en fond : un jeu déballé pèse jusqu'à 145 Go. Son verrou et un
// déballage inachevé partent avec elle.
func Remove(root, consoleID, name string) error {
	consoles, err := List(root)
	if err != nil {
		return err
	}
	known := false
	for _, console := range consoles {
		if console.ConsoleID != consoleID {
			continue
		}
		for _, entry := range console.Entries {
			if entry.Name == name {
				known = true
			}
		}
	}
	if !known {
		return ErrUnknown
	}

	path := Dir(root, consoleID, filepath.FromSlash(name))
	if err := Discard(filepath.Join(root, "cache", "installs"), path); err != nil {
		return err
	}
	for _, sibling := range []string{path + ".lock", path + ".partial"} {
		_ = os.RemoveAll(sibling)
	}

	return nil
}

// Installed — les installations d'une console (`installs/<console>/`, chantier 99), par ordre de nom : un dossier chacune (le
// préfixe Wine d'un jeu PC) ; aucune sans dossier. Ni un dossier caché, ni un dossier vide.
func Installed(root, consoleID string) []string {
	dir := InstalledDir(root, consoleID)
	children, err := os.ReadDir(dir)
	if err != nil {
		return []string{}
	}
	names := []string{}
	for _, child := range children {
		if !child.IsDir() || hidden(child.Name()) {
			continue
		}
		if inside, _ := os.ReadDir(filepath.Join(dir, child.Name())); len(inside) > 0 {
			names = append(names, child.Name())
		}
	}
	sort.Slice(names, func(i, j int) bool { return strings.ToLower(names[i]) < strings.ToLower(names[j]) })

	return names
}

// RemoveInstalled — retire une installation, que Installed rend : rien d'autre ne s'efface par ici, et rien hors
// du dossier.
func RemoveInstalled(root, consoleID, name string) error {
	if !slices.Contains(Installed(root, consoleID), name) {
		return ErrUnknown
	}

	return Discard(filepath.Join(root, "installs"), InstalledDir(root, consoleID, name))
}

// trashName — la corbeille d'un dossier (`cache/installs/`, `installs/`) : ce qui s'efface y attend sa fin.
const trashName = ".deleting"

// MovingDir — `<root>/installs/.moving` : l'installation qui arrive d'un autre disque et n'est pas encore entière
// (storage/relocate).
func MovingDir(root string) string {
	return filepath.Join(root, "installs", ".moving")
}

// Discard — efface `path`, qui est sous `base`, sans faire attendre : déplacé dans la corbeille de `base` (le même
// disque : c'est instantané, et il quitte les listes), puis effacé en fond — un jeu pèse jusqu'à 150 Go. Un
// déplacement refusé (le stockage partagé d'Android, chantier 22) efface sur place, en attendant la fin.
func Discard(base, path string) error {
	trash := filepath.Join(base, trashName)
	if err := os.MkdirAll(trash, 0o755); err == nil {
		doomed := filepath.Join(trash, fmt.Sprintf("%d-%s", time.Now().UnixNano(), filepath.Base(path)))
		if err := os.Rename(path, doomed); err == nil {
			go os.RemoveAll(doomed) //nolint:errcheck

			return nil
		}
	}

	return os.RemoveAll(path)
}

// Purge — ce qu'un arrêt a interrompu, à finir : les corbeilles du cache et des installations, et l'installation qui arrivait d'un
// autre disque (MovingDir), dont l'original est resté entier.
func Purge(root string) {
	for _, left := range []string{filepath.Join(root, "cache", "installs", trashName), filepath.Join(root, "installs", trashName), MovingDir(root)} {
		_ = os.RemoveAll(left)
	}
}

func hidden(name string) bool {
	return strings.HasPrefix(name, ".")
}

// Size — ce que pèse un dossier, fichiers réguliers seulement : un lien ne
// compte pas (le téléphone en pose vers ce dossier, pas depuis lui ; le lecteur
// Z: d'un préfixe Wine mène à la racine).
func Size(path string) int64 {
	var total int64
	_ = filepath.WalkDir(path, func(_ string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || entry.Type()&fs.ModeSymlink != 0 {
			return nil //nolint:nilerr
		}
		if info, err := entry.Info(); err == nil {
			total += info.Size()
		}

		return nil
	})

	return total
}

// SFOTitle — le TITLE d'un PARAM.SFO : celui d'un jeu, ou d'une sauvegarde PS3. Vide s'il
// n'y en a pas.
func SFOTitle(path string) string {
	return SFOString(path, "TITLE")
}

// SFOString — la valeur d'une clé d'un PARAM.SFO, vide si elle n'y est pas. UNE SAUVEGARDE PS4
// NOMME SON JEU PAR « MAINTITLE », pas par TITLE (relevé le 2026-10-30 sur celles du porteur :
// *Kingdom Hearts III*, *FFXV Pocket Edition HD*) : lire TITLE n'y trouvait rien, et Mes
// sauvegardes ne montrait que des CUSA.
func SFOString(path, wanted string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}

	return SFOValue(data, wanted)
}

// SFOValue — SFOString, sur un PARAM.SFO déjà lu (celui d'une image ISO PS3).
func SFOValue(data []byte, wanted string) string {
	if len(data) < 20 || !bytes.Equal(data[:4], []byte("\x00PSF")) {
		return ""
	}
	keys := binary.LittleEndian.Uint32(data[8:12])
	values := binary.LittleEndian.Uint32(data[12:16])
	count := binary.LittleEndian.Uint32(data[16:20])
	for index := uint32(0); index < count; index++ {
		at := 20 + 16*index
		if int(at+16) > len(data) {
			break
		}
		keyOffset := uint32(binary.LittleEndian.Uint16(data[at : at+2]))
		length := binary.LittleEndian.Uint32(data[at+4 : at+8])
		valueOffset := binary.LittleEndian.Uint32(data[at+12 : at+16])
		start := keys + keyOffset
		if int(start) >= len(data) {
			continue
		}
		end := bytes.IndexByte(data[start:], 0)
		if end < 0 || string(data[start:start+uint32(end)]) != wanted {
			continue
		}
		from, to := values+valueOffset, values+valueOffset+length
		if int(to) > len(data) {
			return ""
		}

		return strings.TrimSpace(string(bytes.TrimRight(data[from:to], "\x00")))
	}

	return ""
}
