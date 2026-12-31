package storage

// LA SOURCE D'UN JEU PC (chantier 99) : ce qu'elle lance, et si c'est un installateur. UNE règle, que suit le
// lancement : le kernel la lit et la passe à run-pc.sh, qui ne la refait pas. Elle vivait dans run-pc.sh seul.
//
// Un installateur se reconnaît à son nom (setup…, install….exe) ou à la signature d'un outil d'installation dans ses
// premiers mégaoctets (Inno Setup, NSIS, InstallShield, WiX : le programme qui déballe est en tête, les données
// suivent). Une ISO se lit sans être montée : le premier exécutable de sa racine, sinon d'un dossier de sa racine,
// jamais un installateur ni un lanceur de CD ; sinon l'installateur de sa racine.

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"unicode"
	"unicode/utf16"
)

// pcInstallerScan — ce qu'on lit d'un exécutable pour y chercher la signature d'un outil d'installation.
const pcInstallerScan = 8 << 20

// pcInstallerSignatures — ce qu'un outil d'installation laisse dans son programme.
var pcInstallerSignatures = [][]byte{
	[]byte("Inno Setup"), []byte("Nullsoft.NSIS"), []byte("NullsoftInst"), []byte("InstallShield"), []byte(".wixburn"),
}

// ErrPCImageUnreadable — une ISO sans système de fichiers ISO 9660 (UDF seul) : GameFlex ne sait pas encore y trouver
// le jeu (NYI). Une ISO de DVD porte en général les deux.
var ErrPCImageUnreadable = errors.New("this disc image is UDF only: not supported yet")

// PCProgram — ce que lance la source d'un jeu PC.
type PCProgram struct {
	// InImage — pour une ISO : le programme, depuis sa racine (« Setup.exe », « Game/Game.exe »). Vide pour un .exe,
	// qui se lance lui-même.
	InImage string
	// Installer — c'est un installateur : il s'exécute une fois, et le jeu installé se lance ensuite.
	Installer bool
}

// PCProgramOf — ce que lance la source `path` d'un jeu PC, telle que le catalogue la résout : un .exe, ou une .iso.
func PCProgramOf(path string) (PCProgram, error) {
	if strings.EqualFold(filepath.Ext(path), ".iso") {
		return pcImageProgram(path)
	}
	file, err := os.Open(path)
	if err != nil {
		return PCProgram{}, err
	}
	defer file.Close()

	return PCProgram{Installer: pcInstallerName(filepath.Base(path)) || pcInstallerSigned(io.LimitReader(file, pcInstallerScan))}, nil
}

// PCUpdatesDir — LES MISES À JOUR D'UN JEU PC (chantier 99, correctif A ; le porteur, 2026-12-06 : « tu as pensé
// comment on peut faire pour installer les mise à jour ? », puis A) : un dossier `updates` dans le dossier de sa
// source. Ce qu'il contient s'exécute dans le préfixe du jeu installé, sans remplacer son installateur — un correctif
// (patch….exe) qui fait passer d'une version à l'autre. Un sous-dossier, pas à côté de l'installateur : le catalogue
// prend le premier programme du dossier pour le jeu, et un patch_….exe passerait avant setup_….exe.
const PCUpdatesDir = "updates"

// PCUpdates — les mises à jour du jeu dont la source est le dossier `dir` : ce qui se lance (pcRuns) dans dir/updates,
// par ordre de nom ; aucune pour une source sans dossier (`dir` vide).
func PCUpdates(dir string) []string {
	updates := []string{}
	if dir == "" {
		return updates
	}
	entries, err := os.ReadDir(filepath.Join(dir, PCUpdatesDir))
	if err != nil {
		return updates
	}
	for _, entry := range entries {
		if !entry.IsDir() && pcRuns(entry.Name()) {
			updates = append(updates, entry.Name())
		}
	}
	sort.Slice(updates, func(i, j int) bool { return strings.ToLower(updates[i]) < strings.ToLower(updates[j]) })

	return updates
}

// PCSource — le dossier de la source d'un jeu PC, là où `path` montre ce qu'elle lance, et ce qu'elle lance, depuis ce dossier. `relPath` : la même chose
// depuis roms/pc, comme le catalogue la nomme. Vides pour une source posée seule dans roms/pc (un .exe, une .iso), qui n'a pas de dossier à elle.
func PCSource(path, relPath string) (dir, program string) {
	folder, program, inFolder := strings.Cut(filepath.ToSlash(relPath), "/")
	if !inFolder {
		return "", ""
	}

	return filepath.Join(strings.TrimSuffix(path, filepath.FromSlash(relPath)), folder), program
}

