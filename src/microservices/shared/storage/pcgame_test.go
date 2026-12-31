package storage

import (
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"unicode/utf16"
)

// fakePCISO — une image ISO 9660 fabriquée, ses fichiers sous leurs noms courts (ISO 9660), et sous leurs noms longs
// (Joliet) quand `joliet`. Aucune donnée de jeu dans le dépôt.
func fakePCISO(t *testing.T, path string, joliet bool, files map[string][]byte) {
	t.Helper()
	image := make([]byte, 24*isoSector)
	next := 24
	place := func(content []byte) int {
		sector, need := next, max(1, (len(content)+isoSector-1)/isoSector)
		for len(image) < (sector+need)*isoSector {
			image = append(image, make([]byte, isoSector)...)
		}
		copy(image[sector*isoSector:], content)
		next += need

		return sector
	}
	paths := make([]string, 0, len(files))
	for name := range files {
		paths = append(paths, name)
	}
	sort.Strings(paths)
	extents := map[string]int{}
	for _, name := range paths {
		extents[name] = place(files[name])
	}
	var build func(dir string, encode func(name string, file bool) string) int
	build = func(dir string, encode func(name string, file bool) string) int {
		var records [][]byte
		seen := map[string]bool{}
		for _, name := range paths {
			rest, ok := strings.CutPrefix(name, dir)
			if !ok {
				continue
			}
			if child, _, nested := strings.Cut(rest, "/"); nested {
				if !seen[child] {
					seen[child] = true
					records = append(records, isoRecord(encode(child, false), build(dir+child+"/", encode), isoSector, true))
				}
				continue
			}
			records = append(records, isoRecord(encode(rest, true), extents[name], len(files[name]), false))
		}
		sector := place(nil)
		at := sector * isoSector
		at += copy(image[at:], isoRecord("\x00", sector, isoSector, true))
		at += copy(image[at:], isoRecord("\x01", sector, isoSector, true))
		for _, record := range records {
			at += copy(image[at:], record)
		}

		return sector
	}
	short := build("", func(name string, file bool) string {
		if file {
			return strings.ToUpper(name) + ";1"
		}
		return strings.ToUpper(name)
	})
	descriptor := func(sector int, kind byte) []byte {
		block := image[sector*isoSector : (sector+1)*isoSector]
		block[0] = kind
		copy(block[1:], "CD001")

		return block
	}
	copy(descriptor(16, 1)[156:], isoRecord("\x00", short, isoSector, true))
	terminator := 17
	if joliet {
		long := build("", func(name string, file bool) string {
			if file {
				name += ";1"
			}
			units := utf16.Encode([]rune(name))
			raw := make([]byte, 2*len(units))
			for index, unit := range units {
				binary.BigEndian.PutUint16(raw[2*index:], unit)
			}
			return string(raw)
		})
		svd := descriptor(17, 2)
		copy(svd[88:], "%/E")
		copy(svd[156:], isoRecord("\x00", long, isoSector, true))
		terminator = 18
	}
	descriptor(terminator, 255)
	writeFile(t, path, image)
}

// LA SOURCE D'UN JEU PC (chantier 99) : un .exe est un installateur par son nom ou par la signature d'un outil
// d'installation ; sinon il est le jeu.
func TestAPCExecutableIsAnInstallerByItsNameOrItsSignature(t *testing.T) {
	dir := t.TempDir()
	cases := map[string]struct {
		content   string
		installer bool
	}{
		"setup_godot.exe":  {"MZ", true},
		"Install Game.EXE": {"MZ", true},
		"godot.exe":        {"MZ…Inno Setup Setup Data…", true},
		"nsis.exe":         {"MZ…Nullsoft.NSIS…", true},
		"Game.exe":         {"MZ, un jeu", false},
	}
	for name, want := range cases {
		path := filepath.Join(dir, name)
		writeFile(t, path, []byte(want.content))
		program, err := PCProgramOf(path)
		if err != nil || program.Installer != want.installer || program.InImage != "" {
			t.Errorf("%s : %+v, %v ; installateur attendu : %v", name, program, err, want.installer)
		}
	}
}

