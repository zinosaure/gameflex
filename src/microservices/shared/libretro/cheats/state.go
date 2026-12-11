package cheats

// L'ÉTAT DU DOSSIER D'UN JEU, ET SON TÉLÉCHARGEMENT (`#884`, chantier 102, lots 2 et 4) — ce que les deux kernels, celui
// du serveur et celui du téléphone, rendent aux pages (`GET …/roms/{ref}/cheats`) et écrivent quand on télécharge
// (`POST …/cheats/download`). Les mêmes règles des deux côtés, donc ici. La source elle-même, les `.cht` de
// libretro-database, est au paquet des métadonnées (metadata.LibretroCheats).

import (
	"bytes"
	"strings"
	"sync"

	"gameflex/consoles"
)

// State — l'état du dossier d'un jeu.
type State struct {
	// Supported — son émulateur applique des codes (Supported).
	Supported bool `json:"supported"`
	// Downloaded — `libretro.txt` est là : la page propose de retélécharger.
	Downloaded bool `json:"downloaded"`
	// Libretro — ses codes dans la liste ; Count — ceux de tous les fichiers, chaque code compté une fois.
	Libretro int `json:"libretro"`
	Count    int `json:"count"`
	// Files — les fichiers du dossier, dans l'ordre de la lecture, et leurs codes (ceux qu'un fichier précédent n'avait
	// pas) : un fichier dont tous les codes sont déjà ailleurs y est, à zéro — la page sait qu'il a été téléchargé.
	Files []StateFile `json:"files"`
}

// StateFile — un fichier du dossier et ses codes.
type StateFile struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// Supported — l'émulateur du jeu applique-t-il des codes ? Une console rétro, et le cœur choisi — sinon celui de la
// console par défaut — qui n'est pas inerte (Inert).
func Supported(consoleID, core string) bool {
	if consoles.MethodOf(consoleID) != consoles.MethodRetroGaming {
		return false
	}
	if core = strings.TrimSpace(core); core == "" {
		if cores := consoles.CoresFor(consoleID); len(cores) > 0 {
			core = cores[0]
		}
	}

	return core != "" && !Inert(core)
}

// ReadState — l'état du dossier `dir`. Un fichier illisible est sauté : l'erreur est rendue avec l'état de ce qui a été
// lu.
func ReadState(dir string, supported bool) (State, error) {
	state := State{Supported: supported, Downloaded: Downloaded(dir), Files: []StateFile{}}
	names, _ := folderFiles(dir)
	at := map[string]int{}
	for _, name := range names {
		at[name] = len(state.Files)
		state.Files = append(state.Files, StateFile{Name: name})
	}
	list, err := ReadFolder(dir)
	for _, cheat := range list {
		state.Count++
		if cheat.Origin == LibretroFile {
			state.Libretro++
		}
		if index, found := at[cheat.Origin]; found {
			state.Files[index].Count++
		}
	}

	return state, err
}

// Merge — les `.cht` d'une version, un par appareil, en une liste : un code déjà lu est sauté, une ligne mal formée
// aussi (Parse). C'est ce que le téléchargement écrit dans `libretro.txt`, dans notre format (WriteFile) plutôt que
// copié tel quel : il réunit plusieurs fichiers.
func Merge(contents [][]byte) []Cheat {
	var list []Cheat
	seen := map[string]bool{}
	for _, content := range contents {
		codes, _ := Parse(bytes.NewReader(content))
		for _, cheat := range codes {
			if !seen[cheat.Code] {
				seen[cheat.Code] = true
				list = append(list, cheat)
			}
		}
	}

	return list
}

// downloads — une écriture à la fois par dossier : deux pages qui retéléchargent ensemble ne se croisent pas sur le
// fichier temporaire, ni un ajout et un retrait sur le fichier d'un compte (Add, Remove).
var downloads sync.Map

// LockFolder — prend le dossier d'un jeu pour une écriture du kernel ; rend de quoi le relâcher.
func LockFolder(dir string) (unlock func()) {
	lock, _ := downloads.LoadOrStore(dir, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()

	return lock.(*sync.Mutex).Unlock
}
