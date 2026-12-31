package database

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"gameflex/credential/internal/config"
)

// LA MISE À JOUR DEPUIS LA 0.24.1 (le porteur, 2026-12-24 : « On va migrer depuis la dernière version 0.24.1 et on va
// supprimer les jumelages ») : une base au schéma d'une vraie installation de la 0.24.1 (testdata, relevé sur la pile de
// release) s'ouvre trois fois. Ce que ses membres avaient fait reste : les comptes, les manettes, l'historique, les
// favoris d'ici, l'accès délivré à un téléphone. La fédération d'avant part à la première ouverture, sans rien laisser
// derrière : l'accès délivré à un serveur, le serveur rejoint avec le compte fédéré qui le visait, ses favoris, son
// tunnel, et les connexions à nos comptes avec qui s'en servait. Ce que la 1.0.0 crée ensuite survit aux suivantes.
func TestA0241DatabaseUpdatesWithoutItsFederation(t *testing.T) {
	config.DBPath = filepath.Join(t.TempDir(), "gameflex.db")
	schema, err := os.ReadFile("testdata/gameflex-0.24.1.sql")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := sql.Open("sqlite", config.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	raw.SetMaxOpenConns(1)
	for _, statement := range []string{
		string(schema),
		`INSERT INTO users (id, username, hashed_password, display_name, role_level) VALUES
			(1, 'root', 'x', 'root', 0), (2, 'gino', 'x', 'Gino', 1), (3, 'lea', 'x', 'Léa', 2)`,
		`INSERT INTO key_mappings (user_id, physical_device_id, physical_device_type, controller_name, mapping) VALUES
			(3, 'manette-1', 'gamepad', 'Pro Controller', '{"a":0}')`,
		`INSERT INTO play_history (user_id, console_id, reference, title, started_at) VALUES (3, 'snes', 'zelda', 'Zelda', '2026-12-01')`,
		`INSERT INTO federation_servers (id, link, token, hostname, created_at) VALUES (7, 'https://ami.example', 'jeton-de-l-ami', 'Chez l''ami', '2026-11-25')`,
		`INSERT INTO federated_accounts (user_id, server_id, token, created_at) VALUES (3, 7, 'jeton-de-lea-chez-l-ami', '2026-11-26')`,
		`INSERT INTO hidden_servers (user_id, server_id, created_at) VALUES (2, 7, '2026-11-26')`,
		`INSERT INTO favorites (user_id, console_id, reference, server_id, title) VALUES
			(3, 'snes', 'zelda', NULL, 'Zelda'), (3, 'ps5', 'srv7:astro', 7, 'Astro')`,
		`INSERT INTO vpn_client_tunnels (server_id, server_key, endpoint, address, allowed_ips) VALUES
			(7, 'cle', 'ami.example:10204', '10.99.0.2/32', '10.99.0.1/32')`,
		`INSERT INTO federation_tokens (label, scopes, token_hash, prefix, created_at, kind) VALUES
			('Chez l''ami', 'catalog', 'hache-de-l-ami', 'pre1', '2026-11-25', ''),
			('Le téléphone de Léa', 'catalog,metadata-providers', 'hache-du-telephone', 'pre2', '2026-12-11', 'phone')`,
		`INSERT INTO account_tokens (id, user_id, label, token, created_at, use_count) VALUES (3, 3, 'La TV', 'jeton-de-la-tv-0123456789', '2026-12-11', 3)`,
		`INSERT INTO account_token_connections (token_id, name, address, first_used_at, last_used_at, kind) VALUES
			(3, 'TV du salon', '192.0.2.30', '2026-12-11', '2026-12-14', 'phone')`,
	} {
		if _, err := raw.Exec(statement); err != nil {
			t.Fatalf("%.80s : %v", statement, err)
		}
	}
	raw.Close()

	count := func(db *sql.DB, query string) int {
		t.Helper()
		var n int
		if err := db.QueryRow(query).Scan(&n); err != nil {
			t.Fatalf("%s : %v", query, err)
		}

		return n
	}
	for opening := 1; opening <= 3; opening++ {
		db, err := Open()
		if err != nil {
			t.Fatalf("ouverture %d : %v", opening, err)
		}
		for query, want := range map[string]int{
			`SELECT count(*) FROM users`:                                               3,
			`SELECT count(*) FROM key_mappings WHERE user_id = 3`:                      1,
			`SELECT count(*) FROM usage.play_history WHERE user_id = 3`:                1,
			`SELECT count(*) FROM main.sqlite_master WHERE name LIKE '%play_history%'`: 0,
			`SELECT count(*) FROM favorites WHERE server_id IS NULL`:                   1,
			`SELECT count(*) FROM federation_tokens WHERE kind = 'phone'`:              1,
			`SELECT count(*) FROM federation_tokens WHERE kind <> 'phone'`:             0,
			`SELECT count(*) FROM federation_servers WHERE id = 7`:                     0,
			`SELECT count(*) FROM federated_accounts WHERE server_id = 7`:              0,
			`SELECT count(*) FROM favorites WHERE server_id = 7`:                       0,
			`SELECT count(*) FROM vpn_client_tunnels`:                                  0,
			`SELECT count(*) FROM account_tokens WHERE id = 3`:                         0,
			`SELECT count(*) FROM account_token_connections WHERE token_id = 3`:        0,
			`SELECT count(*) FROM sqlite_master WHERE name = 'hidden_servers'`:         0,
			`SELECT count(*) FROM pragma_foreign_key_check`:                            0,
		} {
			if got := count(db, query); got != want {
				t.Fatalf("ouverture %d, %s : %d, attendu %d", opening, query, got, want)
			}
		}
		// Ce que la 1.0.0 crée, après la première ouverture : un compte fédéré, une connexion à un compte d'ici et
		// l'apparence d'un joueur (`#1073`), que les comptes d'avant n'ont pas.
		if opening == 1 {
			for _, statement := range []string{
				`INSERT INTO federation_servers (id, link, account, token, hostname, code) VALUES (8, 'https://ami.example', 'lea', '', 'Chez l''ami', 'c0ffee')`,
				`INSERT INTO federated_accounts (user_id, server_id, token, account, created_at) VALUES (3, 8, 'jeton-de-la-1-0-0', 'lea', '2026-12-26')`,
				`INSERT INTO account_tokens (user_id, label, token, created_at) VALUES (2, 'Le S25', 'jeton-du-s25-0123456789', '2026-12-26')`,
				`UPDATE users SET appearance = '{"font":"outfit"}' WHERE id = 3 AND appearance IS NULL`,
			} {
				if _, err := db.Exec(statement); err != nil {
					t.Fatalf("%.80s : %v", statement, err)
				}
			}
		} else {
			for query, want := range map[string]int{
				`SELECT count(*) FROM federated_accounts WHERE server_id = 8`: 1,
				`SELECT count(*) FROM account_tokens WHERE label = 'Le S25'`:  1,
				`SELECT count(*) FROM users WHERE appearance IS NOT NULL`:     1,
			} {
				if got := count(db, query); got != want {
					t.Fatalf("ouverture %d, ce que la 1.0.0 a créé, %s : %d, attendu %d", opening, query, got, want)
				}
			}
		}
		db.Close()
	}
}
