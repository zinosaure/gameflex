// Package archive — un jeu rangé en `.zip`, la forme sous laquelle circulent les cartouches et les bornes d'arcade : lequel de
// ses fichiers est le jeu (Game), lequel jouer quand elle en tient plusieurs copies (Copies, Best), et ce qu'on donne au cœur pour
// une partie (Stage), au serveur comme au téléphone, à la manière des BIOS (biosdir) et des disques (discs).
package archive

import (
	"archive/zip"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"gameflex/consoles"
	"gameflex/libretro/discs"
)

// Is — ce fichier est-il une archive ?
func Is(name string) bool {
	return strings.EqualFold(filepath.Ext(name), ".zip")
}

// Game — le jeu que contient une archive : le plus gros de ses fichiers, ce qui l'accompagne (un `.txt`, un `.nfo`) étant
// bien plus petit ; nil quand elle n'en a aucun. C'EST LUI QUI FAIT LA CLÉ DU JEU (metadata.GameKey), quelle que soit la copie qu'on
// joue : une autre règle ici, et un jeu perdrait ses fiches et ses codes.
func Game(files []*zip.File) *zip.File {
	var game *zip.File
	for _, file := range files {
		if !file.FileInfo().IsDir() && (game == nil || file.UncompressedSize64 > game.UncompressedSize64) {
			game = file
		}
	}

	return game
}

// partMention — « (Side A) », « (Disc 2) », « (Track 01) » : les parties d'un même jeu, pas ses copies.
var partMention = regexp.MustCompile(`(?i)[(\[](?:disc|disk|cd|side|track|tape|part|strip)\b`)

// Copies — LES COPIES D'UN JEU QUE TIENT UNE ARCHIVE (`#1057`) : ses régions, ses révisions, des copies retouchées ou abîmées. Vide
// quand elle n'en tient qu'une ; quand une fiche ou un nom en fait les parties d'un seul jeu ; et à l'arcade, où l'archive est le jeu.
func Copies(files []*zip.File, consoleID string) []*zip.File {
	extensions := consoles.ExtensionsFor(consoleID)
	if slices.Contains(extensions, "zip") {
		return nil
	}
	copies := []*zip.File{}
	for _, file := range files {
		ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(file.Name), "."))
		if slices.ContainsFunc(sheets, func(kind []string) bool { return slices.Contains(kind, ext) }) || partMention.MatchString(file.Name) {
			return nil
		}
		if !file.FileInfo().IsDir() && slices.Contains(extensions, ext) {
			copies = append(copies, file)
		}
	}
	if len(copies) < 2 {
		return nil
	}

	return copies
}

// Best — la copie à jouer, pour un joueur de cette langue (consoles.CompareCopies) ; à égalité, la plus grosse, puis la première, comme
// Game.
func Best(copies []*zip.File, language string) *zip.File {
	best := copies[0]
	for _, file := range copies[1:] {
		order := consoles.CompareCopies(filepath.Base(file.Name), filepath.Base(best.Name), language)
		if order < 0 || (order == 0 && file.UncompressedSize64 > best.UncompressedSize64) {
			best = file
		}
	}

	return best
}

// Named — le fichier de ce nom ; nil quand l'archive ne l'a pas (plus).
func Named(files []*zip.File, name string) *zip.File {
	for _, file := range files {
		if name != "" && file.Name == name {
			return file
		}
	}

	return nil
}

