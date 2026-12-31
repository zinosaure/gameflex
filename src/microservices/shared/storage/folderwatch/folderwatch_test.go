package folderwatch

import (
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sync"
	"syscall"
	"testing"
	"time"
)

// Des délais d'essai.
const (
	quiet   = 150 * time.Millisecond
	stalled = 700 * time.Millisecond
)

// posedLog — ce qu'un Watcher annonce, dans l'ordre.
type posedLog struct {
	mu   sync.Mutex
	list []string
	// names — les entrées annoncées avec elles.
	names []string
}

func (log *posedLog) add(section string, entries map[string][]string) {
	log.mu.Lock()
	defer log.mu.Unlock()
	for _, consoleID := range slices.Sorted(maps.Keys(entries)) {
		log.list = append(log.list, filepath.Base(section)+"/"+consoleID)
		for _, name := range entries[consoleID] {
			log.names = append(log.names, consoleID+"/"+name)
		}
	}
}

// take rend ce qui a été annoncé, et l'oublie.
func (log *posedLog) take() []string {
	log.mu.Lock()
	defer log.mu.Unlock()
	list := log.list
	log.list = nil

	return list
}

// named — les entrées annoncées depuis la dernière fois.
func (log *posedLog) named(t *testing.T, want ...string) {
	t.Helper()
	log.mu.Lock()
	defer log.mu.Unlock()
	if !reflect.DeepEqual(log.names, want) {
		t.Fatalf("les entrées annoncées : %v, attendu : %v", log.names, want)
	}
	log.names = nil
}

