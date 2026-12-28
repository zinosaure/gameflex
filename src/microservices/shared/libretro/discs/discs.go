// Package discs — les disques d'un jeu : celui que son nom désigne (names.go), et ce qu'on donne au cœur pour une partie
// (Stage), au serveur comme au téléphone, à la manière des BIOS (biosdir).
package discs

import (
	"cmp"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// Staged — un jeu prêt pour une partie.
type Staged struct {
	Path string // ce que le cœur ouvre : le jeu tel quel, sa fiche refaite, ou la liste de ses disques
	// First — quel disque du jeu ouvre la liste (0 pour le premier). Un cœur démarre sur le premier de la liste : lancé par
	// son deuxième disque, un jeu a donc une liste qui commence par lui (Rank, Place).
	First int
	Dir   string // le dossier à jeter après la partie ; vide quand rien n'a été refait
}

// Rank — le disque du jeu à cette place de la liste ; Place, sa place dans la liste. Le menu montre les disques dans l'ordre
// du jeu, quel que soit celui qu'on a lancé.
func (game Staged) Rank(place int) int {
	switch {
	case place == 0:
		return game.First
	case place > 0 && place <= game.First:
		return place - 1
	}

	return place
}

func (game Staged) Place(rank int) int {
	switch {
	case rank == game.First:
		return 0
	case rank >= 0 && rank < game.First:
		return rank + 1
	}

	return rank
}

// Stage — CE QU'ON DONNE AU CŒUR POUR QU'UN JEU SUR DISQUE SE JOUE JUSQU'AU BOUT. ON NE TOUCHE JAMAIS À LA BIBLIOTHÈQUE : ce
// qui manque se refait dans `scratchDir`, pour la partie seulement.
//
//   - TOUS SES DISQUES. Un cœur ne connaît que le fichier qu'on lui donne : lancé par son premier disque, un jeu démarre,
//     tourne des heures, demande le deuxième, et rien ne peut le lui donner. Une liste (`.m3u`) les nomme tous ; quand la
//     bibliothèque n'en a pas et que le cœur les lit (`lists`), elle se fait de ses voisins (Siblings).
//   - LE DOSSIER RENOMMÉ. Une liste nomme les disques suivants par leur chemin (« ../Final Fantasy VII [Disc2of3]/FF7CD2.cue »).
//     Un dossier renommé depuis, le cœur ne les trouve plus et refuse le changement (vu le 2026-12-27 sur les six jeux en
//     plusieurs disques d'une bibliothèque : leurs dossiers avaient perdu leur préfixe). Ils se cherchent par leur nom de
//     fichier (beside).
//   - LA FICHE À LA CASSE PRÈS, celle de chaque disque (exactNames).
//
// Une erreur n'arrête rien : à défaut, `Path` est le jeu tel quel, et le cœur dira ce qui manque.
func Stage(gamePath, consoleID, scratchDir string, lists bool) (Staged, error) {
	gamePath = filepath.Clean(gamePath)
	game := Staged{Path: gamePath}
	lines, files := []string{gamePath}, map[int]string{0: gamePath}
	first, listed, rebuilt := 0, hasExt(gamePath, ".m3u"), false
	if listed {
		var err error
		if lines, files, rebuilt, err = readList(gamePath, consoleID); err != nil {
			return game, err
		}
	} else if lists {
		if discs, rank := Siblings(gamePath); len(discs) > 1 {
			lines, first, listed, rebuilt = make([]string, len(discs)), rank, true, true
			for index, disc := range discs {
				files[Staged{First: rank}.Place(index)] = disc
			}
		}
	}

	sheets := map[int]map[string]string{}
	for index, file := range files {
		if !hasExt(file, ".cue") {
			continue
		}
		links, err := exactNames(file)
		if err != nil {
			return game, err
		}
		if links != nil {
			sheets[index], rebuilt = links, true
		}
	}
	if !rebuilt {
		return game, nil
	}

	if err := os.MkdirAll(scratchDir, 0o755); err != nil {
		return game, err
	}
	dir, err := os.MkdirTemp(scratchDir, "discs-")
	if err != nil {
		return game, err
	}
	game.Dir = dir
	for index, links := range sheets {
		// Un dossier par disque : les pistes de deux disques portent souvent le même nom.
		if files[index], err = stageCue(files[index], links, filepath.Join(dir, strconv.Itoa(index+1))); err != nil {
			return game, err
		}
	}
	if !listed {
		game.Path = files[0]

		return game, nil
	}
	list := filepath.Join(dir, strings.TrimSuffix(filepath.Base(gamePath), filepath.Ext(gamePath))+".m3u")
	if err := writeList(list, lines, files); err != nil {
		return game, err
	}
	game.Path, game.First = list, first

	return game, nil
}

// readList — les lignes d'une liste, le fichier où mène chacune de celles qui nomment un disque, et si l'un d'eux n'était
// plus là où elle le dit. Un nom trouvé deux fois ne se devine pas, un disque vraiment absent garde sa ligne.
func readList(listPath, consoleID string) (lines []string, files map[int]string, moved bool, err error) {
	content, err := os.ReadFile(listPath)
	if err != nil {
		return nil, nil, false, err
	}
	folder := filepath.Dir(listPath)
	lines, files = strings.Split(string(content), "\n"), map[int]string{}
	for index, line := range lines {
		name := strings.TrimSpace(strings.TrimPrefix(line, "\xef\xbb\xbf"))
		if name == "" || strings.HasPrefix(name, "#") {
			continue
		}
		where := name
		if !filepath.IsAbs(where) {
			where = filepath.Join(folder, name)
		}
		if _, err := os.Stat(where); err == nil {
			files[index] = where
		} else if where = beside(folder, consoleID, name[strings.LastIndexAny(name, `/\`)+1:]); where != "" {
			files[index], moved = where, true
		}
	}

	return lines, files, moved, nil
}

// writeList — la liste refaite : le chemin de chaque disque, relatif à elle (un cœur les prend toujours depuis le dossier de
// la liste), ses autres lignes telles quelles.
func writeList(listPath string, lines []string, files map[int]string) error {
	from, err := filepath.EvalSymlinks(filepath.Dir(listPath))
	if err != nil {
		return err
	}
	for index, file := range files {
		// Le dossier seul se suit : les pistes d'une fiche sont à côté d'elle, fût-elle un lien.
		folder, err := filepath.EvalSymlinks(filepath.Dir(file))
		if err != nil {
			return err
		}
		if lines[index], err = filepath.Rel(from, filepath.Join(folder, filepath.Base(file))); err != nil {
			return err
		}
	}

	return os.WriteFile(listPath, []byte(strings.Join(lines, "\n")), 0o644)
}

// Siblings — les disques du jeu que lance `gamePath`, lui compris, dans l'ordre de sa fiche, et lequel il est ; aucun quand
// son nom n'en dit pas, ou qu'il est seul.
//
// Un disque par fichier (« Jeu (Disc 1).chd », « Jeu (Disc 2).chd »), ou un disque par dossier (« Jeu [Disc1of4]/Jeu.cue ») :
// ses voisins portent le même nom, au disque et au numéro de série près (Of), et la même sorte de fichier.
func Siblings(gamePath string) (files []string, first int) {
	ext, folder := filepath.Ext(gamePath), filepath.Dir(gamePath)
	found := neighbours(folder, strings.TrimSuffix(filepath.Base(gamePath), ext), func(entry string) (title, file string) {
		if !hasExt(entry, ext) {
			return "", ""
		}

		return strings.TrimSuffix(entry, filepath.Ext(entry)), filepath.Join(folder, entry)
	})
	if len(found) < 2 {
		found = neighbours(filepath.Dir(folder), filepath.Base(folder), func(entry string) (title, file string) {
			dir := filepath.Join(filepath.Dir(folder), entry)
			if dir == folder {
				return entry, gamePath
			}

			return entry, dir
		})
	}
	for _, disc := range found {
		file := disc.file
		if info, err := os.Stat(file); err != nil {
			continue
		} else if info.IsDir() {
			if file = firstFile(file, ext); file == "" {
				continue
			}
		}
		if file == gamePath {
			first = len(files)
		}
		files = append(files, file)
	}

	return files, first
}

type neighbour struct {
	disc  Disc
	title string
	file  string
}

// neighbours — ce que contient `folder` du jeu `title` : chaque entrée que son nom (`read`) dit un disque de ce jeu, dans
// l'ordre des disques. Rien n'est lu que des noms : un dossier de console peut avoir des milliers de jeux.
func neighbours(folder, title string, read func(entry string) (title, file string)) []neighbour {
	launched, ok := Of(title)
	if !ok {
		return nil
	}
	entries, _ := os.ReadDir(folder)
	found := []neighbour{}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		title, file := read(entry.Name())
		if disc, ok := Of(title); ok && disc.Group == launched.Group {
			found = append(found, neighbour{disc: disc, title: title, file: file})
		}
	}
	slices.SortStableFunc(found, func(one, other neighbour) int {
		return cmp.Or(one.disc.Compare(other.disc), cmp.Compare(one.title, other.title))
	})

	return found
}

// firstFile — le premier fichier de `folder` à cette extension, dans l'ordre des noms ; vide sans aucun.
func firstFile(folder, ext string) string {
	entries, _ := os.ReadDir(folder)
	for _, entry := range entries {
		if !entry.IsDir() && !strings.HasPrefix(entry.Name(), ".") && hasExt(entry.Name(), ext) {
			return filepath.Join(folder, entry.Name())
		}
	}

	return ""
}

// beside — le fichier `name`, à la casse près, dans `folder`, dans ses dossiers et dans ses voisins de la même console ;
// vide quand aucun ne l'a, ou plusieurs.
func beside(folder, consoleID, name string) string {
	parents := []string{folder}
	if inConsole(filepath.Dir(folder), consoleID) {
		parents = append(parents, filepath.Dir(folder))
	}
	folders := []string{folder}
	for _, parent := range parents {
		entries, _ := os.ReadDir(parent)
		for _, entry := range entries {
			if child := filepath.Join(parent, entry.Name()); entry.IsDir() && child != folder {
				folders = append(folders, child)
			}
		}
	}

	found := ""
	for _, candidate := range folders {
		entries, _ := os.ReadDir(candidate)
		for _, entry := range entries {
			if entry.IsDir() || !strings.EqualFold(entry.Name(), name) {
				continue
			}
			if found != "" {
				return ""
			}
			found = filepath.Join(candidate, entry.Name())
		}
	}

	return found
}

// inConsole — `dir` est le dossier de la console, ou dessous : `roms/ps1`, `roms/ps1/Action`…
func inConsole(dir, consoleID string) bool {
	for ; dir != filepath.Dir(dir); dir = filepath.Dir(dir) {
		if strings.EqualFold(filepath.Base(dir), consoleID) {
			return true
		}
	}

	return false
}

func hasExt(name, ext string) bool {
	return strings.EqualFold(filepath.Ext(name), ext)
}
