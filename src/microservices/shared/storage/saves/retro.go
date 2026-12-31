package saves

import (
	"cmp"
	"encoding/hex"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf16"

	"gameflex/consoles"
	"gameflex/storage/installs"
)

// CE QU'UN JEU RÉTRO SAUVEGARDE LUI-MÊME (`#1012`) : la pile de sa cartouche, sa carte mémoire. L'unité est le jeu, comme pour les
// consoles récentes (streamex.go), et c'est la même table : ses gestes — copier, restaurer, envoyer, supprimer — ne diffèrent pas.
//
// DEUX RANGEMENTS. Ce que le cœur confie au moteur va sous la référence du jeu, `sram/<console>/<référence>.srm` (storage.SaveRAMPath) :
// l'identifiant EST le jeu. Ce qu'il écrit de lui-même va sous `cores/<cœur>/`, nommé à sa façon : par le fichier du jeu (« Sonic.ps2 »),
// ou par l'identifiant que porte le jeu (ULES01045, GM4P). RIEN N'Y DIT DE QUEL JEU D'ICI IL S'AGIT : ce qu'une partie vient d'écrire est la
// sauvegarde de son jeu, et se retient à sa fin (NameWritten).
//
// UN CŒUR N'Y EST QU'APRÈS AVOIR VU CE QU'IL ÉCRIT (tools/recette/cores.sh) : une supposition copierait des fichiers qu'il ne relirait pas.
// Ce qui n'est à aucun jeu n'y est pas — la seconde carte de la PlayStation, la mémoire interne d'une Wii.
var retroLayouts = map[string]layout{
	"nds": {files: []string{"cores/desmume"}, idOf: named(".dsv")},
	// Trois cœurs. Kronos range la mémoire de la console et celle de la cartouche, qu'un jeu peut remplir, dans deux fichiers ;
	// Mednafen confie la première au moteur, et range la seconde (`.bcr`).
	"saturn": {files: []string{"cores/yabause", "cores/kronos/kronos/saturn", "cores/mednafen_saturn"}, idOf: func(name string) string {
		return cmp.Or(named(".srm")(name), strings.TrimSuffix(named(".ram")(name), "-ext512K"), named(".bcr")(name))
	}},
	"ps2": {files: []string{"cores/pcsx2"}, idOf: named(".ps2")},
	// Une carte par manette (« MK-5111750.A1.bin »), au numéro de produit du disque.
	"dreamcast": {files: []string{"cores/flycast"}, idOf: found(regexp.MustCompile(`^(.+)\.[A-D][12]\.bin$`))},
	// Un jeu a plusieurs dossiers, un par sauvegarde (« ULES01045DATA0 »), comme sur PS3.
	"psp": {parents: []string{"cores/ppsspp/PSP/SAVEDATA"}, idOf: found(regexp.MustCompile(`^([A-Z]{4}[0-9]{5})`)),
		title: func(dir string) string { return installs.SFOTitle(filepath.Join(dir, "PARAM.SFO")) }},
	// Dolphin range une carte mémoire en fichiers, un par sauvegarde : « 01-GM4P-MarioKart Double Dash!!.gci ».
	"gc": {files: []string{"cores/dolphin/User/GC/*/Card A", "cores/dolphin/User/GC/*/Card B"}, idOf: found(gciFile), title: func(file string) string {
		if match := gciFile.FindStringSubmatch(filepath.Base(file)); match != nil {
			return strings.TrimSpace(match[2])
		}

		return ""
	}},
	// Un jeu sur disque, un jeu téléchargé, un jeu à canal : `title/<sorte>/<son code, en hexadécimal>`.
	"wii": {parents: []string{"cores/dolphin/User/Wii/title/00010000", "cores/dolphin/User/Wii/title/00010001", "cores/dolphin/User/Wii/title/00010004"},
		idOf: wiiCode, title: wiiBanner},
}