// UNE INSTALLATION EN PLUSIEURS ÉTAPES (`#1103` ; le porteur, 2026-12-31 : « ça doit être une option qu'on choisit avant l'installation ») : des programmes de
// la source du jeu, lancés l'un après l'autre dans la même installation. Un programme se désigne par son chemin depuis le dossier de la source ; celui d'une
// ISO, comme si elle était un dossier (« Jeu.iso/Redist/vcredist.exe »).

// pcProgramsDepth, pcProgramsMax — jusqu'où les programmes d'une source se cherchent, et combien : un jeu déjà installé range des milliers de fichiers.
const (
	pcProgramsDepth = 4
	pcProgramsMax   = 200
)

// PCPrograms — les programmes de la source d'un jeu PC, le dossier `dir` : ce qui s'y lance (pcRuns), et dans l'ISO qu'elle lance (`program`, PCSource). Les
// moins profonds d'abord, puis par ordre de nom ; aucun pour une source sans dossier.
func PCPrograms(dir, program string) []string {
	programs := []string{}
	if dir == "" {
		return programs
	}
	_ = filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		relative, relErr := filepath.Rel(dir, path)
		if err != nil || relErr != nil || relative == "." {
			return nil //nolint:nilerr
		}
		relative = filepath.ToSlash(relative)
		switch {
		case entry.IsDir() && (strings.HasPrefix(entry.Name(), ".") || strings.Count(relative, "/")+1 >= pcProgramsDepth):
			return fs.SkipDir
		case !entry.IsDir() && pcRuns(entry.Name()):
			programs = append(programs, relative)
		}

		return nil
	})
	programs = append(programs, pcImagePrograms(dir, program)...)
	sort.SliceStable(programs, func(i, j int) bool {
		if one, other := strings.Count(programs[i], "/"), strings.Count(programs[j], "/"); one != other {
			return one < other
		}

		return strings.ToLower(programs[i]) < strings.ToLower(programs[j])
	})

	return programs[:min(len(programs), pcProgramsMax)]
}

// pcImagePrograms — ceux de l'ISO `program` de `dir` ; aucun pour autre chose qu'une ISO, ou une ISO qu'on ne lit pas.
func pcImagePrograms(dir, program string) []string {
	programs := []string{}
	if !strings.EqualFold(filepath.Ext(program), ".iso") {
		return programs
	}
	file, err := os.Open(filepath.Join(dir, filepath.FromSlash(program)))
	if err != nil {
		return programs
	}
	defer file.Close()
	nodes, err := isoTree(file, pcProgramsDepth)
	if err != nil {
		return programs
	}
	for _, node := range nodes {
		if !node.directory && pcRuns(filepath.Base(node.path)) {
			programs = append(programs, program+"/"+node.path)
		}
	}

	return programs
}

// PCFirstSteps — les étapes qu'on propose à qui n'en a pas encore choisi : l'installateur du jeu, puis ses mises à jour (PCUpdates).
func PCFirstSteps(dir, program string) []string {
	first := program
	if found, err := PCProgramOf(filepath.Join(dir, filepath.FromSlash(program))); err == nil && found.InImage != "" {
		first += "/" + found.InImage
	}
	steps := []string{first}
	for _, update := range PCUpdates(dir) {
		steps = append(steps, PCUpdatesDir+"/"+update)
	}

	return steps
}

// pcRuns — un fichier de ce nom se lance-t-il sous Windows, comme une étape ou une mise à jour : un programme (.exe), un paquet d'installation (.msi), un script
// (.bat, .cmd ; le porteur, 2026-12-31) ? C'est run-pc.sh (run_installer) qui sait lancer chacun.
func pcRuns(name string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".exe", ".msi", ".bat", ".cmd":
		return !strings.HasPrefix(name, ".") && !strings.ContainsFunc(name, unicode.IsControl)
	}

	return false
}

// pcInstallerName — un nom d'installateur : setup….exe, install….exe.
func pcInstallerName(name string) bool {
	lower := strings.ToLower(name)

	return strings.HasSuffix(lower, ".exe") && (strings.HasPrefix(lower, "setup") || strings.HasPrefix(lower, "install"))
}

// pcLauncherName — ce qu'une ISO porte à côté du jeu, et qui ne l'est pas : un installateur, un lanceur de CD, une
// désinstallation.
func pcLauncherName(name string) bool {
	lower := strings.ToLower(name)
	for _, prefix := range []string{"setup", "install", "autorun", "unins"} {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}

	return false
}

// pcInstallerSigned — la signature d'un outil d'installation dans ce qui est lu.
func pcInstallerSigned(reader io.Reader) bool {
	head, err := io.ReadAll(reader)
	if err != nil {
		return false
	}
	for _, signature := range pcInstallerSignatures {
		if bytes.Contains(head, signature) {
			return true
		}
	}

	return false
}

