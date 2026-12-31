package database

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"gameflex/credential/internal/config"
)

// LES DONNÉES D'UTILISATION ONT LEUR BASE (chantier 109, `#930` ; le porteur, 2026-12-09 : « pour éviter le grossissement
// de la base de données, on aura une base de données dédiée ») : `usage.db`, à côté de celle des comptes. Une ligne par
// page qui joue ou regarde une partie (play_history, api/usage.go) : c'est la seule table qui grandit avec le temps, et
// la seule qu'on peut perdre sans perdre un compte.
//
// ATTACHÉE À LA MÊME CONNEXION, sous le nom `usage` (il n'y en a qu'une, SetMaxOpenConns) : une requête joint les parties
// et les comptes, et la suppression d'un compte emporte ses parties dans la même transaction. Une clé étrangère ne passe
// pas d'une base à l'autre : `user_id` n'en est pas une.
const usageSchema = `
CREATE TABLE IF NOT EXISTS usage.play_history (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL,
    console_id     VARCHAR(100) NOT NULL,
    reference      VARCHAR(255) NOT NULL,
    title          VARCHAR(255),
    go_session_id  VARCHAR(64),
    -- Ce qu'on y a fait : « owner », sa partie ; « player », celle d'un autre, une manette en main ; « spectator »,
    -- regardée seulement.
    role           VARCHAR(10) NOT NULL DEFAULT 'owner',
    started_at     DATETIME,
    ended_at       DATETIME,
    -- Les octets que la page a reçus, qu'elle dit en partant ; vide : rien ne les a mesurés.
    bytes_received INTEGER
);
CREATE INDEX IF NOT EXISTS usage.idx_play_history_user ON play_history(user_id);
CREATE INDEX IF NOT EXISTS usage.idx_play_history_session ON play_history(go_session_id);
`

// openUsage — attacher `usage.db`, poser sa table, et y verser l'historique que la base des comptes tenait jusqu'à la
// 0.24.1.
func openUsage(db *sql.DB) error {
	if _, err := db.Exec(`ATTACH DATABASE ? AS usage`, filepath.Join(filepath.Dir(config.DBPath), "usage.db")); err != nil {
		return fmt.Errorf("attach usage.db: %w", err)
	}
	if _, err := db.Exec(`PRAGMA usage.journal_mode=WAL`); err != nil {
		return fmt.Errorf("usage.db pragmas: %w", err)
	}
	if _, err := db.Exec(usageSchema); err != nil {
		return fmt.Errorf("create usage schema: %w", err)
	}

	return movePlayHistory(db)
}

// movePlayHistory — LES PARTIES D'AVANT CHANGENT DE BASE, sous leur identifiant : reprise après une coupure, la copie ne
// les double pas, et l'ancienne table ne part qu'une fois la copie écrite. Ses colonnes sont celles de sa version (la
// 0.24.1 n'avait pas les octets reçus).
func movePlayHistory(db *sql.DB) error {
	rows, err := db.Query(`SELECT name FROM pragma_table_info('play_history', 'main')`)
	if err != nil {
		return fmt.Errorf("read the former play_history: %w", err)
	}
	columns := []string{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()

			return fmt.Errorf("read the former play_history: %w", err)
		}
		if slices.Contains([]string{"id", "user_id", "console_id", "reference", "title", "go_session_id", "started_at", "ended_at", "bytes_received"}, name) {
			columns = append(columns, name)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(columns) == 0 {
		return err
	}
	list := strings.Join(columns, ", ")
	if _, err := db.Exec(`INSERT OR IGNORE INTO usage.play_history (` + list + `) SELECT ` + list + ` FROM main.play_history`); err != nil {
		return fmt.Errorf("move play_history: %w", err)
	}
	if _, err := db.Exec(`DROP TABLE main.play_history`); err != nil {
		return fmt.Errorf("drop the former play_history: %w", err)
	}

	return nil
}
