package foldersize

import (
	"os"
	"path/filepath"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"gameflex/storage/lastknown"
)

func write(t *testing.T, path string, bytes int) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, make([]byte, bytes), 0o644); err != nil {
		t.Fatal(err)
	}
}

func seen(t *testing.T, paths ...string) []Folder {
	t.Helper()
	folders := []Folder{}
	for _, path := range paths {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		folders = append(folders, Folder{Path: path, Stamp: info.ModTime()})
	}

	return folders
}

// counted — Tree, et combien de fois on a pesé.
func counted(times *atomic.Int64) func(string) int64 {
	return func(dir string) int64 {
		times.Add(1)

		return Tree(dir)
	}
}

func TestTreeCountsEverythingButTheHidden(t *testing.T) {
	game := filepath.Join(t.TempDir(), ".jeu")
	write(t, filepath.Join(game, "eboot.bin"), 100)
	write(t, filepath.Join(game, "Media", "Modules", "level0"), 4000)
	write(t, filepath.Join(game, ".cache", "gros"), 9999)
	write(t, filepath.Join(game, "Media", ".DS_Store"), 9999)
	if got := Tree(game); got != 4100 {
		t.Fatalf("%d octets, 4100 attendus", got)
	}
	if got := Tree(filepath.Join(game, "absent")); got != 0 {
		t.Fatalf("un dossier absent pèse %d", got)
	}
}

func TestAFolderIsWeighedOnceUntilItMoves(t *testing.T) {
	book, times := &Book{}, atomic.Int64{}
	game := filepath.Join(t.TempDir(), "Astro Bot")
	write(t, filepath.Join(game, "eboot.bin"), 100)
	for range 3 {
		if got := book.Of("ps5", seen(t, game), counted(&times))[game]; got != 100 {
			t.Fatalf("%d octets", got)
		}
	}
	if times.Load() != 1 {
		t.Fatalf("pesé %d fois", times.Load())
	}

	write(t, filepath.Join(game, "Media", "level0"), 50)
	if err := os.Chtimes(game, time.Now(), time.Now().Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got := book.Of("ps5", seen(t, game), counted(&times))[game]; got != 150 {
		t.Fatalf("le dossier a bougé : %d octets", got)
	}

	// Réécrit sur place, sa date n'a pas bougé : il faut le demander.
	write(t, filepath.Join(game, "Media", "level0"), 500)
	if got := book.Of("ps5", seen(t, game), counted(&times))[game]; got != 150 {
		t.Fatalf("sans qu'on le demande : %d octets", got)
	}
	book.Again(game)
	if got := book.Of("ps5", seen(t, game), counted(&times))[game]; got != 600 {
		t.Fatalf("demandé : %d octets", got)
	}
}

// UN DISQUE LENT NE RETIENT PAS LA LISTE : elle part avec ce qu'on sait, une seconde au plus pour toutes les consoles
// ensemble, et chaque console est dite une fois, quand ses tailles sont là.
func TestASlowDiskDoesNotHoldTheList(t *testing.T) {
	told := make(chan string, 8)
	book := &Book{}
	book.Open(filepath.Join(t.TempDir(), "sizes.json"), func(consoleID string) { told <- consoleID })
	gate := make(chan struct{})
	slow := func(string) int64 {
		<-gate

		return 7
	}
	started := time.Now()
	for _, consoleID := range []string{"ps5", "ps4", "pc"} {
		folders := []Folder{{Path: "/disque/" + consoleID + "/un"}, {Path: "/disque/" + consoleID + "/deux"}}
		for path, size := range book.Of(consoleID, folders, slow) {
			if size != 0 {
				t.Fatalf("%s : %d octets, pas encore pesé", path, size)
			}
		}
	}
	if waited := time.Since(started); waited > 2*lastknown.Patience {
		t.Fatalf("trois listes ont attendu %v", waited)
	}
	close(gate)
	said := []string{}
	for range 3 {
		select {
		case consoleID := <-told:
			said = append(said, consoleID)
		case <-time.After(5 * time.Second):
			t.Fatalf("seules %v ont été dites", said)
		}
	}
	slices.Sort(said)
	if !slices.Equal(said, []string{"pc", "ps4", "ps5"}) {
		t.Fatalf("dites : %v", said)
	}
	if got := book.Of("pc", []Folder{{Path: "/disque/pc/deux"}}, slow)["/disque/pc/deux"]; got != 7 {
		t.Fatalf("pesé entre-temps : %d", got)
	}
	select {
	case again := <-told:
		t.Fatalf("%s dit deux fois", again)
	case <-time.After(50 * time.Millisecond):
	}
}

// La liste a attendu ses tailles et les a : il n'y a personne à prévenir.
func TestSizesInTimeAreNotTold(t *testing.T) {
	told := make(chan string, 1)
	book := &Book{}
	book.Open(filepath.Join(t.TempDir(), "sizes.json"), func(consoleID string) { told <- consoleID })
	game := filepath.Join(t.TempDir(), "Astro Bot")
	write(t, filepath.Join(game, "eboot.bin"), 100)
	book.Of("ps5", seen(t, game), Tree)
	select {
	case <-told:
		t.Fatal("prévenu pour rien")
	case <-time.After(50 * time.Millisecond):
	}
}

// UN REDÉMARRAGE NE RELIT PAS LES DISQUES ; un dossier parti s'oublie, celui d'un disque débranché reste.
func TestSizesOutliveARestart(t *testing.T) {
	root, times := t.TempDir(), atomic.Int64{}
	file := filepath.Join(root, "cache", "sizes.json")
	here, gone, away := filepath.Join(root, "ps5", "Ici"), filepath.Join(root, "ps5", "Parti"), filepath.Join(root, "disque", "Débranché")
	for _, game := range []string{here, gone, away} {
		write(t, filepath.Join(game, "eboot.bin"), 10)
	}
	first := &Book{}
	first.Open(file, nil)
	stamps := seen(t, here, gone, away)
	first.Of("ps5", stamps, counted(&times))
	if err := os.RemoveAll(gone); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(filepath.Dir(away)); err != nil {
		t.Fatal(err)
	}
	first.Again(here)
	first.Of("ps5", stamps[:1], counted(&times))
	waitFile(t, file, 2)

	again := &Book{}
	again.Open(file, nil)
	before := times.Load()
	sizes := again.Of("ps5", stamps, counted(&times))
	if sizes[here] != 10 || sizes[away] != 10 || sizes[gone] != 0 {
		t.Fatalf("après le redémarrage : %v", sizes)
	}
	if weighed := times.Load() - before; weighed != 1 {
		t.Fatalf("%d dossiers pesés de nouveau, un seul attendu (le parti)", weighed)
	}
}

// waitFile — le fichier garde `want` tailles : il s'écrit après la dernière pesée, à part.
func waitFile(t *testing.T, file string, want int) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		book := &Book{}
		book.Open(file, nil)
		if len(book.known) == want {
			return
		}
	}
	t.Fatalf("%s ne garde pas %d tailles", file, want)
}
