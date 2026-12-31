package engine

import (
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// LA CARTE DREAMCAST D'AVANT se propose sous le nom du jeu ; celle qui est déjà là n'est pas touchée, et ce que flycast n'a pas
// pris part avec la partie.
func TestTheOldDreamcastCardIsOfferedToTheGame(t *testing.T) {
	system, saves := t.TempDir(), t.TempDir()
	put(t, filepath.Join(system, "dc", "vmu_save_A1.bin"), "la carte d'avant")
	put(t, filepath.Join(system, "dc", "vmu_save_B1.bin"), "la seconde")
	put(t, filepath.Join(saves, "Sonic.B1.bin"), "celle du joueur")

	e := &Engine{config: Config{Core: "flycast"}}
	e.stageCards(Game{Path: "/tmp/discs-1/Sonic.m3u", SystemDir: system, SaveDir: saves})
	if card, _ := os.ReadFile(filepath.Join(saves, "Sonic.A1.bin")); string(card) != "la carte d'avant" {
		t.Fatalf("carte proposée = %q", card)
	}
	e.unstage()
	if _, err := os.Stat(filepath.Join(saves, "Sonic.A1.bin")); !os.IsNotExist(err) {
		t.Error("la carte que flycast n'a pas prise est restée")
	}
	if card, _ := os.ReadFile(filepath.Join(saves, "Sonic.B1.bin")); string(card) != "celle du joueur" {
		t.Errorf("la carte du joueur = %q", card)
	}

	other := &Engine{config: Config{Core: "pcsx_rearmed"}}
	other.stageCards(Game{Path: "/roms/ps1/Jeu.cue", SystemDir: system, SaveDir: saves})
	if len(other.oldCards) != 0 {
		t.Errorf("un autre cœur en a reçu : %v", other.oldCards)
	}
}

// UNE CARTE PS2 NEUVE EST FORMATÉE, une fois : l'en-tête et son code de correction sont ceux qu'a écrits la console (relevés
// sur la carte de *Tekken 5*), la carte d'un jeu qui en a une n'est jamais refaite.
func TestAPS2GameGetsAFormattedCard(t *testing.T) {
	saves := t.TempDir()
	e := &Engine{config: Config{Core: "pcsx2"}}
	e.stageCards(Game{Path: "/roms/ps2/Tekken 5.iso", SaveDir: saves})
	path := filepath.Join(saves, "Tekken 5.ps2")
	card, err := os.ReadFile(path)
	if err != nil || len(card) != 8650752 {
		t.Fatalf("carte = %d octets, %v", len(card), err)
	}
	for at, want := range map[int]string{
		0:           "536f6e7920505332204d656d6f7279204361726420466f726d617420312e322e302e30",
		0x28:        "00020200100000ff0020000029000000c71f000000000000ff030000fe030000",
		0x150:       "022b0000000400000001000008000000ffffffff000000000000000000000000411f00000000000000000000ffffffff00000000",
		512:         "07344b777f7f25710e777f7f00000000",
		2*528 + 512: "777f7f777f7f777f7f777f7f00000000",
		16 * 528:    "090000000a0000000b000000",
	} {
		if got := hex.EncodeToString(card[at:][:len(want)/2]); got != want {
			t.Errorf("à %#x : %s\nwant %s", at, got, want)
		}
	}

	put(t, path, "la partie du joueur")
	e.stageCards(Game{Path: "/roms/ps2/Tekken 5.iso", SaveDir: saves})
	if kept, _ := os.ReadFile(path); string(kept) != "la partie du joueur" {
		t.Error("la carte du joueur a été refaite")
	}
}

// CE QUE LE CŒUR DIT AU JOUEUR : la page sait dire l'un, le reste ne va qu'au journal.
func TestACoreMessageBecomesANotice(t *testing.T) {
	e := &Engine{}
	e.noteMessage("No PlayStation BIOS file found - add for better compatibility")
	if e.Notice() != "" {
		t.Fatalf("avis = %q, want aucun", e.Notice())
	}
	e.noteMessage("LibCrypt protected game with missing SBI detected")
	e.noteMessage("Port 1 configured as Cursor joystick")
	if e.Notice() != "missing-sbi" {
		t.Fatalf("avis = %q", e.Notice())
	}
}

// UNE CARTE DE ZÉRO OCTET N'EST PAS UNE CARTE (une coupure de courant juste après l'avoir posée) : elle se refait, et celle
// d'avant se propose de nouveau.
func TestAnEmptyCardIsMadeAgain(t *testing.T) {
	system, saves := t.TempDir(), t.TempDir()
	put(t, filepath.Join(saves, "Tekken 5.ps2"), "")
	(&Engine{config: Config{Core: "pcsx2"}}).stageCards(Game{Path: "/roms/ps2/Tekken 5.iso", SaveDir: saves})
	if info, err := os.Stat(filepath.Join(saves, "Tekken 5.ps2")); err != nil || info.Size() != 8650752 {
		t.Errorf("la carte PS2 vide est restée (%v)", err)
	}
	put(t, filepath.Join(system, "dc", "vmu_save_A1.bin"), "la carte d'avant")
	put(t, filepath.Join(saves, "Sonic.A1.bin"), "")
	(&Engine{config: Config{Core: "flycast"}}).stageCards(Game{Path: "/roms/dreamcast/Sonic.chd", SystemDir: system, SaveDir: saves})
	if card, _ := os.ReadFile(filepath.Join(saves, "Sonic.A1.bin")); string(card) != "la carte d'avant" {
		t.Errorf("la carte Dreamcast = %q", card)
	}
}
