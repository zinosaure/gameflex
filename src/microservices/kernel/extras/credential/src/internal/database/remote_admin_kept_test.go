package database

import (
	"path/filepath"
	"testing"

	"gameflex/credential/internal/config"
)

// « CE SERVEUR PEUT M'ADMINISTRER » VIT SUR LA CONNEXION ET SURVIT AU REDÉMARRAGE (le porteur, 2026-12-25) : la migration
// retirait `remote_admin` d'`account_tokens` et d'`invitations` à chaque ouverture, et celui d'un jumelage avec lui
// (recréé coupé aussitôt). Les colonnes du jumelage partent pour de bon, même avec l'administrateur qui l'avait allumé ;
// celles de la connexion restent, et leur valeur aussi.
func TestTheRemoteAdminSwitchLivesOnTheConnection(t *testing.T) {
	config.DBPath = filepath.Join(t.TempDir(), "credential.db")
	db, err := Open()
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`INSERT INTO users (id, username, hashed_password, display_name, role_level) VALUES (5, 'gino', 'x', 'Gino', 1)`,
		`INSERT INTO account_tokens (user_id, label, token, created_at, remote_admin) VALUES (5, 'Le S25', 'jeton-du-s25-0123456789', '2026-12-25', 1)`,
		// Le jumelage d'avant, son interrupteur allumé par Gino.
		`ALTER TABLE federation_tokens ADD COLUMN remote_admin INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE federation_tokens ADD COLUMN remote_admin_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL`,
		`INSERT INTO federation_tokens (label, scopes, token_hash, prefix, created_at, remote_admin, remote_admin_by_id) VALUES ('Jumeau', 'catalog', 'hache', 'pre', '2026-12-25', 1, 5)`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatalf("%s : %v", statement, err)
		}
	}
	db.Close()

	for opening := 1; opening <= 2; opening++ {
		db, err = Open()
		if err != nil {
			t.Fatal(err)
		}
		var allowed int
		if err := db.QueryRow(`SELECT remote_admin FROM account_tokens WHERE label = 'Le S25'`).Scan(&allowed); err != nil || allowed != 1 {
			t.Fatalf("ouverture %d, la connexion : %d (%v), attendu 1", opening, allowed, err)
		}
		var carried int
		if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('invitations') WHERE name = 'remote_admin'`).Scan(&carried); err != nil || carried != 1 {
			t.Fatalf("ouverture %d, invitations.remote_admin : %d (%v), attendue", opening, carried, err)
		}
		for _, column := range []string{"remote_admin", "remote_admin_by_id"} {
			var present int
			if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('federation_tokens') WHERE name = ?`, column).Scan(&present); err != nil || present != 0 {
				t.Fatalf("ouverture %d, federation_tokens.%s : %d (%v), attendue partie", opening, column, present, err)
			}
		}
		var twin int
		if err := db.QueryRow(`SELECT count(*) FROM federation_tokens WHERE label = 'Jumeau'`).Scan(&twin); err != nil || twin != 1 {
			t.Fatalf("ouverture %d, le jumelage : %d (%v), attendu gardé", opening, twin, err)
		}
		db.Close()
	}
}
