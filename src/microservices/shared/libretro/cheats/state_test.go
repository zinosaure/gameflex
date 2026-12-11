package cheats

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// L'ÉTAT D'UN DOSSIER : les fichiers dans l'ordre de la lecture (libretro.txt d'abord), chaque code compté une fois, un
// fichier sans code neuf à zéro ; un dossier absent n'a rien, sans erreur.
func TestReadStateCountsEachCodeOnce(t *testing.T) {
	dir := t.TempDir()
	if state, err := ReadState(filepath.Join(dir, "absent"), true); err != nil || state.Downloaded || state.Count != 0 || state.Files == nil {
		t.Fatalf("un dossier absent : %+v, %v", state, err)
	}
	for name, text := range map[string]string{
		LibretroFile: "cheat0_desc = \"A\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"B\"\ncheat1_code = \"BBBB\"\n",
		"gino.txt":   "cheat0_desc = \"Doublon\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"G\"\ncheat1_code = \"GGGG\"\n",
		// Un serveur fédéré dont tous les codes sont déjà ailleurs : son fichier est là, à zéro.
		"server-3.txt": "cheat0_desc = \"Doublon\"\ncheat0_code = \"BBBB\"\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	state, err := ReadState(dir, false)
	want := State{Supported: false, Downloaded: true, Libretro: 2, Count: 3, Files: []StateFile{{LibretroFile, 2}, {"gino.txt", 1}, {"server-3.txt", 0}}}
	if err != nil || !reflect.DeepEqual(state, want) {
		t.Fatalf("got %+v, %v ; want %+v", state, err, want)
	}
}

// LE TÉLÉCHARGEMENT RÉUNIT LES FICHIERS D'UNE VERSION : un code déjà lu dans un fichier précédent est sauté, une ligne
// mal formée aussi.
func TestMergeSkipsRepeatedCodes(t *testing.T) {
	got := Merge([][]byte{
		[]byte("cheat0_desc = \"Vies\"\ncheat0_code = \"AAAA\"\nn'importe quoi\n"),
		[]byte("cheat0_desc = \"Vies (Game Genie)\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"Temps\"\ncheat1_code = \"BBBB\"\n"),
	})
	want := []Cheat{{Code: "AAAA", Description: "Vies"}, {Code: "BBBB", Description: "Temps"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v ; want %+v", got, want)
	}
}

// UN ÉMULATEUR QUI APPLIQUE LES CODES : une console rétro, le cœur choisi ou celui de la console par défaut, jamais un
// cœur inerte ni une console streamex.
func TestSupported(t *testing.T) {
	for _, cas := range []struct {
		console, core string
		want          bool
	}{
		{"snes", "", true},
		{"snes", "snes9x", true},
		{"dreamcast", "", false},
		{"nes", "flycast", false},
		{"ps5", "", false},
		{"inconnue", "", false},
	} {
		if got := Supported(cas.console, cas.core); got != cas.want {
			t.Errorf("Supported(%q, %q) = %v ; attendu %v", cas.console, cas.core, got, cas.want)
		}
	}
}
