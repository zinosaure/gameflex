package storage

import (
	"cmp"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"gameflex/storage/installs"
)

// titleIDPattern — un identifiant de jeu : il devient un nom de fichier
// (`params/<console>/games/<identifiant>.json`).
var titleIDPattern = regexp.MustCompile(`^[A-Z]{4}[0-9]{5}$`)

// GameTitleID — L'IDENTIFIANT D'UN JEU (CUSA07010, PPSA35999, BLES00783,
// 0100D1B006744000, WUP-P-ALZP), lu à ses fichiers : ses réglages s'y rattachent, le nom de
// son dossier changeant d'un joueur à l'autre. `path` : le dossier du jeu, son
// `.pkg`, ou le fichier qui le lance dans son dossier. "" quand il ne se lit pas —
// un `.zar` est compressé, et un jeu sans `sce_sys/` n'en dit rien : il garde les
// réglages communs. Un jeu PS3 le dit par son PARAM.SFO, dans son dossier ou dans
// son `.iso` (`PS3_GAME/`) ; un jeu Switch, par son paquet `.nsp` ou `.xci`, ou ceux
// de son dossier (switch_title.go) ; un jeu Wii U, par son code produit (wiiu_title.go).
func GameTitleID(path string) string {
	title := ""
	if info, err := os.Stat(path); err != nil {
		return ""
	} else if info.IsDir() {
		title = folderTitle(path, 2)
	} else if strings.EqualFold(filepath.Ext(path), ".pkg") {
		title = titleOfPackage(path)
	} else if switchPackages[strings.ToLower(filepath.Ext(path))] != nil {
		if read, ok := switchFileTitle(path); ok {
			title = read.String()
		}
	} else if title = wiiuFileTitle(path); title == "" {
		title = titleOfFolder(filepath.Dir(path))
	}
	if title == "" {
		title = titleOfISO(path)
	}
	if !titleIDPattern.MatchString(title) && !switchTitlePattern.MatchString(title) && !wiiuProductPattern.MatchString(title) {
		return ""
	}

	return title
}

// wrapped — les sous-dossiers qu'un dossier peut avoir pour n'être que l'enveloppe d'un jeu : le jeu, sa mise à jour, ses contenus.
const wrapped = 3

// folderTitle — ce que dit un jeu-dossier, chaque console à sa façon. RANGÉ UN DOSSIER PLUS BAS (« Jeu/CUSA07010/eboot.bin », `#1068`), il se
// lit dans ses sous-dossiers, `deeper` fois au plus : le premier qui le dit, comme le lancement prend le premier jeu. Au-delà de `wrapped`,
// ce sont les siens : les parcourir coûterait des secondes à un disque dur.
func folderTitle(dir string, deeper int) string {
	for _, read := range []func(string) string{titleOfFolder, titleOfPS3Folder, switchFolderTitle, wiiuFolderTitle, titleOfISO} {
		if title := read(dir); title != "" {
			return title
		}
	}
	entries, _ := os.ReadDir(dir)
	inside := slices.DeleteFunc(entries, func(entry os.DirEntry) bool { return !entry.IsDir() || isHidden(entry.Name()) })
	if deeper == 0 || len(inside) > wrapped {
		return ""
	}
	for _, entry := range inside {
		if title := folderTitle(filepath.Join(dir, entry.Name()), deeper-1); title != "" {
			return title
		}
	}

	return ""
}

// titleOfPS3Folder — un jeu PS3 extrait : celui d'un disque (`PS3_GAME/`), ou un jeu dématérialisé, son PARAM.SFO à sa racine.
func titleOfPS3Folder(dir string) string {
	return cmp.Or(installs.SFOString(filepath.Join(dir, "PS3_GAME", "PARAM.SFO"), "TITLE_ID"), installs.SFOString(filepath.Join(dir, "PARAM.SFO"), "TITLE_ID"))
}

// titleOfISO — un jeu PS3 en image, ou le dossier qui la range.
func titleOfISO(path string) string {
	image := GameISO(path)
	if image == "" {
		return ""
	}
	param, err := ISOFile(image, "PS3_GAME/PARAM.SFO")
	if err != nil {
		return ""
	}

	return installs.SFOValue(param, "TITLE_ID")
}

// titleOfFolder — `sce_sys/param.json` pour la PS5, `sce_sys/param.sfo` pour la
// PS4 et les jeux PS4 rangés déballés.
func titleOfFolder(dir string) string {
	if content, err := os.ReadFile(filepath.Join(dir, "sce_sys", "param.json")); err == nil {
		var param struct {
			TitleID string `json:"titleId"`
		}
		if json.Unmarshal(content, &param) == nil && param.TitleID != "" {
			return param.TitleID
		}
	}

	return installs.SFOString(filepath.Join(dir, "sce_sys", "param.sfo"), "TITLE_ID")
}

// titleOfPackage — l'identifiant de contenu d'un `.pkg` PS4 est à 0x40 de son
// en-tête : `UP0700-CUSA07010_00-…`.
func titleOfPackage(path string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()
	content := make([]byte, 16)
	if _, err := io.ReadFull(io.NewSectionReader(file, 0x40, 16), content); err != nil {
		return ""
	}

	return string(content[7:16])
}
