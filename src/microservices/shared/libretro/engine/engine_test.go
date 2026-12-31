package engine

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// LE JEU COMME LE CŒUR LE VEUT : zippé dans la bibliothèque, il lui arrive déplié, sous son nom, par son chemin ou en
// mémoire selon ce que le cœur demande, et rien n'en reste après la partie. Une archive illisible le dit, sans rien laisser.
func TestAZippedGameReachesTheCore(t *testing.T) {
	root := t.TempDir()
	scratch := filepath.Join(root, "cache", "roms")
	zipped := filepath.Join(root, "Jeu.zip")
	file, err := os.Create(zipped)
	if err != nil {
		t.Fatal(err)
	}
	writer := zip.NewWriter(file)
	if entry, err := writer.Create("Jeu (Europe).nds"); err != nil {
		t.Fatal(err)
	} else if _, err := entry.Write([]byte("cartouche")); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	file.Close()
	broken := filepath.Join(root, "Autre.zip")
	if err := os.WriteFile(broken, []byte("PK"), 0o644); err != nil {
		t.Fatal(err)
	}

	for _, cas := range []struct {
		needPath     bool
		memory, step string
	}{
		{true, "", "rom.ready Jeu.zip"},
		{false, "cartouche", "rom.ready Jeu.zip (9)"},
	} {
		said := ""
		e := &Engine{config: Config{ConsoleID: "nds", OnProgress: func(step, detail string) { said = step + " " + detail }}}
		e.system.NeedFullpath = cas.needPath
		game := Game{Path: zipped, ScratchDir: scratch}
		if err := e.readGame(&game); err != nil {
			t.Fatal(err)
		}
		content, err := os.ReadFile(game.Path)
		if err != nil || filepath.Base(game.Path) != "Jeu (Europe).nds" || string(content) != "cartouche" || string(game.Data) != cas.memory || said != cas.step {
			t.Errorf("chemin voulu %v : %q contient %q (%v), en mémoire %q, étape %q", cas.needPath, game.Path, content, err, game.Data, said)
		}
		e.unstage()

		game = Game{Path: broken, ScratchDir: scratch}
		if err := e.readGame(&game); err == nil || !strings.Contains(err.Error(), "Autre.zip") {
			t.Errorf("une archive illisible : %v ; want une erreur qui la nomme", err)
		}
		if left, _ := os.ReadDir(scratch); len(left) != 0 {
			t.Errorf("il reste %v après la partie", left)
		}
	}
}

// Les deux moteurs de vibration arrivent séparément ; le second appel rend les
// deux ensemble, pas seulement celui qui vient de changer (repris du serveur).
func TestRumbleCombinesBothMotors(t *testing.T) {
	var gotPort int
	var gotWeak, gotStrong uint16
	e := &Engine{config: Config{OnRumble: func(port int, weak, strong uint16, _ bool) {
		gotPort, gotWeak, gotStrong = port, weak, strong
	}}}

	// RETRO_RUMBLE_STRONG = 0, RETRO_RUMBLE_WEAK = 1.
	if !e.rumbleState(1, 0, 5000) {
		t.Fatal("STRONG refusé")
	}
	if gotPort != 1 || gotStrong != 5000 || gotWeak != 0 {
		t.Fatalf("après STRONG : port %d faible %d fort %d", gotPort, gotWeak, gotStrong)
	}
	if !e.rumbleState(1, 1, 3000) {
		t.Fatal("WEAK refusé")
	}
	if gotStrong != 5000 || gotWeak != 3000 {
		t.Fatalf("après WEAK : faible %d fort %d, attendu 3000 et 5000", gotWeak, gotStrong)
	}
}

// Un cœur redit ses moteurs à chaque image. Rien ne part tant qu'ils sont immobiles ; un changement part tout de suite, la
// vibration qui dure se redit toutes les 50 ms, et son arrêt une seule fois.
func TestRumbleIsNotSaidAtEachFrame(t *testing.T) {
	var said []string
	e := &Engine{config: Config{OnRumble: func(_ int, weak, strong uint16, changed bool) {
		said = append(said, fmt.Sprint(weak, strong, changed))
	}}}
	for frame := 0; frame < 3; frame++ {
		e.rumbleState(0, 0, 0)
		e.rumbleState(0, 1, 0)
	}
	e.rumbleState(0, 0, 5000)
	e.rumbleState(0, 0, 5000)
	time.Sleep(rumbleRefresh)
	e.rumbleState(0, 0, 5000)
	e.rumbleState(0, 0, 0)
	e.rumbleState(0, 0, 0)

	if want := []string{"0 5000 true", "0 5000 false", "0 0 true"}; !slices.Equal(said, want) {
		t.Errorf("la page a reçu %v ; want %v", said, want)
	}
}

