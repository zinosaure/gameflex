package discs

import (
	"os"
	"path/filepath"
	"testing"
)

// writeGame — un jeu sur disque : sa fiche, `game.cue`, et ses pistes.
func writeGame(t *testing.T, cue string, files ...string) string {
	t.Helper()
	contents := map[string]string{"game.cue": cue}
	for _, name := range files {
		contents[name] = "piste"
	}
	folder := t.TempDir()
	writeFiles(t, folder, contents)

	return filepath.Join(folder, "game.cue")
}

// stagedCue — la fiche que le cœur lira.
func stagedCue(t *testing.T, cuePath string) string {
	t.Helper()
	game, err := Stage(cuePath, "ps1", t.TempDir(), true)
	if err != nil {
		t.Fatalf("fiche : %v", err)
	}

	return game.Path
}

// Le cas de FF V (PAL) : la fiche dit « .ISO » en capitales, le disque a
// « .iso ». Le cœur doit trouver la piste sous le nom QUE LA FICHE DONNE.
func TestACueNamingItsTrackInAnotherCaseIsRestaged(t *testing.T) {
	cuePath := writeGame(t, "FILE \"FINAL_FANTASY_5_(PAL)_[SCES-13840].ISO\" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n",
		"Final_Fantasy_5_(PAL)_[SCES-13840].iso")

	staged := stagedCue(t, cuePath)
	if staged == cuePath {
		t.Fatal("la fiche n'a pas été refaite, le cœur ne trouvera pas sa piste")
	}
	track, err := os.ReadFile(filepath.Join(filepath.Dir(staged), "FINAL_FANTASY_5_(PAL)_[SCES-13840].ISO"))
	if err != nil || string(track) != "piste" {
		t.Fatalf("la piste n'est pas lisible sous le nom de la fiche : %v", err)
	}
}

// Une fiche juste ne coûte rien : elle est rendue telle quelle.
func TestAnExactCueIsHandedAsIs(t *testing.T) {
	cuePath := writeGame(t, "FILE \"Game.bin\" BINARY\n  TRACK 01 MODE2/2352\n", "Game.bin")
	if staged := stagedCue(t, cuePath); staged != cuePath {
		t.Fatalf("%q, attendu la fiche d'origine", staged)
	}
}

// Un nom introuvable même à la casse près (le CD2 de Gran Turismo 2) : on ne
// devine pas, le cœur dira ce qui manque.
func TestATrulyMissingTrackIsLeftToTheCore(t *testing.T) {
	cuePath := writeGame(t, "FILE \"[PSX] Grand Turismo 2 [CD2] [EUR].img\" BINARY\n", "autre chose.img")
	if staged := stagedCue(t, cuePath); staged != cuePath {
		t.Fatalf("%q, attendu la fiche d'origine", staged)
	}
}

// Les noms sans guillemets se lisent aussi.
func TestAnUnquotedFileNameIsRead(t *testing.T) {
	cuePath := writeGame(t, "FILE SYPHON2CD1.BIN BINARY\n", "syphon2cd1.bin")

	staged := stagedCue(t, cuePath)
	if staged == cuePath {
		t.Fatal("attendu une fiche refaite")
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(staged), "SYPHON2CD1.BIN")); err != nil {
		t.Fatalf("la piste n'est pas lisible sous le nom de la fiche : %v", err)
	}
}

// LE .SBI SUIT LA FICHE REFAITE (LibCrypt, Final Fantasy VIII PAL) : sans
// lui, la protection se déclenche plus loin dans le jeu. Et un .sbi rangé
// sous une autre casse que la fiche suffit à la refaire.
func TestTheSBIFollowsTheRestagedCue(t *testing.T) {
	for name, files := range map[string][]string{
		"une fiche refaite":               {"FF8.bin", "game.sbi"},
		"un .sbi rangé sous un autre nom": {"FF8.BIN", "GAME.SBI"},
	} {
		cuePath := writeGame(t, "FILE \"FF8.BIN\" BINARY\n", files...)
		staged := stagedCue(t, cuePath)
		if staged == cuePath {
			t.Fatalf("%s : attendu une fiche refaite", name)
		}
		if _, err := os.Stat(filepath.Join(filepath.Dir(staged), "game.sbi")); err != nil {
			t.Fatalf("%s : le .sbi n'est pas à côté de la fiche : %v", name, err)
		}
	}

	cuePath := writeGame(t, "FILE \"disc.bin\" BINARY\n", "disc.bin", "game.sbi")
	if staged := stagedCue(t, cuePath); staged != cuePath {
		t.Fatalf("%q, une fiche juste et son .sbi restent en place", staged)
	}
}
