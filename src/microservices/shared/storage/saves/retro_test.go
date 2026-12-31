package saves

import (
	"archive/zip"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

const game = "944f9b7b-441d-58ca-a06c-dd2693a73090"

// played — un rangement où chaque console a ce que son cœur écrit vraiment (relevé par tools/recette/cores.sh et sur la dev).
func played(t *testing.T, tree string, when time.Time) {
	t.Helper()
	banner := append([]byte("WIBN"), make([]byte, 0x5c)...)
	for index, letter := range "New Super Mario Bros. Wii" {
		banner[0x21+2*index] = byte(letter)
	}
	for path, content := range map[string][]byte{
		"sram/snes/" + game + ".srm":                                           []byte("pile"),
		"sram/ps1/" + game + ".srm":                                            []byte("carte"),
		"cores/desmume/Final Fantasy IV (Europe) (En,Fr,De,Es,It).dsv":         []byte("ds"),
		"cores/pcsx2/Tekken 5.ps2":                                             []byte("ps2"),
		"cores/flycast/MK-5111750.A1.bin":                                      []byte("vmu"),
		"cores/flycast/MK-5111750.B1.bin":                                      []byte("vmu 2"),
		"cores/yabause/Langrisser III (English v0.7.1).srm":                    []byte("saturn"),
		"cores/ppsspp/PSP/SAVEDATA/ULES01045DATA0/SAVE.BIN":                    []byte("psp"),
		"cores/ppsspp/PSP/SAVEDATA/ULES01045DATA1/SAVE.BIN":                    []byte("psp 2"),
		"cores/dolphin/User/GC/EUR/Card A/01-GM4P-MarioKart Double Dash!!.gci": []byte("gci"),
		"cores/dolphin/User/Wii/title/00010000/534d4e50/data/banner.bin":       banner,
		"cores/dolphin/User/Wii/title/00010000/534d4e50/data/wiimj2d.sav":      []byte("wii"),
		// Ce qui n'est à aucun jeu.
		"cores/pcsx_rearmed/pcsx-card2.mcd":                         []byte("la seconde carte"),
		"cores/dolphin/User/Wii/title/00000001/00000002/data/a.dat": []byte("le menu de la Wii"),
		"cores/dolphin/User/GC/SRAM.raw":                            []byte("l'horloge"),
		"states/snes/" + game + "_slot1.state":                      []byte("un état"),
	} {
		full := filepath.Join(tree, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, content, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(full, when, when); err != nil {
			t.Fatal(err)
		}
	}
}

// CE QUE LES JEUX RÉTRO SAUVEGARDENT EUX-MÊMES, un par jeu, avec ce que la sauvegarde dit de lui ; rien de ce qui n'est à aucun jeu.
func TestTheOwnSavesOfRetroGames(t *testing.T) {
	tree := filepath.Join(t.TempDir(), "alice")
	played(t, tree, time.Now())

	got := map[string]string{}
	for _, save := range Games(tree) {
		if (save.Reference != "") != (save.ID == game) {
			t.Errorf("%s/%s : référence %q", save.Console, save.ID, save.Reference)
		}
		got[save.Console+"/"+save.ID] = save.Title
	}
	want := map[string]string{
		"snes/" + game: "", "ps1/" + game: "", "nds/Final Fantasy IV (Europe) (En,Fr,De,Es,It)": "", "ps2/Tekken 5": "", "dreamcast/MK-5111750": "",
		"saturn/Langrisser III (English v0.7.1)": "", "psp/ULES01045": "", "gc/GM4P": "MarioKart Double Dash!!", "wii/SMNP": "New Super Mario Bros. Wii",
	}
	for key, title := range want {
		if found, here := got[key]; !here || found != title {
			t.Errorf("%s : %q (là : %v), attendu %q", key, found, here, title)
		}
	}
	if len(got) != len(want) {
		t.Errorf("%d sauvegardes, attendu %d : %v", len(got), len(want), got)
	}
}

// LES MÊMES GESTES QUE POUR UNE CONSOLE RÉCENTE : un backup, une partie qui l'abîme, la restauration (l'abîmée passe dans les backups), un
// envoi qui ne dépose que là, et la suppression, qui laisse les états et les autres jeux.
func TestAnOwnSaveIsCopiedLikeAnyOther(t *testing.T) {
	root := t.TempDir()
	tree := filepath.Join(root, "alice")
	played(t, tree, time.Now().Add(-time.Hour))
	card := filepath.Join(tree, "cores", "flycast", "MK-5111750.A1.bin")
	read := func(path string) string {
		content, _ := os.ReadFile(path)

		return string(content)
	}

	for _, save := range []struct{ console, id string }{{"snes", game}, {"dreamcast", "MK-5111750"}, {"psp", "ULES01045"}, {"gc", "GM4P"}} {
		if err := Backup(root, "alice", save.console, save.id); err != nil {
			t.Fatalf("backup de %s/%s : %v", save.console, save.id, err)
		}
		if local, _ := Tree(root, "alice", Local); !Has(local, save.console, save.id) {
			t.Fatalf("%s/%s n'est pas dans les backups", save.console, save.id)
		}
	}
	if err := os.WriteFile(card, []byte("abîmée"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Restore(root, "alice", Local, "dreamcast", "MK-5111750"); err != nil {
		t.Fatal(err)
	}
	if local, _ := Tree(root, "alice", Local); read(card) != "vmu" || read(filepath.Join(local, "cores", "flycast", "MK-5111750.A1.bin")) != "abîmée" {
		t.Errorf("restaurée : %q ; dans les backups : %q", read(card), read(filepath.Join(local, "cores", "flycast", "MK-5111750.A1.bin")))
	}

	// L'envoi : l'archive de l'un, reçue dans la copie d'un autre.
	archive := filepath.Join(root, "envoi.zip")
	file, err := os.Create(archive)
	if err != nil {
		t.Fatal(err)
	}
	if err := WriteArchive(file, tree, "psp", "ULES01045"); err != nil || file.Close() != nil {
		t.Fatal(err)
	}
	copy, _ := Tree(root, "bob", "ami")
	if err := Receive(archive, copy, "psp", "ULES01045", nil); err != nil || !Has(copy, "psp", "ULES01045") {
		t.Errorf("reçue : %v", err)
	}
	foreign := filepath.Join(root, "ailleurs.zip")
	file, _ = os.Create(foreign)
	writer := zip.NewWriter(file)
	entry, _ := writer.Create("cores/ppsspp/PSP/SAVEDATA/ULES99999DATA0/SAVE.BIN")
	_, _ = entry.Write([]byte("un autre jeu"))
	_ = writer.Close()
	_ = file.Close()
	if err := Receive(foreign, copy, "psp", "ULES01045", nil); !errors.Is(err, ErrForeignEntry) {
		t.Errorf("une archive qui dépose chez un autre jeu : %v", err)
	}

	if err := Remove(tree, "snes", game); err != nil || Has(tree, "snes", game) || !HasSlot(tree, "snes", game, 1) || !Has(tree, "ps1", game) {
		t.Errorf("supprimée : %v ; elle seule part", err)
	}
}

// CE QU'UNE PARTIE VIENT D'ÉCRIRE EST LA SAUVEGARDE DE SON JEU, et reste la sienne ensuite.
func TestWhatAGameJustWroteIsItsOwn(t *testing.T) {
	tree := filepath.Join(t.TempDir(), "alice")
	played(t, tree, time.Now().Add(-48*time.Hour))
	if _, exists := OwnSave(tree, "gc", game); exists {
		t.Fatal("une sauvegarde d'avant n'est encore à personne")
	}
	started := time.Now().Add(-time.Minute)
	card := filepath.Join(tree, "cores", "dolphin", "User", "GC", "EUR", "Card A", "01-GZLP-gczelda.gci")
	if err := os.WriteFile(card, []byte("zelda"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := NameWritten(tree, "gc", started, KnownGame{Title: "The Wind Waker", ID: game}); err != nil {
		t.Fatal(err)
	}
	own, exists := OwnSave(tree, "gc", game)
	if !exists || own.ID != "GZLP" {
		t.Fatalf("la sauvegarde du jeu est %q (%v), attendu GZLP", own.ID, exists)
	}
	if kart, _ := Known(tree)("gc", "GM4P"); kart.Title != "" {
		t.Errorf("celle d'un autre jeu a pris son nom : %q", kart.Title)
	}
	if own, exists := OwnSave(tree, "snes", game); !exists || own.ID != game {
		t.Errorf("la pile d'une cartouche se range sous son jeu : %q, %v", own.ID, exists)
	}
	if slices.Contains(Consoles(), "gc") || !Supported("gc") || !Retro("gc") || Retro("ps5") {
		t.Error("le rétro se copie, sans être une console récente")
	}
}