func TestRumbleRejects(t *testing.T) {
	e := &Engine{}
	if e.rumbleState(MaxPorts, 0, 1000) {
		t.Error("un port hors limites est accepté")
	}
	if e.rumbleState(0, 99, 1000) {
		t.Error("un effet inconnu est accepté")
	}
}

// LA CADENCE DU FLUX : une image sur un pas ENTIER, la première tout de suite
// (2026-10-11, pas entier depuis le 2026-12-07). Une part (30 sur 50) montrait
// des pas inégaux du jeu — deux, deux, une image — à intervalle égal : les
// sauts d'images du porteur.
func TestTheStreamKeepsOneFrameInAWholeStride(t *testing.T) {
	for _, cas := range []struct {
		name      string
		fps, want float64
		stride    int
	}{
		{"aucune cadence choisie", 59.94, 0, 1},
		{"60 sur 59,94", 59.94, 60, 1},
		{"120 sur 59,94", 59.94, 120, 1},
		{"60 sur une PAL à 50", 50, 60, 1},
		{"30 sur 59,94", 59.94, 30, 2},
		{"30 sur une NES à 60,1", 60.0988, 30, 2},
		{"30 sur une PAL à 50 : 25, pas 30 inégales", 50, 30, 2},
		{"15 sur 59,94", 59.94, 15, 4},
	} {
		if got := outputStride(cas.fps, cas.want); got != cas.stride {
			t.Errorf("%s : une image sur %d, attendu %d", cas.name, got, cas.stride)
		}
	}

	for _, stride := range []int{1, 2, 4} {
		count, last := 0, -1
		for i := 0; i < 600; i++ {
			if !paceFrame(&count, stride) {
				continue
			}
			if last < 0 && i != 0 {
				t.Fatalf("pas de %d : la première image ne part pas", stride)
			}
			if last >= 0 && i-last != stride {
				t.Fatalf("pas de %d : un écart de %d images à l'image %d", stride, i-last, i)
			}
			last = i
		}
	}
}

// LA SAUVEGARDE DE CARTOUCHE S'ÉCRIT À CÔTÉ DE LA BOUCLE (`#1028`) : un disque lent ne retient pas le jeu, une seule écriture à
// la fois, un refus se redemande au passage suivant, et l'arrêt attend la dernière.
func TestTheCartridgeSaveDoesNotHoldTheGame(t *testing.T) {
	disk := make(chan error)
	var written []string
	e := &Engine{config: Config{OnSaveRAM: func(data []byte, reason string) error {
		err := <-disk
		if err == nil {
			written = append(written, string(data)+" "+reason)
		}

		return err
	}}}
	idle := func() {
		e.sramWriting.Lock()
		e.sramWriting.Unlock()
	}

	e.keepSaveRAM([]byte("un"), "périodique", false)
	e.keepSaveRAM([]byte("deux"), "périodique", false) // le disque n'a pas fini : au prochain passage
	disk <- errors.New("plus de place")
	idle()
	e.keepSaveRAM([]byte("deux"), "périodique", false)
	disk <- nil
	idle()
	e.keepSaveRAM([]byte("deux"), "périodique", false) // rien n'a changé
	e.keepSaveRAM(nil, "périodique", false)            // un cœur sans sauvegarde
	e.keepSaveRAM([]byte("trois"), "périodique", false)
	go func() {
		disk <- nil
		disk <- nil
	}()
	e.keepSaveRAM([]byte("quatre"), "fin de partie", true)

	if got := strings.Join(written, " | "); got != "deux périodique | trois périodique | quatre fin de partie" {
		t.Errorf("écrites : %s", got)
	}
}

// CE QUI EMPÊCHE UNE PARTIE DE DÉMARRER SE DIT DANS LA LANGUE DE LA PAGE (`#1062`), que le moteur le dise lui-même ou que l'application du
// téléphone ou du PC le relaie avec ses mots.
func TestAGameThatDoesNotStartSaysWhy(t *testing.T) {
	refused := &LoadError{Stage: "game", Err: errors.New("retro_load_game returned false")}
	for message, code := range map[string]string{
		refused.Error():                              "game_refused",
		"engine: " + refused.Error():                 "game_refused",
		"moteur GameFlex : " + refused.Error():       "game_refused",
		(&LoadError{"prepare", io.EOF}).Error():      "game_refused",
		(&LoadError{"core", io.EOF}).Error():         "emulator_failed",
		(&LoadError{"graphics", io.EOF}).Error():     "graphics_failed",
		"no host":                                    "",
		"video encoder: exec: \"ffmpeg\": not found": "",
	} {
		if got := Refusal(message); got != code {
			t.Errorf("%q : %q, attendu %q", message, got, code)
		}
	}
}