// isoNode — un fichier ou un dossier d'une image ISO 9660.
type isoNode struct {
	path         string // depuis la racine, séparé par « / »
	depth        int    // 1 : à la racine
	extent, size int64
	directory    bool
}

// pcImageProgram — le programme d'une ISO de jeu PC.
func pcImageProgram(path string) (PCProgram, error) {
	file, err := os.Open(path)
	if err != nil {
		return PCProgram{}, err
	}
	defer file.Close()
	nodes, err := isoTree(file, 2)
	if err != nil {
		return PCProgram{}, err
	}
	var games, installers []isoNode
	for _, node := range nodes {
		name := filepath.Base(node.path)
		if node.directory || !strings.EqualFold(filepath.Ext(name), ".exe") || strings.HasPrefix(name, ".") || strings.HasPrefix(node.path, ".") {
			continue
		}
		switch {
		case !pcLauncherName(name):
			games = append(games, node)
		case node.depth == 1 && pcInstallerName(name):
			installers = append(installers, node)
		}
	}
	sort.Slice(games, func(i, j int) bool {
		if games[i].depth != games[j].depth {
			return games[i].depth < games[j].depth
		}

		return games[i].path < games[j].path
	})
	sort.Slice(installers, func(i, j int) bool { return installers[i].path < installers[j].path })
	if len(games) > 0 {
		game := games[0]

		return PCProgram{InImage: game.path, Installer: pcInstallerSigned(io.NewSectionReader(file, game.extent*isoSector, min(game.size, pcInstallerScan)))}, nil
	}
	if len(installers) > 0 {
		return PCProgram{InImage: installers[0].path, Installer: true}, nil
	}

	return PCProgram{}, fmt.Errorf("%s holds neither a game nor an installer", filepath.Base(path))
}

// isoTree — les fichiers et dossiers d'une image ISO 9660 jusqu'à `maxDepth`, sous leurs noms longs (Joliet) quand
// elle en a, sinon sous ses noms courts (sans « ;1 »). ErrPCImageUnreadable sans descripteur ISO 9660.
func isoTree(file *os.File, maxDepth int) ([]isoNode, error) {
	var root []byte
	joliet := false
	descriptor := make([]byte, isoSector)
	for sector := int64(16); sector < 16+32; sector++ {
		if _, err := file.ReadAt(descriptor, sector*isoSector); err != nil {
			break
		}
		if string(descriptor[1:6]) != "CD001" || descriptor[0] == 255 {
			break
		}
		escape := string(descriptor[88:91])
		switch {
		case descriptor[0] == 1 && root == nil:
			root = append([]byte(nil), descriptor[156:190]...)
		case descriptor[0] == 2 && (escape == "%/@" || escape == "%/C" || escape == "%/E"):
			root, joliet = append([]byte(nil), descriptor[156:190]...), true
		}
	}
	if root == nil {
		return nil, ErrPCImageUnreadable
	}
	nodes := []isoNode{}
	var walk func(extent, size int64, prefix string, depth int) error
	walk = func(extent, size int64, prefix string, depth int) error {
		records, err := readExtent(file, extent, size)
		if err != nil {
			return err
		}
		for at := 0; at < len(records); {
			length := int(records[at])
			if length == 0 {
				at = (at/isoSector + 1) * isoSector
				continue
			}
			if at+length > len(records) || length < 34 {
				break
			}
			record := records[at : at+length]
			at += length
			nameLength := int(record[32])
			if 33+nameLength > len(record) || (nameLength == 1 && record[33] <= 1) {
				continue // lui-même, son parent
			}
			name := isoName(record[33:33+nameLength], joliet)
			node := isoNode{path: prefix + name, depth: depth, directory: record[25]&2 != 0}
			node.extent, node.size = isoExtent(record)
			nodes = append(nodes, node)
			if node.directory && depth < maxDepth {
				if err := walk(node.extent, node.size, node.path+"/", depth+1); err != nil {
					return err
				}
			}
		}

		return nil
	}
	extent, size := isoExtent(root)
	if err := walk(extent, size, "", 1); err != nil {
		return nil, err
	}

	return nodes, nil
}

// isoName — le nom d'un enregistrement : UCS-2 grand-boutiste sous Joliet, sans sa version (« ;1 ») ni le point d'un
// nom court sans extension.
func isoName(raw []byte, joliet bool) string {
	name := string(raw)
	if joliet {
		units := make([]uint16, len(raw)/2)
		for index := range units {
			units[index] = binary.BigEndian.Uint16(raw[2*index:])
		}
		name = string(utf16.Decode(units))
	}
	name, _, _ = strings.Cut(name, ";")

	return strings.TrimSuffix(name, ".")
}
