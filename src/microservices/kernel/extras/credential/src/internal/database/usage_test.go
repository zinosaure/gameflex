package database

import (
	"database/sql"
	"path/filepath"
	"testing"

	"gameflex/credential/internal/config"
)

// L'HISTORIQUE D'AVANT CHANGE DE BASE (`#930`), sous ses identifiants, à la première ouverture ; coupée entre la copie et la
// suppression, elle se reprend sans rien doubler ; les suivantes n'y touchent plus, et une nouvelle partie prend
// l'identifiant d'après.
func TestTheFormerHistoryMovesToItsOwnDatabase(t *testing.T) {
	config.DBPath = filepath.Join(t.TempDir(), "gameflex.db")
	raw, err := sql.Open("sqlite", config.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	raw.SetMaxOpenConns(1)
	const former = `CREATE TABLE play_history (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, console_id VARCHAR(100) NOT NULL,
		reference VARCHAR(255) NOT NULL, title VARCHAR(255), go_session_id VARCHAR(64), started_at DATETIME, ended_at DATETIME);
		INSERT INTO play_history (id, user_id, console_id, reference, title, started_at) VALUES (7, 3, 'snes', 'zelda', 'Zelda', '2026-08-19 20:00:00'),
			(9, 3, 'ps5', 'astro', 'Astro', '2026-08-20 20:00:00')`
	if _, err := raw.Exec(former); err != nil {
		t.Fatal(err)
	}
	raw.Close()

	open := func() *sql.DB {
		t.Helper()
		db, err := Open()
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })

		return db
	}
	count := func(db *sql.DB, query string) (n int) {
		t.Helper()
		if err := db.QueryRow(query).Scan(&n); err != nil {
			t.Fatalf("%s : %v", query, err)
		}

		return n
	}
	db := open()
	if n := count(db, `SELECT count(*) FROM usage.play_history WHERE id IN (7, 9) AND role = 'owner' AND bytes_received IS NULL`); n != 2 {
		t.Fatalf("parties déplacées = %d, attendu 2", n)
	}
	if n := count(db, `SELECT count(*) FROM main.sqlite_master WHERE name = 'play_history'`); n != 0 {
		t.Fatal("l'ancienne table est restée dans la base des comptes")
	}
	// La coupure : la copie faite, l'ancienne table encore là.
	if _, err := db.Exec(`CREATE TABLE main.play_history (id INTEGER PRIMARY KEY, user_id INTEGER, console_id TEXT, reference TEXT, started_at DATETIME);
		INSERT INTO main.play_history VALUES (9, 3, 'ps5', 'astro', '2026-08-20 20:00:00'), (12, 3, 'nes', 'smb', '2026-08-21 20:00:00')`); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db = open()
	if n := count(db, `SELECT count(*) FROM usage.play_history`); n != 3 {
		t.Fatalf("après la reprise = %d, attendu 3", n)
	}
	if _, err := db.Exec(`INSERT INTO usage.play_history (user_id, console_id, reference) VALUES (3, 'nes', 'metroid')`); err != nil {
		t.Fatal(err)
	}
	if n := count(db, `SELECT max(id) FROM usage.play_history`); n != 13 {
		t.Fatalf("l'identifiant d'après = %d, attendu 13", n)
	}
	db.Close()
	if n := count(open(), `SELECT count(*) FROM usage.play_history`); n != 4 {
		t.Fatalf("une troisième ouverture = %d, attendu 4", n)
	}
}
