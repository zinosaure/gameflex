package retrogaming

import (
	"path/filepath"
	"strings"
	"testing"
)

// Le dossier du jeu et le fichier du compte viennent du kernel (GAMEFLEX_CHEATS_DIR, GAMEFLEX_GAME_KEY) ; sans eux, les
// codes s'appliquent sans être gardés.
func TestCheatPlacesComeFromTheKernel(t *testing.T) {
	t.Setenv("GAMEFLEX_CHEATS_DIR", "")
	t.Setenv("GAMEFLEX_GAME_KEY", "")
	if dir, activation := cheatPlaces("/gameflex/saves", "gino", "nes"); dir != "" || activation != "" {
		t.Errorf("sans le kernel : %q, %q", dir, activation)
	}

	t.Setenv("GAMEFLEX_CHEATS_DIR", "/gameflex/cheats/nes/crc-3337EC46")
	t.Setenv("GAMEFLEX_GAME_KEY", "crc-3337EC46")
	dir, activation := cheatPlaces("/gameflex/saves", "gino", "nes")
	if dir != "/gameflex/cheats/nes/crc-3337EC46" || activation != filepath.Join("/gameflex/saves", "gino", "cheats", "nes", "crc-3337EC46.txt") {
		t.Errorf("avec le kernel : %q, %q", dir, activation)
	}
	if dir, _ := cheatPlaces("/gameflex/saves", "", "nes"); dir != "" {
		t.Errorf("sans compte : %q", dir)
	}
}

func TestUnsavedCheatsJoinAndBound(t *testing.T) {
	got, err := unsavedCheats([]Cheat{{Code: "05EE:09\r\n05EF:09\n", Enabled: true, Description: "Vies"}})
	if err != nil || len(got) != 1 || got[0].Code != "05EE:09+05EF:09" || !got[0].Enabled {
		t.Errorf("unsavedCheats = %+v, %v", got, err)
	}
	if _, err := unsavedCheats([]Cheat{{Code: strings.Repeat("A", 256)}}); err == nil {
		t.Error("un code de 256 octets devrait être refusé")
	}
}