func (log *posedLog) wait(t *testing.T, want ...string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	got := []string{}
	for time.Now().Before(deadline) {
		got = append(got, log.take()...)
		if reflect.DeepEqual(got, want) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("annoncé : %v, attendu : %v", got, want)
}

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// follow — un Watcher sur `roms/` et `bios/` d'un dossier neuf.
func follow(t *testing.T, consoleIDs ...string) (roms string, log *posedLog) {
	t.Helper()
	root := t.TempDir()
	for _, consoleID := range consoleIDs {
		if err := os.MkdirAll(filepath.Join(root, "roms", consoleID), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	log = &posedLog{}
	watcher, err := start(log.add, quiet, stalled)
	if err != nil {
		t.Skip("inotify indisponible ici : ", err)
	}
	t.Cleanup(watcher.Close)
	watcher.Follow(filepath.Join(root, "roms"), filepath.Join(root, "bios"))
	time.Sleep(50 * time.Millisecond)

	return filepath.Join(root, "roms"), log
}

func TestAGameDroppedIsAnnouncedOnceItIsWhole(t *testing.T) {
	roms, log := follow(t, "nes")
	path := filepath.Join(roms, "nes", "Jeu.nes")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	// La copie attend, plus longtemps que le silence qui dit qu'une entrée est posée : elle n'est pas finie.
	_, _ = file.WriteString("un")
	time.Sleep(2 * quiet)
	if got := log.take(); len(got) != 0 {
		t.Fatalf("annoncé pendant la copie : %v", got)
	}
	if !Arriving(path) {
		t.Fatal("le jeu qui se copie doit être en train d'arriver")
	}
	_, _ = file.WriteString("deux")
	_ = file.Close()
	log.wait(t, "roms/nes")
	log.named(t, "nes/Jeu.nes")
	if Arriving(path) {
		t.Fatal("le jeu posé n'arrive plus")
	}
}

func TestAnotherGameDoesNotWaitForTheOneBeingCopied(t *testing.T) {
	roms, log := follow(t, "nes")
	big, err := os.Create(filepath.Join(roms, "nes", "Gros.nes"))
	if err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(roms, "nes", "Petit.nes"), "petit")
	log.wait(t, "roms/nes")
	if !Arriving(big.Name()) || Arriving(filepath.Join(roms, "nes", "Petit.nes")) {
		t.Fatal("seul le gros jeu arrive encore")
	}
	_ = big.Close()
	log.wait(t, "roms/nes")
}

func TestAFolderGameIsFollowedToItsDeepestFile(t *testing.T) {
	roms, log := follow(t, "ps3")
	game := filepath.Join(roms, "ps3", "Jeu [BLES00000]")
	write(t, filepath.Join(game, "PS3_GAME", "PARAM.SFO"), "sfo")
	deep, err := os.Create(filepath.Join(game, "PS3_GAME", "USRDIR.bin"))
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(quiet / 3)
	_, _ = deep.WriteString("des octets")
	time.Sleep(2 * quiet)
	if got := log.take(); len(got) != 0 || !Arriving(game) {
		t.Fatalf("annoncé pendant la copie : %v", got)
	}
	_ = deep.Close()
	log.wait(t, "roms/ps3")
	log.named(t, "ps3/Jeu [BLES00000]")

	// Un fichier de plus dans un jeu déjà là : il s'annonce, sans que le jeu disparaisse entre-temps.
	more, err := os.Create(filepath.Join(game, "extra.bin"))
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(quiet / 2)
	if Arriving(game) {
		t.Fatal("un jeu déjà là reste dans la liste")
	}
	_ = more.Close()
	log.wait(t, "roms/ps3")
}

func TestRemovedRenamedAndLinkedGames(t *testing.T) {
	roms, log := follow(t, "nes", "snes")
	first, second := filepath.Join(roms, "nes", "Un.nes"), filepath.Join(roms, "nes", "Deux.nes")
	write(t, first, "un")
	log.wait(t, "roms/nes")
	if err := os.Rename(first, second); err != nil {
		t.Fatal(err)
	}
	log.wait(t, "roms/nes")
	// Un lien n'est jamais ouvert en écriture : il n'attend pas une fermeture.
	if err := os.Link(second, filepath.Join(roms, "snes", "Lien.sfc")); err != nil {
		t.Fatal(err)
	}
	log.wait(t, "roms/snes")
	if err := os.Remove(second); err != nil {
		t.Fatal(err)
	}
	log.wait(t, "roms/nes")
}

func TestAConsoleFolderThatComesOrGoes(t *testing.T) {
	roms, log := follow(t)
	write(t, filepath.Join(roms, "gba", "Jeu.gba"), "gba")
	// La section elle-même n'existait pas : elle se suit dès qu'elle est là.
	if got := log.take(); len(got) != 0 {
		t.Fatalf("annoncé : %v", got)
	}
	watcher, err := start(log.add, quiet, stalled)
	if err != nil {
		t.Skip(err)
	}
	defer watcher.Close()
	watcher.Follow(roms)
	time.Sleep(50 * time.Millisecond)
	write(t, filepath.Join(roms, "psp", "Jeu.iso"), "psp")
	log.wait(t, "roms/psp")
	write(t, filepath.Join(roms, "psp", "Autre.iso"), "psp")
	log.wait(t, "roms/psp")
	if err := os.RemoveAll(filepath.Join(roms, "psp")); err != nil {
		t.Fatal(err)
	}
	// Ses jeux partent, puis elle : une annonce, ou deux.
	time.Sleep(5 * quiet)
	if got := log.take(); len(got) == 0 || len(got) > 2 || got[0] != "roms/psp" {
		t.Fatalf("annoncé : %v", got)
	}
	// Un dossier entier déplacé là (un autre disque de la même machine).
	outside := filepath.Join(t.TempDir(), "n64")
	write(t, filepath.Join(outside, "Jeu.z64"), "n64")
	if err := os.Rename(outside, filepath.Join(roms, "n64")); err != nil {
		t.Skip("un autre système de fichiers : ", err)
	}
	log.wait(t, "roms/n64")
}

func TestHiddenFilesAndLooseFilesSayNothing(t *testing.T) {
	roms, log := follow(t, "nes")
	write(t, filepath.Join(roms, "nes", ".Jeu.nes.part"), "en cours")
	write(t, filepath.Join(roms, "lisez-moi.txt"), "rien")
	if err := os.MkdirAll(filepath.Join(roms, ".corbeille", "nes"), 0o755); err != nil {
		t.Fatal(err)
	}
	time.Sleep(3 * quiet)
	if got := log.take(); len(got) != 0 {
		t.Fatalf("annoncé : %v", got)
	}
	// Le fichier de travail prend son nom : le jeu est entier d'emblée.
	if err := os.Rename(filepath.Join(roms, "nes", ".Jeu.nes.part"), filepath.Join(roms, "nes", "Jeu.nes")); err != nil {
		t.Fatal(err)
	}
	log.wait(t, "roms/nes")
}

func TestAStalledCopyEndsUpAnnounced(t *testing.T) {
	roms, log := follow(t, "nes")
	file, err := os.Create(filepath.Join(roms, "nes", "Jeu.nes"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	time.Sleep(stalled / 2)
	if got := log.take(); len(got) != 0 {
		t.Fatalf("annoncé trop tôt : %v", got)
	}
	log.wait(t, "roms/nes")
}

func TestLostEventsAnnounceEveryConsole(t *testing.T) {
	roms := t.TempDir()
	for _, consoleID := range []string{"nes", "snes"} {
		write(t, filepath.Join(roms, consoleID, "Jeu.zip"), consoleID)
	}
	log := &posedLog{}
	watcher, err := start(log.add, quiet, stalled)
	if err != nil {
		t.Skip(err)
	}
	defer watcher.Close()
	watcher.Follow(roms)
	time.Sleep(50 * time.Millisecond)
	// Ce que le système dit quand il en a trop perdu ; un évènement de plus fait tourner la boucle.
	watcher.take(event{handle: -1, mask: syscall.IN_Q_OVERFLOW})
	write(t, filepath.Join(roms, "nes", "Autre.zip"), "nes")
	log.wait(t, filepath.Base(roms)+"/nes", filepath.Base(roms)+"/snes")
	log.mu.Lock()
	defer log.mu.Unlock()
	// Chaque console entière : on ne sait plus laquelle de ses entrées a bougé.
	if !slices.Contains(log.names, "nes/") || !slices.Contains(log.names, "snes/") {
		t.Fatalf("les entrées annoncées : %v", log.names)
	}
}
