package api

// LE TEMPS DE JEU QU'ON AVAIT À UN MOMENT (chantier 114, `#1066` ; le porteur, 2026-12-29 : une sauvegarde dit « son temps de
// jeu, puis sa date » au lieu de « Emplacement 1 ») : la somme de mes parties d'un jeu jusqu'à la date de chaque sauvegarde.
// Rien ne s'enregistre de plus : la date est celle du fichier, et l'historique (play_history) tient les parties — les
// sauvegardes déjà faites ont donc le leur. Une partie commencée avant ce moment compte jusqu'à lui ; regarder n'est pas
// jouer. Ce que le serveur ne retient pas, ou qu'on a effacé, donne zéro : la page montre alors la date seule.
//
//	GET /api/v1/history/played?console_id=&reference=&until=<RFC 3339>&until=…  → { "seconds": [1200, 8640, …] }
//
// Une durée par `until`, dans l'ordre demandé. Comme le reste de l'historique, la route est ouverte aux autres pages : un jeu
// d'un serveur ami a ses parties, et ses sauvegardes, chez lui.

import (
	"database/sql"
	"net/http"

	"gameflex/credential/internal/auth"
)

// playedMoments — les moments d'une demande : un jeu a dix emplacements, sa sauvegarde à la sortie comprise.
const playedMoments = 32

// handlePlayed — GET /api/v1/history/played.
func (server *Server) handlePlayed(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	query := r.URL.Query()
	console, reference, moments := query.Get("console_id"), query.Get("reference"), query["until"]
	if console == "" || reference == "" || len(moments) == 0 || len(moments) > playedMoments {
		respondErrorCode(w, http.StatusUnprocessableEntity, "bad_request", "console_id, reference and 1 to 32 until are required.")
		return
	}
	answer := struct {
		Seconds []int64 `json:"seconds"`
	}{Seconds: make([]int64, len(moments))}

	for index, moment := range moments {
		until, err := usageBound(moment, 1)
		if err != nil {
			respondErrorCode(w, http.StatusUnprocessableEntity, "bad_request", "until is written in RFC 3339.")
			return
		}
		if answer.Seconds[index], err = playedUntil(server.db, principal.ID, console, reference, until); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
	}
	respondItem(w, http.StatusOK, answer)
}

// playedUntil — les secondes jouées à un jeu avant `until`, à l'heure de la base. Une partie en cours compte jusqu'à maintenant.
func playedUntil(db *sql.DB, userID int64, console, reference, until string) (int64, error) {
	var seconds int64
	err := db.QueryRow(`SELECT CAST(ROUND(COALESCE(SUM(MAX(0, (julianday(MIN(COALESCE(ended_at, ?), ?)) - julianday(started_at)) * 86400)), 0)) AS INTEGER)
		FROM usage.play_history WHERE user_id = ? AND console_id = ? AND reference = ? AND role <> ? AND started_at < ?`,
		now(), until, userID, console, reference, roleSpectator, until).Scan(&seconds)

	return seconds, err
}