// Stage — CE QU'ON DONNE AU CŒUR D'UN JEU RANGÉ EN ARCHIVE : `path`, ce qu'il ouvre, et `dir`, le dossier à jeter après la
// partie, vide quand rien n'a été préparé. ON NE TOUCHE JAMAIS À LA BIBLIOTHÈQUE : tout se fait dans `scratchDir`.
//
//   - UNE CARTOUCHE OU UN DISQUE SE DÉPLIE (unpack). Un cœur n'ouvre pas les archives, quoi qu'en dise la liste de ses
//     extensions : mGBA et DeSmuME les refusent, snes9x et Genesis Plus GX prennent les octets du `.zip` pour ceux du jeu et
//     ne montrent rien. Le serveur dépliait le jeu en mémoire, l'application du téléphone DANS LA BIBLIOTHÈQUE (l'archive y
//     disparaissait, et le jeu changeait de nom), l'AppImage et GameFlex OS pas du tout (vu le 2026-12-27).
//   - À L'ARCADE, LE `.zip` EST LE JEU (arcade) : le registre le déclare parmi les extensions de la console, ses fichiers sont
//     les puces de la borne, et le cœur les y cherche une par une.
//
// `reads` : les extensions que le cœur dit lire (SystemInfo.ValidExtensions). `chosen` : le nom, dans l'archive, de la copie à
// jouer (metadata.PlayedCopy) ; vide, ou partie depuis, le jeu (Game).
func Stage(gamePath, consoleID, systemDir, scratchDir string, reads []string, chosen string) (path, dir string, err error) {
	switch {
	case !Is(gamePath):
		return gamePath, "", nil
	case slices.Contains(consoles.ExtensionsFor(consoleID), "zip"):
		return arcade(gamePath, consoleID, systemDir, scratchDir)
	}

	return unpack(gamePath, scratchDir, reads, chosen)
}

// unpack — le jeu déplié, et ses autres disques, zippés chacun à part (« Jeu (Side A).zip », « Jeu (Side B).zip »). Chaque
// archive a son dossier, qui porte son nom : le moteur y retrouve les disques comme dans une bibliothèque rangée en dossiers
// (discs.Stage). Un disque illisible manque, il n'empêche pas de jouer.
func unpack(gamePath, scratchDir string, reads []string, chosen string) (path, dir string, err error) {
	if dir, err = scratch(scratchDir); err != nil {
		return "", "", err
	}
	if path, err = extract(gamePath, dir, reads, chosen); err != nil {
		_ = os.RemoveAll(dir)

		return "", "", err
	}
	siblings, _ := discs.Siblings(gamePath)
	for _, disc := range siblings {
		if disc != gamePath {
			_, _ = extract(disc, dir, reads, "")
		}
	}

	return path, dir, nil
}

// extract — le jeu d'une archive, dans un dossier de `dir` : son fichier, sous son propre nom, dont le cœur tire celui de ses
// sauvegardes ; ou tous, quand l'un d'eux décrit les autres (sheet), et c'est lui qui se lance.
func extract(archivePath, dir string, reads []string, chosen string) (string, error) {
	opened, err := zip.OpenReader(archivePath)
	if err != nil {
		return "", err
	}
	defer opened.Close()
	folder := filepath.Join(dir, strings.TrimSuffix(filepath.Base(archivePath), filepath.Ext(archivePath)))
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return "", err
	}
	described := sheet(opened.File, reads)
	if described == "" {
		game := Named(opened.File, chosen)
		if game == nil {
			game = Game(opened.File)
		}
		if game == nil {
			return "", errors.New("no files found inside zip")
		}
		path := filepath.Join(folder, filepath.Base(game.Name))

		return path, unzip(game, path)
	}
	for _, file := range opened.File {
		name := placeOf(file)
		if file.FileInfo().IsDir() || name == "" {
			continue
		}
		path := filepath.Join(folder, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return "", err
		}
		if err := unzip(file, path); err != nil {
			return "", err
		}
	}

	return filepath.Join(folder, described), nil
}