// UNE ISO SE LIT SANS ÊTRE MONTÉE : le premier exécutable de sa racine, sinon d'un dossier de sa racine, sous son nom
// long (Joliet) ; jamais un installateur ni un lanceur de CD. Sinon l'installateur de sa racine.
func TestAPCImageLaunchesItsGameElseItsInstaller(t *testing.T) {
	dir := t.TempDir()
	game := filepath.Join(dir, "game.iso")
	fakePCISO(t, game, true, map[string][]byte{
		"Setup.exe": []byte("MZ"), "Autorun.exe": []byte("MZ"), "Data/textures.pak": []byte("…"),
		"Game Folder/The Long Game Name.exe": []byte("MZ"), "Game Folder/unins000.exe": []byte("MZ"),
	})
	if program, err := PCProgramOf(game); err != nil || program != (PCProgram{InImage: "Game Folder/The Long Game Name.exe"}) {
		t.Fatalf("le jeu d'un dossier de la racine : %+v, %v", program, err)
	}

	rooted := filepath.Join(dir, "rooted.iso")
	fakePCISO(t, rooted, true, map[string][]byte{"Play.exe": []byte("MZ"), "Bin/Other.exe": []byte("MZ")})
	if program, err := PCProgramOf(rooted); err != nil || program.InImage != "Play.exe" {
		t.Fatalf("la racine d'abord : %+v, %v", program, err)
	}

	setup := filepath.Join(dir, "setup.iso")
	fakePCISO(t, setup, false, map[string][]byte{"Setup.exe": []byte("MZ"), "Data/game.cab": []byte("…")})
	if program, err := PCProgramOf(setup); err != nil || program != (PCProgram{InImage: "SETUP.EXE", Installer: true}) {
		t.Fatalf("l'installateur, sous son nom court sans Joliet : %+v, %v", program, err)
	}

	packed := filepath.Join(dir, "packed.iso")
	fakePCISO(t, packed, true, map[string][]byte{"Game.exe": []byte("MZ…Inno Setup Setup Data…")})
	if program, err := PCProgramOf(packed); err != nil || !program.Installer {
		t.Fatalf("un installateur à sa signature, dans l'ISO : %+v, %v", program, err)
	}

	empty := filepath.Join(dir, "empty.iso")
	fakePCISO(t, empty, true, map[string][]byte{"Readme.txt": []byte("…")})
	if _, err := PCProgramOf(empty); err == nil {
		t.Fatal("une ISO sans jeu ni installateur a rendu un programme")
	}

	udf := filepath.Join(dir, "udf.iso")
	writeFile(t, udf, make([]byte, 40*isoSector))
	if _, err := PCProgramOf(udf); !errors.Is(err, ErrPCImageUnreadable) {
		t.Fatalf("une ISO sans ISO 9660 : %v", err)
	}
}

func TestAPCGameUpdatesAreTheProgramsOfItsUpdatesFolder(t *testing.T) {
	dir := t.TempDir()
	if got := PCUpdates(dir); len(got) != 0 {
		t.Fatalf("no updates folder: %v", got)
	}
	updates := filepath.Join(dir, PCUpdatesDir)
	if err := os.MkdirAll(filepath.Join(updates, "notes"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"patch_1.1_to_1.2.exe", "Patch_1.0_to_1.1.EXE", "readme.txt", ".hidden.exe"} {
		if err := os.WriteFile(filepath.Join(updates, name), []byte("MZ"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got := PCUpdates(dir)
	if strings.Join(got, ",") != "Patch_1.0_to_1.1.EXE,patch_1.1_to_1.2.exe" {
		t.Fatalf("updates = %v", got)
	}
	if got := PCUpdates(""); len(got) != 0 {
		t.Fatalf("a source without a folder has no updates: %v", got)
	}
}

// UNE INSTALLATION EN PLUSIEURS ÉTAPES (`#1103`) : ce que la source d'un jeu PC peut lancer, les moins profonds d'abord — ni un fichier caché, ni ce qui est rangé trop
// loin ; dans une ISO, comme si elle était un dossier. Et les étapes proposées d'abord : l'installateur, puis les mises à jour.
func TestTheProgramsOfAPCSourceCanBeInstallSteps(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "Hades")
	for _, name := range []string{
		"setup.exe", "readme.txt", "data.dat", ".cache/hidden.exe", "updates/patch_1.1.exe", "updates/settings.cmd", "_Redist/PhysX.msi", "_Redist/Install all.BAT",
		"_Redist/vc/2019/vc_redist.exe", "a/b/c/d/deep.exe",
	} {
		writeFile(t, filepath.Join(dir, filepath.FromSlash(name)), []byte("MZ"))
	}
	if got, program := PCSource(filepath.Join(dir, "setup.exe"), "Hades/setup.exe"); got != dir || program != "setup.exe" {
		t.Fatalf("sa source : %q %q", got, program)
	}
	if got := PCPrograms(dir, "setup.exe"); strings.Join(got, "|") !=
		"setup.exe|_Redist/Install all.BAT|_Redist/PhysX.msi|updates/patch_1.1.exe|updates/settings.cmd|_Redist/vc/2019/vc_redist.exe" {
		t.Fatalf("ses programmes : %q", got)
	}
	if got := PCFirstSteps(dir, "setup.exe"); strings.Join(got, " ") != "setup.exe updates/patch_1.1.exe updates/settings.cmd" {
		t.Fatalf("les étapes proposées : %q", got)
	}

	disc := filepath.Join(root, "Disque")
	writeFile(t, filepath.Join(disc, "updates", "patch.exe"), []byte("MZ"))
	fakePCISO(t, filepath.Join(disc, "Jeu.iso"), true, map[string][]byte{"Setup.exe": []byte("MZ"), "Autorun.inf": []byte("…"), "Extra/Bonus.msi": []byte("…"), "Extra/Go.cmd": []byte("…")})
	if got := PCPrograms(disc, "Jeu.iso"); strings.Join(got, " ") != "Jeu.iso/Setup.exe updates/patch.exe Jeu.iso/Extra/Bonus.msi Jeu.iso/Extra/Go.cmd" {
		t.Fatalf("ceux d'une ISO : %q", got)
	}
	if got := PCFirstSteps(disc, "Jeu.iso"); strings.Join(got, " ") != "Jeu.iso/Setup.exe updates/patch.exe" {
		t.Fatalf("les étapes proposées d'une ISO : %q", got)
	}

	// Une source posée seule dans roms/pc n'a pas de dossier à elle.
	alone := filepath.Join(root, "setup_tool.exe")
	writeFile(t, alone, []byte("MZ"))
	if got, program := PCSource(alone, "setup_tool.exe"); got != "" || program != "" || len(PCPrograms(got, program)) != 0 {
		t.Fatalf("une source seule : %q %q", got, program)
	}
}
