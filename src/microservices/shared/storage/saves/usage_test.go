package saves

import (
	"os"
	"path/filepath"
	"testing"
)

// LA PLACE D'UN COMPTE : ses fichiers, dans tous ses dossiers, et ceux de personne d'autre.
func TestUsageOfOneAccount(t *testing.T) {
	root := t.TempDir()
	for path, size := range map[string]int{"lea/nes/zelda.srm": 100, "lea/streamex/ps3/save/data.bin": 2000, "paul/snes/mario.srm": 7} {
		full := filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for name, want := range map[string]Usage{"lea": {Files: 2, SizeBytes: 2100}, "paul": {Files: 1, SizeBytes: 7}, "personne": {}} {
		if got := UsageOf(filepath.Join(root, name)); got != want {
			t.Errorf("%s = %+v, attendu %+v", name, got, want)
		}
	}
}
