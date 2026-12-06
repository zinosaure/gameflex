package docker

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gameflex/emuparams"
)

// LE CONTENEUR REÇOIT CE QUE LE FICHIER DIT : rien sans fichier (et l'état
// « absent », pour que streamex rende ce qu'un lancement précédent avait
// posé), les valeurs une fois l'écran passé par là, et rien du tout pour une
// console sans paramètres livrés.
func TestTheSessionGetsTheEmulatorParams(t *testing.T) {
	root := t.TempDir()
	settings := func() emuparams.Settings {
		entry, ok := emulatorParamsEnv(root, nil, "ps3", "", "", "", emuparams.Choices{})
		if !ok || !strings.HasPrefix(entry, "GAMEFLEX_EMULATOR_PARAMS=") {
			t.Fatalf("pas de variable pour la PS3 : %q", entry)
		}
		var decoded emuparams.Settings
		if err := json.Unmarshal([]byte(strings.TrimPrefix(entry, "GAMEFLEX_EMULATOR_PARAMS=")), &decoded); err != nil {
			t.Fatal(err)
		}

		return decoded
	}

	if decoded := settings(); decoded.State != "absent" || decoded.Emulator != "rpcs3" || len(decoded.Entries) != 0 {
		t.Fatalf("sans fichier : %+v", decoded)
	}
	store := emuparams.Store{Root: root}
	if _, err := store.Save(emuparams.Ref{ConsoleID: "ps3", Emulator: "rpcs3"}, "PlayStation 3", nil,
		map[string]any{"spuBlockSize": "Giga"}, "", nil); err != nil {
		t.Fatal(err)
	}
	decoded := settings()
	if decoded.State != "enabled" || len(decoded.Entries) == 0 {
		t.Fatalf("avec le fichier : %+v", decoded)
	}
	found := false
	for _, entry := range decoded.Entries {
		found = found || (entry.Config == "Core > SPU Block Size" && entry.Value == "Giga")
	}
	if !found {
		t.Fatalf("la valeur enregistrée n'est pas transmise : %+v", decoded.Entries)
	}
	if _, err := os.Stat(filepath.Join(root, "params", "ps3", "rpcs3.json")); err != nil {
		t.Fatal(err)
	}

	// UNE CONSOLE SANS PARAMÈTRES LIVRÉS : la NES (la PS5 en a depuis le
	// 2026-10-14, les réglages de Box64 du téléphone, #371).
	if entry, ok := emulatorParamsEnv(root, nil, "nes", "", "", "", emuparams.Choices{}); ok {
		t.Fatalf("une console sans paramètres livrés : %q", entry)
	}
}

// UN PORT REND PAR NOTRE KYTY (chantiers 89, 91) : la partie reçoit les paramètres de
// KytyPS5, le premier émulateur de sa console, et la fiche de ce jeu, avec son
// correctif de code.
func TestAPortGetsTheKytyParamsOfItsConsoleAndTheGamePatch(t *testing.T) {
	root, patches := t.TempDir(), t.TempDir()
	fiche := filepath.Join(patches, "ps5", "PPSA10665")
	if err := os.MkdirAll(fiche, 0o755); err != nil {
		t.Fatal(err)
	}
	content := `{"system": "KytyPS5", "values": {"coarseShading": false, "gamePatch": "{\"id\":\"PPSA10665\"}"}}`
	if err := os.WriteFile(filepath.Join(fiche, "settings.json"), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	entry, ok := emulatorParamsEnv(root, []string{patches}, "ps5", "AstroHybrid (streamex)", "", "PPSA10665", emuparams.Choices{})
	if !ok {
		t.Fatal("pas de paramètres pour une partie par le port")
	}
	var decoded emuparams.Settings
	if err := json.Unmarshal([]byte(strings.TrimPrefix(entry, "GAMEFLEX_EMULATOR_PARAMS=")), &decoded); err != nil {
		t.Fatal(err)
	}
	if decoded.Emulator != "kyty" || decoded.Game != "PPSA10665" {
		t.Fatalf("les paramètres de KytyPS5 et la fiche du jeu attendus : %+v", decoded)
	}
	values := map[string]string{}
	for _, entry := range decoded.Entries {
		values[entry.Config] = entry.Value
	}
	if values["Environment > KYTY_GAME_PATCH"] != `{"id":"PPSA10665"}` || values["Environment > KYTY_COARSE_SHADING"] != "false" {
		t.Fatalf("le correctif de code et l'ombrage de la fiche attendus : %v", values)
	}

	// Un cœur que la PS5 ne connaît pas n'emprunte rien.
	if entry, ok := emulatorParamsEnv(root, []string{patches}, "ps5", "Inconnu (streamex)", "", "PPSA10665", emuparams.Choices{}); ok {
		t.Fatalf("un cœur inconnu de la PS5 : %q", entry)
	}
}
