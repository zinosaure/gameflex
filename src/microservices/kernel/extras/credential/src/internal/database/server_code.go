package database

import (
	"database/sql"

	"gameflex/storage/remote"
)

// LE CODE D'UN SERVEUR FÉDÉRÉ (chantier 107) : calculé par remote.Code (gameflex/storage), rangé ici avec le serveur.
// ServerCode rend le code du lien, le premier que `taken` ne connaît pas encore.
func ServerCode(link string, taken func(code string) bool) string {
	return remote.Code(link, taken)
}

// TakenServerCode — ce code est-il déjà celui d'un serveur enregistré ?
func TakenServerCode(db *sql.DB) func(string) bool {
	return func(code string) bool {
		var found int

		return db.QueryRow(`SELECT 1 FROM federation_servers WHERE code = ?`, code).Scan(&found) == nil
	}
}

// backfillServerCodes donne leur code aux serveurs enregistrés avant la colonne.
func backfillServerCodes(db *sql.DB) error {
	rows, err := db.Query(`SELECT id, link FROM federation_servers WHERE code = '' ORDER BY id`)
	if err != nil {
		return err
	}
	type pending struct {
		id   int64
		link string
	}
	var missing []pending
	for rows.Next() {
		var item pending
		if err := rows.Scan(&item.id, &item.link); err != nil {
			rows.Close()
			return err
		}
		missing = append(missing, item)
	}
	rows.Close()
	for _, item := range missing {
		if _, err := db.Exec(`UPDATE federation_servers SET code = ? WHERE id = ?`, ServerCode(item.link, TakenServerCode(db)), item.id); err != nil {
			return err
		}
	}

	return nil
}

// AccountCode rend le code d'un compte fédéré (remote.AccountCode) : le lien et le nom du compte là-bas.
func AccountCode(link, account string, taken func(code string) bool) string {
	return remote.AccountCode(link, account, taken)
}
