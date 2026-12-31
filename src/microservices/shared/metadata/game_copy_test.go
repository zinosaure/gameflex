package metadata

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"

	"gameflex/storage/saves"
)

// copiesOf — une archive à `path`, un fichier vide par nom ; le premier pèse plus que les autres.
func copiesOf(t *testing.T, path string, names ...string) string {
	t.Helper()
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	writer := zip.NewWriter(file)
	for index, name := range names {
		entry, err := writer.Create(name)
		if err == nil && index == 0 {
			_, err = entry.Write([]byte("le plus gros"))
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	return path
}

// UN JEU DÉJÀ JOUÉ GARDE SA COPIE (`#1057`) : la première fois, la meilleure pour la langue du joueur, et retenue ; des sauvegardes
// d'avant viennent de la plus grosse ; une copie partie de l'archive ne se retient plus ; une copie qu'une sauvegarde apporte est la sienne.
func TestAPlayedGameKeepsItsCopy(t *testing.T) {
	const bad, french, american, european = "Jeu (U) [b1].gba", "Jeu (F).gba", "Jeu (U) [!].gba", "Jeu (E) (M5) [!].gba"
	root := t.TempDir()
	archive := copiesOf(t, filepath.Join(root, "Jeu.zip"), bad, french, american, european)
	asked := 0
	game := func() saves.KnownGame {
		asked++

		return saves.KnownGame{Title: "Jeu", ID: "jeu", Path: "gba/Jeu.zip"}
	}
	played := func(tree, language string) string {
		return PlayedCopy(filepath.Join(root, "saves", tree), "gba", "jeu", archive, language, game)
	}
	save := func(tree, path string) {
		full := filepath.Join(root, "saves", tree, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("une partie"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	if got := played("alice", "fr"); got != french {
		t.Errorf("première partie en français : %q, attendu %q", got, french)
	}
	save("alice", "states/gba/jeu_slot1.state")
	if got := played("alice", "en"); got != french || asked != 1 {
		t.Errorf("la même, la page passée en anglais : %q (%d lectures de la bibliothèque), attendu %q et une seule", got, asked, french)
	}
	if got := played("bob", "en"); got != american {
		t.Errorf("première partie en anglais : %q, attendu %q", got, american)
	}
	for _, before := range []string{"states/gba/jeu_slot0.state", "sram/gba/jeu.srm"} {
		save(before[:4], before)
		if got := played(before[:4], "fr"); got != bad {
			t.Errorf("%s, d'avant : %q, attendu la plus grosse, %q", before, got, bad)
		}
	}

	// La copie retenue suit la sauvegarde envoyée d'un autre serveur, et sa restauration.
	tree := filepath.Join(root, "saves", "chloe")
	save("chloe", "sources/ami/states/gba/jeu_slot3.state")
	if err := saves.Remember(filepath.Join(tree, "sources", "ami"), saves.Named{Console: "gba", Save: "jeu", Game: saves.KnownGame{Title: "Jeu", Copy: european}}); err != nil {
		t.Fatal(err)
	}
	if err := saves.RestoreSlot(filepath.Join(root, "saves"), "chloe", "ami", "gba", "jeu", "jeu", 3); err != nil {
		t.Fatal(err)
	}
	if got := played("chloe", "en"); got != european {
		t.Errorf("un état restauré d'un autre serveur : %q, attendu sa copie, %q", got, european)
	}

	// L'archive change : la copie retenue n'y est plus.
	copiesOf(t, archive, bad, american)
	if got := played("alice", "fr"); got != bad {
		t.Errorf("la copie retenue partie de l'archive : %q, attendu %q (elle a des sauvegardes)", got, bad)
	}
	for _, alone := range []string{copiesOf(t, filepath.Join(root, "seul.zip"), american), filepath.Join(root, "Jeu.gba"), filepath.Join(root, "absent.zip")} {
		if got := PlayedCopy(tree, "gba", "seul", alone, "fr", game); got != "" {
			t.Errorf("%s : %q, attendu rien à choisir", filepath.Base(alone), got)
		}
	}
}