var gciFile = regexp.MustCompile(`^[0-9A-Za-z]{2}-([0-9A-Z]{4})-(.+)\.gci$`)

func named(ext string) func(string) string {
	return func(name string) string {
		id, ok := strings.CutSuffix(name, ext)
		if !ok {
			return ""
		}

		return plainID(id)
	}
}

func found(pattern *regexp.Regexp) func(string) string {
	return func(name string) string {
		if match := pattern.FindStringSubmatch(name); match != nil {
			return match[1]
		}

		return ""
	}
}

// wiiCode — « 534d4e50 » est SMNP, *New Super Mario Bros. Wii*.
func wiiCode(name string) string {
	code, err := hex.DecodeString(name)
	if err != nil || len(code) != 4 {
		return ""
	}
	for _, letter := range code {
		if !(letter >= '0' && letter <= '9' || letter >= 'A' && letter <= 'Z') {
			return ""
		}
	}

	return string(code)
}

// wiiBanner — le nom qu'une sauvegarde de Wii donne à son jeu, dans son `banner.bin`.
func wiiBanner(dir string) string {
	raw, err := os.ReadFile(filepath.Join(dir, "data", "banner.bin"))
	if err != nil || len(raw) < 0x60 || string(raw[:4]) != "WIBN" {
		return ""
	}
	letters := []uint16{}
	for at := 0x20; at < 0x60; at += 2 {
		letter := uint16(raw[at])<<8 | uint16(raw[at+1])
		if letter == 0 {
			break
		}
		letters = append(letters, letter)
	}

	return strings.TrimSpace(string(utf16.Decode(letters)))
}

// sramDir — où le moteur range ce qu'un cœur lui confie (storage.SaveRAMPath), pour une console.
func sramDir(console string) string { return "sram/" + console }

var retroConsoles = func() []string {
	ids := []string{}
	for _, console := range consoles.List() {
		if console.Method != consoles.MethodRetroGaming {
			continue
		}
		own := retroLayouts[console.ID]
		own.retro = true
		own.files = append(own.files, sramDir(console.ID))
		idOf := own.idOf
		own.idOf = func(name string) string {
			if id := named(".srm")(name); id != "" || idOf == nil {
				return id
			}

			return idOf(name)
		}
		layouts[console.ID] = own
		ids = append(ids, console.ID)
	}

	return ids
}()

// Retro — cette console est-elle du rétro : ses jeux ont aussi des états, et leurs sauvegardes sont ce qu'ils écrivent eux-mêmes ?
func Retro(console string) bool { return layouts[console].retro }

// NameWritten — LE JEU DE CE QU'UNE PARTIE VIENT D'ÉCRIRE : chaque sauvegarde de sa console modifiée depuis `since`, le début de la partie,
// est la sienne. Celles que range la référence du jeu le disent déjà.
func NameWritten(tree, console string, since time.Time, game KnownGame) error {
	if !Retro(console) {
		return nil
	}
	written := []Named{}
	for _, save := range gamesOf(tree, console) {
		if save.ID != game.ID && !save.UpdatedAt.Before(since) {
			written = append(written, Named{Console: console, Save: save.ID, Game: game})
		}
	}

	return Remember(tree, written...)
}

// OwnSave — ce qu'un jeu rétro a sauvegardé lui-même, dans ce rangement ; faux quand il n'a rien écrit, ou qu'aucune partie n'a encore dit
// que cette sauvegarde est la sienne.
func OwnSave(tree, console, reference string) (own Game, exists bool) {
	if !Retro(console) || reference == "" {
		return Game{}, false
	}
	known := Known(tree)
	for _, save := range gamesOf(tree, console) {
		if game, _ := known(console, save.ID); save.ID != reference && game.ID != reference {
			continue
		}
		if !exists || save.UpdatedAt.After(own.UpdatedAt) {
			own, exists = save, true
		}
	}

	return own, exists
}
