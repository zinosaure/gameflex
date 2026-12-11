package database

import (
	"database/sql"
	"path/filepath"
	"testing"

	"gameflex/credential/internal/config"
)

// UNE BASE D'AVANT LE CHANTIER 100 GARDE SES CONNEXIONS : `account_tokens.expires_at` y était obligatoire. La table se
// refait sans cette contrainte, ses lignes copiées, et qui se sert d'une connexion reste attaché — supprimer l'ancienne
// table avec les clés étrangères actives aurait emporté ces lignes. Une invitation pas encore échangée qui portait une
// durée partie (« 1d », « 2y ») prend la plus proche.
func TestAnOlderDatabaseKeepsItsConnections(t *testing.T) {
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
	raw.SetMaxOpenConns(1)
	for _, statement := range []string{
		`PRAGMA foreign_keys=OFF`,
		`INSERT INTO users (id, username, hashed_password, display_name, role_level) VALUES (2, 'marc', 'x', 'Marc', 2)`,
		`DROP TABLE account_tokens`,
		`CREATE TABLE account_tokens (
			id           INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			label        VARCHAR(100) NOT NULL,
			token        VARCHAR(64) NOT NULL UNIQUE,
			expires_at   DATETIME NOT NULL,
			created_at   DATETIME,
			use_count    INTEGER NOT NULL DEFAULT 0,
			last_used_at DATETIME
		)`,
		`INSERT INTO account_tokens (id, user_id, label, token, expires_at, use_count) VALUES (7, 2, 'TV du salon', 'jeton-de-la-tv-0123456789', '2027-01-01T00:00:00Z', 3)`,
		`INSERT INTO account_token_connections (token_id, name, address, first_used_at, last_used_at, kind) VALUES (7, 'gameflex-dev', '192.168.1.30', '2026-12-01', '2026-12-06', 'server')`,
		`INSERT INTO invitations (kind, code_hash, label, duration, expires_at) VALUES ('account', 'a', 'Un jour', '1d', '2026-12-31'), ('account', 'b', 'Deux ans', '2y', '2026-12-31'), ('account', 'c', 'Une semaine', '1w', '2026-12-31')`,
	} {
		if _, err := raw.Exec(statement); err != nil {
			t.Fatalf("%s : %v", statement, err)
		}
	}
	raw.Close()

	db, err = Open()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	var required int
	if err := db.QueryRow(`SELECT "notnull" FROM pragma_table_info('account_tokens') WHERE name = 'expires_at'`).Scan(&required); err != nil || required != 0 {
		t.Fatalf("échéance obligatoire : %d (%v), attendu facultative", required, err)
	}
	var label, expires string
	var uses int
	if err := db.QueryRow(`SELECT label, expires_at, use_count FROM account_tokens WHERE id = 7`).Scan(&label, &expires, &uses); err != nil {
		t.Fatalf("la connexion : %v", err)
	}
	if label != "TV du salon" || uses != 3 || expires == "" {
		t.Fatalf("la connexion : %q, %q, %d", label, expires, uses)
	}
	var kept int
	if err := db.QueryRow(`SELECT count(*) FROM account_token_connections WHERE token_id = 7`).Scan(&kept); err != nil || kept != 1 {
		t.Fatalf("qui s'en sert : %d (%v), attendu 1", kept, err)
	}
	if _, err := db.Exec(`INSERT INTO account_tokens (user_id, label, token, created_at) VALUES (2, 'Sans fin', 'jeton-sans-echeance-0123456789', '2026-12-07')`); err != nil {
		t.Fatalf("une connexion sans échéance : %v", err)
	}
	// Les clés étrangères sont revenues : supprimer la connexion emporte qui s'en servait.
	if _, err := db.Exec(`DELETE FROM account_tokens WHERE id = 7`); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`SELECT count(*) FROM account_token_connections WHERE token_id = 7`).Scan(&kept); err != nil || kept != 0 {
		t.Fatalf("après suppression : %d (%v), attendu 0", kept, err)
	}

	durations := map[string]string{}
	rows, err := db.Query(`SELECT code_hash, duration FROM invitations`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var code, duration string
		if err := rows.Scan(&code, &duration); err != nil {
			t.Fatal(err)
		}
		durations[code] = duration
	}
	if durations["a"] != "24h" || durations["b"] != "1y" || durations["c"] != "1w" {
		t.Fatalf("durées des invitations : %v", durations)
	}
}
