package cheats

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestCodeJoinsLines(t *testing.T) {
	cases := map[string]string{
		"SLXPLOVS":                        "SLXPLOVS",
		"05EE:09\n05EF:09\r\n05F0:09\n":   "05EE:09+05EF:09+05F0:09",
		"  8009E538 6300 \n\n 8009E53A+1": "8009E538 6300+8009E53A+1",
		"7E0DBF:63+7E0DC0:63":             "7E0DBF:63+7E0DC0:63",
	}
	for raw, want := range cases {
		got, err := Code(raw)
		if err != nil || got != want {
			t.Errorf("Code(%q) = %q, %v ; attendu %q", raw, got, err, want)
		}
	}
}

func TestCodeRefusesEmptyAndLong(t *testing.T) {
	if _, err := Code(" \n\r\n "); !errors.Is(err, ErrEmpty) {
		t.Errorf("un code vide : %v", err)
	}
	if _, err := Code(strings.Repeat("A", MaxCode)); err != nil {
		t.Errorf("255 octets : %v", err)
	}
	if _, err := Code(strings.Repeat("A\n", 128)); err != nil {
		t.Errorf("128 parties (255 octets) : %v", err)
	}
	if _, err := Code(strings.Repeat("A\n", 129)); !errors.Is(err, ErrTooLong) {
		t.Errorf("129 parties (257 octets) : %v", err)
	}
}

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// Un .cht de libretro-database tel qu'il est publié, abîmé à la main : chaque ligne mal formée est sautée, le reste est
// lu ; cheatN_enable ne compte pas.
func TestParseSkipsMalformedLines(t *testing.T) {
	text := "\uFEFFcheats = 5\r\n\r\n" +
		"cheat0_desc = \"Infinite Lives\"\r\ncheat0_code = \"SLXPLOVS\"\r\ncheat0_enable = true\r\n\r\n" +
		"ceci n'est pas une ligne\n" +
		"cheat1_desc = \"Mémoire\"\ncheat1_handler = \"1\"\ncheat1_address = \"1234\"\n" + // un code « mémoire » : sauté
		"cheatX_code = \"AAAA\"\n" + // un numéro illisible
		"cheat2_desc = \"Trop long\"\ncheat2_code = \"" + strings.Repeat("B", 300) + "\"\n" +
		"cheat3_desc = \"Ligne géante\"\ncheat3_code = \"" + strings.Repeat("C", 2*maxLine) + "\"\n" +
		"cheat4_desc = Sans guillemets\ncheat4_code = 075A:08+075F:07\n"
	got, err := Parse(strings.NewReader(text))
	if err != nil {
		t.Fatal(err)
	}
	want := []Cheat{
		{Code: "SLXPLOVS", Description: "Infinite Lives"},
		{Code: "075A:08+075F:07", Description: "Sans guillemets"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Parse = %+v\nattendu %+v", got, want)
	}
}

// Le dossier d'un jeu : libretro.txt d'abord, puis les autres par ordre de nom ; un code déjà lu est sauté, chacun garde
// son fichier ; un fichier qui n'est pas un .txt ne compte pas.
func TestReadFolderMergesTheFiles(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "zz.txt"), "cheat0_desc = \"Z\"\ncheat0_code = \"ZZZZ\"\n")
	write(t, filepath.Join(dir, "gino.txt"), "cheat0_desc = \"Doublon\"\ncheat0_code = \"SLXPLOVS\"\ncheat1_desc = \"G\"\ncheat1_code = \"GGGG\"\n")
	write(t, filepath.Join(dir, LibretroFile), "cheat0_desc = \"Infinite Lives\"\ncheat0_code = \"SLXPLOVS\"\n")
	write(t, filepath.Join(dir, "notes.md"), "cheat0_code = \"NOPE\"\n")
	write(t, filepath.Join(dir, ".gino.txt.tmp"), "cheat0_code = \"TEMP\"\n")

	got, err := ReadFolder(dir)
	if err != nil {
		t.Fatal(err)
	}
	want := []Cheat{
		{Code: "SLXPLOVS", Description: "Infinite Lives", Origin: LibretroFile},
		{Code: "GGGG", Description: "G", Origin: "gino.txt"},
		{Code: "ZZZZ", Description: "Z", Origin: "zz.txt"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ReadFolder = %+v\nattendu %+v", got, want)
	}
	if !Downloaded(dir) {
		t.Error("libretro.txt est là")
	}
	if list, err := ReadFolder(filepath.Join(dir, "absent")); err != nil || list != nil {
		t.Errorf("un dossier absent : %v, %v", list, err)
	}
}