// placeOf — où va un fichier de l'archive, sous le dossier du jeu ; vide pour un nom qui en sortirait. Une archive faite sous
// Windows peut séparer ses dossiers par des « \ », et une fiche ne trouverait plus ses pistes.
func placeOf(file *zip.File) string {
	name := filepath.FromSlash(strings.ReplaceAll(file.Name, `\`, "/"))
	if !filepath.IsLocal(name) {
		return ""
	}

	return name
}

// sheets — ce qui décrit un jeu sur disque : la liste de ses disques d'abord, puis la fiche d'un disque.
var sheets = [][]string{{"m3u"}, {"cue", "gdi", "ccd", "mds", "toc"}}

// sheet — la liste ou la fiche que contient une archive, la première dans l'ordre des noms, parmi celles que le cœur lit ; vide
// sans aucune. Une fiche qu'il ne lit pas ne lui sert à rien : pcsx_rearmed joue l'`.img` d'un jeu en `.ccd`, pas le `.ccd`.
func sheet(files []*zip.File, reads []string) string {
	for _, kind := range sheets {
		found := ""
		for _, file := range files {
			name := placeOf(file)
			ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
			if slices.Contains(kind, ext) && slices.Contains(reads, ext) && (found == "" || name < found) {
				found = name
			}
		}
		if found != "" {
			return found
		}
	}

	return ""
}

// unzip — un fichier de l'archive, écrit à `path` ; son empreinte est vérifiée en lisant jusqu'au bout (archive/zip).
func unzip(file *zip.File, path string) error {
	content, err := file.Open()
	if err != nil {
		return err
	}
	defer content.Close()

	return write(path, content)
}

// arcade — UNE BORNE part telle quelle, sauf quand elle a un BIOS en archive (la Neo Geo, `neogeo.zip`) : son cœur le cherche
// à côté du jeu, et nulle part ailleurs. Le jeu, le BIOS et leurs voisins (une variante emprunte les puces de la borne
// d'origine, dans sa propre archive) se retrouvent alors dans un même dossier, en liens. Le stockage partagé d'un téléphone
// n'en fait pas : le jeu et son BIOS s'y copient.
func arcade(gamePath, consoleID, systemDir, scratchDir string) (path, dir string, err error) {
	if gamePath, err = filepath.Abs(gamePath); err != nil {
		return "", "", err
	}
	folder, name := filepath.Split(gamePath)
	set := []string{gamePath}
	for _, bios := range consoles.BiosFor(consoleID) {
		if file := filepath.Join(systemDir, bios); Is(bios) && !exists(filepath.Join(folder, bios)) && exists(file) {
			set = append(set, file)
		}
	}
	if len(set) == 1 {
		return gamePath, "", nil
	}
	if dir, err = scratch(scratchDir); err != nil {
		return "", "", err
	}
	neighbours, _ := os.ReadDir(folder)
	for _, file := range set {
		target := filepath.Join(dir, filepath.Base(file))
		if link(file, target) == nil {
			continue
		}
		neighbours = nil
		if err := copyFile(file, target); err != nil {
			_ = os.RemoveAll(dir)

			return "", "", err
		}
	}
	for _, entry := range neighbours {
		if entry.Name() != name && Is(entry.Name()) {
			_ = link(filepath.Join(folder, entry.Name()), filepath.Join(dir, entry.Name()))
		}
	}

	return filepath.Join(dir, name), dir, nil
}

// link — remplaçable dans un test : un stockage qui ne fait pas de liens.
var link = os.Symlink

func exists(path string) bool {
	_, err := os.Stat(path)

	return err == nil
}

// scratch — un dossier neuf, pour une partie.
func scratch(scratchDir string) (string, error) {
	if err := os.MkdirAll(scratchDir, 0o755); err != nil {
		return "", err
	}

	return os.MkdirTemp(scratchDir, "game-")
}

func copyFile(from, to string) error {
	source, err := os.Open(from)
	if err != nil {
		return err
	}
	defer source.Close()

	return write(to, source)
}

func write(path string, content io.Reader) error {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	_, err = io.Copy(file, content)
	if err = errors.Join(err, file.Close()); err != nil {
		_ = os.Remove(path)
	}

	return err
}
