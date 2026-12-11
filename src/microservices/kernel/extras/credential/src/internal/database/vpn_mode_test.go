package database

import (
	"database/sql"
	"path/filepath"
	"testing"

	"gameflex/credential/internal/config"
)

// « MON PROPRE VPN » PARTI (`#898`) : une base qui l'avait enregistré le perd à l'ouverture, et le VPN redevient
// éteint, le défaut ; le VPN intégré enregistré reste.
func TestTheOwnVPNModeIsGoneAtOpening(t *testing.T) {
	for mode, kept := range map[string]bool{"own": false, "builtin": true} {
		config.DBPath = filepath.Join(t.TempDir(), "credential.db")
		db, err := Open()
		if err != nil {
			t.Fatal(err)
		}
		db.Close()

		raw, err := sql.Open("sqlite", config.DBPath)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := raw.Exec(`INSERT INTO settings (key, value) VALUES ('vpn_mode', ?)`, mode); err != nil {
			t.Fatal(err)
		}
		raw.Close()

		db, err = Open()
		if err != nil {
			t.Fatal(err)
		}
		var count int
		if err := db.QueryRow(`SELECT COUNT(*) FROM settings WHERE key = 'vpn_mode' AND value = ?`, mode).Scan(&count); err != nil {
			t.Fatal(err)
		}
		db.Close()
		if (count == 1) != kept {
			t.Fatalf("le mode %q : %d ligne(s) après l'ouverture, gardé attendu : %v", mode, count, kept)
		}
	}
}