// Save : un code ajouté va au fichier du compte ; un code d'un autre fichier ne se retire pas ; l'activation reste au
// compte, et un autre compte voit tout éteint.
func TestSaveKeepsEachThingInItsPlace(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "cheats", "nes", "crc-3337EC46")
	write(t, filepath.Join(dir, LibretroFile), "cheat0_desc = \"Infinite Lives\"\ncheat0_code = \"SLXPLOVS\"\n")
	claude := ActivationFile(filepath.Join(root, "saves"), "claude", "nes", "crc-3337EC46")
	gino := ActivationFile(filepath.Join(root, "saves"), "gino", "nes", "crc-3337EC46")

	list, err := Load(dir, claude, "claude")
	if err != nil || len(list) != 1 || list[0].Enabled {
		t.Fatalf("au départ, un code éteint : %+v, %v", list, err)
	}

	// claude allume le code de libretro et ajoute le sien, en deux lignes.
	list[0].Enabled = true
	list = append(list, Cheat{Code: "075A:08\n075F:07", Enabled: true, Description: "Monde 8"})
	got, err := Save(dir, claude, "claude", list)
	if err != nil {
		t.Fatal(err)
	}
	want := []Cheat{
		{Code: "SLXPLOVS", Enabled: true, Description: "Infinite Lives", Origin: LibretroFile},
		{Code: "075A:08+075F:07", Enabled: true, Description: "Monde 8", Origin: "claude.txt", Mine: true},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Save = %+v\nattendu %+v", got, want)
	}
	if data, _ := os.ReadFile(filepath.Join(dir, "claude.txt")); !strings.Contains(string(data), `cheat0_code = "075A:08+075F:07"`) || strings.Contains(string(data), "enable") {
		t.Errorf("claude.txt :\n%s", data)
	}

	// gino voit les deux codes, éteints.
	other, err := Load(dir, gino, "gino")
	if err != nil || len(other) != 2 || other[0].Enabled || other[1].Enabled || other[1].Mine {
		t.Errorf("gino : %+v, %v", other, err)
	}

	// claude retire tout de sa liste : son code part, celui de libretro reste, éteint.
	got, err = Save(dir, claude, "claude", nil)
	if err != nil || len(got) != 1 || got[0].Origin != LibretroFile || got[0].Enabled {
		t.Errorf("tout retiré : %+v, %v", got, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "claude.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("claude.txt devrait être retiré : %v", err)
	}
	if _, err := os.Stat(claude); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("rien d'allumé : le fichier du compte devrait être retiré : %v", err)
	}

	// Un code trop long refuse toute la liste, avant toute écriture.
	if _, err := Save(dir, claude, "claude", []Cheat{{Code: strings.Repeat("A", 300)}}); !errors.Is(err, ErrTooLong) {
		t.Errorf("un code trop long : %v", err)
	}
}

func TestAddAndRemoveOutsideAGame(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "cheats", "snes", "crc-B19ED489")
	write(t, filepath.Join(dir, LibretroFile), "cheat0_desc = \"Infinite Lives\"\ncheat0_code = \"7E0DBF:63\"\n")
	write(t, filepath.Join(dir, "gino.txt"), "cheat0_desc = \"Gino\"\ncheat0_code = \"7E0000:01\"\n")
	claude := ActivationFile(filepath.Join(root, "saves"), "claude", "snes", "crc-B19ED489")
	if err := WriteActivation(claude, []string{"7E0DBF:63"}); err != nil {
		t.Fatal(err)
	}

	// Ajouté d'ici : au fichier du compte (les fichiers se lisent par ordre de nom), éteint ; ce qu'il avait allumé reste allumé.
	got, err := Add(dir, claude, "claude", "7E0DC0:63\n7E0DC1:63", "Monde 5")
	if err != nil {
		t.Fatal(err)
	}
	want := []Cheat{
		{Code: "7E0DBF:63", Enabled: true, Description: "Infinite Lives", Origin: LibretroFile},
		{Code: "7E0DC0:63+7E0DC1:63", Description: "Monde 5", Origin: "claude.txt", Mine: true},
		{Code: "7E0000:01", Description: "Gino", Origin: "gino.txt"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Add = %+v\nattendu %+v", got, want)
	}

	// Un code déjà dans la liste, de n'importe quel fichier, n'y entre pas deux fois ; rien n'est écrit.
	for _, code := range []string{"7E0DBF:63", "7E0000:01", "7E0DC0:63+7E0DC1:63"} {
		if list, err := Add(dir, claude, "claude", code, "encore"); !errors.Is(err, ErrExists) || len(list) != 3 {
			t.Errorf("Add(%q) : %d codes, %v", code, len(list), err)
		}
	}
	if _, err := Add(dir, claude, "claude", " \n", ""); !errors.Is(err, ErrEmpty) {
		t.Errorf("un code vide : %v", err)
	}

	// Un code de la base ou d'un autre compte ne se retire pas d'ici.
	for _, code := range []string{"7E0DBF:63", "7E0000:01", "AAAA"} {
		if _, err := Remove(dir, claude, "claude", code); !errors.Is(err, ErrNotYours) {
			t.Errorf("Remove(%q) : %v", code, err)
		}
	}
	// Le sien part, et son fichier avec lui ; l'activation de la base reste.
	got, err = Remove(dir, claude, "claude", "7E0DC0:63+7E0DC1:63")
	if err != nil || len(got) != 2 || !got[0].Enabled {
		t.Fatalf("Remove : %+v, %v", got, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "claude.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("claude.txt devrait être retiré : %v", err)
	}
	if on, _ := ReadActivation(claude); !on["7E0DBF:63"] || len(on) != 1 {
		t.Errorf("activation : %v", on)
	}
}

func TestOwnFileNeverTakesLibretroTxt(t *testing.T) {
	if got := OwnFile("libretro"); got == LibretroFile {
		t.Errorf("OwnFile(libretro) = %q", got)
	}
	if got := OwnFile("gino"); got != "gino.txt" {
		t.Errorf("OwnFile(gino) = %q", got)
	}
}

func TestInertCores(t *testing.T) {
	for _, core := range []string{"flycast", "dolphin"} {
		if !Inert(core) {
			t.Errorf("%s devrait être sans codes de triche", core)
		}
	}
	for _, core := range []string{"fceumm", "snes9x", "mgba", "pcsx_rearmed", "genesis_plus_gx"} {
		if Inert(core) {
			t.Errorf("%s applique ses codes", core)
		}
	}
}
