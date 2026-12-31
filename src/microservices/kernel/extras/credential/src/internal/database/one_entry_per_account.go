package database

import (
	"database/sql"
	"fmt"
)

// oneEntryPerAccount — UNE ENTRÉE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23 : « c'est une entrée par compte, d'où la
// raison pour laquelle FE c'est pour un compte fédéré […] un seul serveur peut servir plusieurs comptes en FE ») :
// `federation_servers` gagne `account`, le compte de là-bas que la ligne fait jouer, et son adresse n'est plus unique
// seule — c'est le couple (adresse, compte) qui l'est. Un jumelage (GameFlex EX) a un compte vide.
//
// Une base de la 0.24.1 a `link UNIQUE` : SQLite ne sait pas retirer une contrainte, la table se refait donc, ses lignes
// copiées (les clés étrangères suspendues le temps de la copie, comme pour toute table refaite ici). Ses lignes partent
// ensuite avec la fédération d'avant la 1.0.0 (twinBothWays).
func oneEntryPerAccount(db *sql.DB) error {
	var present int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('federation_servers') WHERE name = 'account'`).Scan(&present); err != nil {
		return fmt.Errorf("inspect federation_servers: %w", err)
	}
	if present > 0 {
		return nil
	}

	return rebuildFederationServers(db)
}

func rebuildFederationServers(db *sql.DB) error {
	if _, err := db.Exec(`PRAGMA foreign_keys=OFF`); err != nil {
		return fmt.Errorf("suspend foreign keys: %w", err)
	}
	defer db.Exec(`PRAGMA foreign_keys=ON`) //nolint:errcheck // rétabli quoi qu'il arrive ; Open le pose de toute façon

	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("rebuild federation_servers: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // sans effet après Commit
	for _, statement := range []string{
		`CREATE TABLE federation_servers_accounts (
			id            INTEGER PRIMARY KEY AUTOINCREMENT,
			link          VARCHAR(255) NOT NULL,
			account       VARCHAR(100) NOT NULL DEFAULT '',
			token         VARCHAR(255) NOT NULL,
			hostname      VARCHAR(100) NOT NULL,
			identity      VARCHAR(100),
			created_at    DATETIME,
			created_by_id INTEGER REFERENCES users(id),
			code          VARCHAR(12) NOT NULL DEFAULT '',
			UNIQUE (link, account)
		)`,
		`INSERT INTO federation_servers_accounts (id, link, account, token, hostname, identity, created_at, created_by_id, code)
			SELECT id, link, '', token, hostname, identity, created_at, created_by_id, code FROM federation_servers`,
		`DROP TABLE federation_servers`,
		`ALTER TABLE federation_servers_accounts RENAME TO federation_servers`,
		`CREATE UNIQUE INDEX IF NOT EXISTS federation_servers_code ON federation_servers(code) WHERE code <> ''`,
	} {
		if _, err := tx.Exec(statement); err != nil {
			return fmt.Errorf("rebuild federation_servers: %w", err)
		}
	}
	var broken int
	if err := tx.QueryRow(`SELECT count(*) FROM pragma_foreign_key_check`).Scan(&broken); err != nil {
		return fmt.Errorf("check federation_servers: %w", err)
	}
	if broken > 0 {
		return fmt.Errorf("rebuild federation_servers: %d broken foreign keys", broken)
	}

	return tx.Commit()
}
