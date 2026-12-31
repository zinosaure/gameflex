package api

// LES DONNÉES D'UTILISATION (chantier 109, `#989` ; le porteur, 2026-12-24 : « un dashboard où on retrouve toutes les
// données d'utilisation d'un joueur et le serveur en entier ») : ce que l'historique des parties (play_history) dit d'un
// compte, ou de tout le serveur, sur une période. Ses réponses du 2026-12-25 : « Admin pour tout le monde et
// l'utilisateur ses données » ; une partie chez un serveur ami « compte sur le serveur fédéré », qui « renvoie aussi
// ces données là » (la page les lit chez lui, avec la session du compte de là-bas : la route est ouverte aux autres
// pages) ; « c'est à partir de maintenant. Et l'admin peut réinitialiser les données si besoin ».
//
//	GET    /api/v1/history/usage             les miennes : le total, le temps de jeu heure par heure, mes jeux, mes
//	                                          consoles, mes parties une à une
//	GET    /api/v1/history/recent            mes derniers jeux, chacun par sa dernière partie (l'accueil, `#1039`)
//	GET    /api/v1/history/played            mon temps de jeu à chaque sauvegarde d'un jeu (history_played.go)
//	GET    /api/v1/users/usage               (administration) tout le serveur : le total, le temps de jeu heure par
//	                                          heure, ses jeux, ses consoles, un membre par ligne
//	GET    /api/v1/users/{id}/usage          (administration) celles d'un membre, comme les miennes
//	DELETE /api/v1/users/usage               (administration) les effacer pour tout le serveur
//	DELETE /api/v1/users/{id}/usage          (administration) les effacer pour un membre
//	GET, PUT /api/v1/users/usage/settings    (administration) ce que ce serveur retient (usageKept)
//	POST   /internal/history/close           (le kernel) fermer les lignes qu'une page n'a pas fermées
//
// LA PÉRIODE (le porteur, 2026-12-26 : « Remplace la période par skeleton Calendar/Date ») : `from` et `to`, deux
// jours AAAA-MM-JJ, le dernier compris, comme le calendrier de la page les rend ; l'un ou l'autre peut manquer (rien :
// toutes les parties). Une partie compte dans la période où elle a commencé. UN JOUR EST CELUI DE QUI REGARDE (`#1050`) : la page
// envoie l'instant où il commence chez elle, et celui où finit le dernier (`from`, `to`, en RFC 3339) ; un jour écrit seul est
// compté en UTC, comme les dates de la base.
//
// LE TEMPS DE JEU HEURE PAR HEURE (`hours`, le graphique de la page) : les heures où une partie a commencé, avec le temps de ces
// parties. L'heure est en UTC : c'est la page qui en fait les jours, les semaines ou les mois de qui regarde.
//
// Une ligne de l'historique est la partie d'UNE page (celle qui l'a lancée, une qui l'a rejointe, ou qui la regarde) :
// son temps, et les octets qu'elle a reçus. Une ligne encore ouverte est une partie en cours : elle compte jusqu'à
// maintenant. REGARDER N'EST PAS JOUER : ces lignes ont leur compte à part (`watched`), et n'entrent ni dans le temps de
// jeu, ni dans les jeux et les consoles joués ; les octets reçus, eux, comptent tous.
//
// CE QUE LE SERVEUR RETIENT SE CHOISIT (`#930` ; le porteur, 2026-12-09 : « dans l'admin, on pourra choisir quelle
// information récupérer des joueurs ou pas ») : ses parties, celles qu'on rejoint, celles qu'on regarde, les octets reçus.
// Ce qui est éteint ne s'écrit pas ; ce qui l'était déjà reste, jusqu'à ce qu'on l'efface.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gameflex/credential/internal/auth"
)

// usageSessionsShown — les parties d'un compte, une à une : les plus récentes.
const usageSessionsShown = 100

// usageDay — le format d'un jour de la période.
const usageDay = "2006-01-02"

type usageTotals struct {
	Sessions int64 `json:"sessions"`
	Seconds  int64 `json:"seconds"`
	Bytes    int64 `json:"bytes"`
	// Measured — les parties dont la page a dit les octets reçus : les autres datent d'avant la mesure.
	Measured int64 `json:"measured"`
	Games    int64 `json:"games"`
	Consoles int64 `json:"consoles"`
	// Joined — parmi elles, celles d'un autre joueur, rejointes ; Watched — à côté, celles qu'on a regardées.
	Joined  usageShare `json:"joined"`
	Watched usageShare `json:"watched"`
	// Players — les comptes qui ont joué (le serveur seulement).
	Players int64 `json:"players,omitempty"`
}

type usageShare struct {
	Sessions int64 `json:"sessions"`
	Seconds  int64 `json:"seconds"`
}

type usageGame struct {
	ConsoleID  string `json:"console_id"`
	Reference  string `json:"reference"`
	Title      any    `json:"title"`
	Sessions   int64  `json:"sessions"`
	Seconds    int64  `json:"seconds"`
	Bytes      int64  `json:"bytes"`
	LastPlayed any    `json:"last_played"`
}

type usageConsole struct {
	ConsoleID  string `json:"console_id"`
	Sessions   int64  `json:"sessions"`
	Seconds    int64  `json:"seconds"`
	Bytes      int64  `json:"bytes"`
	LastPlayed any    `json:"last_played"`
}

type usageSession struct {
	ID        int64  `json:"id"`
	ConsoleID string `json:"console_id"`
	Reference string `json:"reference"`
	Title     any    `json:"title"`
	Role      string `json:"role"`
	StartedAt any    `json:"started_at"`
	EndedAt   any    `json:"ended_at"`
	Seconds   int64  `json:"seconds"`
	Bytes     any    `json:"bytes"`
}

// usageHour — une heure (son début, en UTC) et le temps des parties qui y ont commencé.
type usageHour struct {
	At      string `json:"at"`
	Seconds int64  `json:"seconds"`
}

type usageMember struct {
	UserID      int64  `json:"user_id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Sessions    int64  `json:"sessions"`
	Seconds     int64  `json:"seconds"`
	Bytes       int64  `json:"bytes"`
	LastPlayed  any    `json:"last_played"`
}

type usageResponse struct {
	// From, To — la période demandée, ses deux jours compris ; vides : sans borne.
	From string `json:"from"`
	To   string `json:"to"`
	// Kept — ce que ce serveur retient en ce moment : la page ne dit pas « 0 » de ce qui ne se compte pas.
	Kept     usageKept      `json:"kept"`
	Totals   usageTotals    `json:"totals"`
	Hours    []usageHour    `json:"hours"`
	Games    []usageGame    `json:"games"`
	Consoles []usageConsole `json:"consoles"`
	// Sessions — d'un compte ; Members — du serveur.
	Sessions []usageSession `json:"sessions,omitempty"`
	Members  []usageMember  `json:"members,omitempty"`
}

// usageSeconds — la durée d'une ligne, en secondes : jusqu'à sa fin, ou jusqu'à maintenant pour une partie en cours.
// ARRONDIE : la différence de deux jours juliens tombe à quelques cent millièmes de seconde, et la couper en perdait une (59 s
// pour une minute).
const usageSeconds = `CAST(ROUND(MAX(0, (julianday(COALESCE(ended_at, ?)) - julianday(started_at)) * 86400)) AS INTEGER)`

// usageKept — CE QUE CE SERVEUR RETIENT DE SES JOUEURS, un interrupteur chacun, tous allumés au départ : ses propres parties,
// celles d'un autre qu'on rejoint, celles qu'on regarde, et les octets reçus. Dans la table `settings` de la base des
// comptes : effacer les données d'utilisation ne touche pas au choix.
type usageKept struct {
	Played   bool `json:"played"`
	Joined   bool `json:"joined"`
	Watched  bool `json:"watched"`
	Received bool `json:"received"`
}

// usageKeptKey — sa clé, une valeur JSON.
const usageKeptKey = "usage_kept"

func (kept usageKept) keeps(role string) bool {
	switch role {
	case roleOwner:
		return kept.Played
	case rolePlayer:
		return kept.Joined
	}

	return kept.Watched
}

func (server *Server) usageKept() (usageKept, error) {
	kept := usageKept{Played: true, Joined: true, Watched: true, Received: true}
	var stored string
	err := server.db.QueryRow(`SELECT value FROM settings WHERE key = ?`, usageKeptKey).Scan(&stored)
	if errors.Is(err, sql.ErrNoRows) {
		return kept, nil
	}
	if err != nil {
		return kept, err
	}

	return kept, json.Unmarshal([]byte(stored), &kept)
}

// handleGetUsageSettings — GET /api/v1/users/usage/settings (administration).
func (server *Server) handleGetUsageSettings(w http.ResponseWriter, _ *http.Request, _ auth.Principal) {
	kept, err := server.usageKept()
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, kept)
}

// handlePutUsageSettings — PUT /api/v1/users/usage/settings (administration) : un réglage que la demande ne nomme pas
// garde sa valeur.
func (server *Server) handlePutUsageSettings(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	kept, err := server.usageKept()
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if !decodeBody(w, r, &kept) {
		return
	}
	encoded, err := json.Marshal(kept)
	if err == nil {
		_, err = server.db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, usageKeptKey, string(encoded))
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	slog.Info("usage data settings", "by", principal.Username, "played", kept.Played, "joined", kept.Joined, "watched", kept.Watched, "received", kept.Received)
	respondItem(w, http.StatusOK, kept)
}

// usageScope — les lignes que la réponse compte : la période, et un compte ou tout le serveur (0). `played` : les parties
// jouées seulement, sans celles qu'on n'a fait que regarder.
type usageScope struct {
	userID int64
	period usagePeriod
	now    string
	played bool
}

// usagePeriod — ce qui a été demandé (`from`, `to`), et les bornes à l'heure de la base : le début compris, la fin exclue ; vides
// quand la période n'a pas de borne de ce côté.
type usagePeriod struct {
	from, to     string
	start, until string
}

func (scope usageScope) where() (string, []any) {
	clauses, args := []string{"started_at IS NOT NULL"}, []any{}
	if scope.userID > 0 {
		clauses, args = append(clauses, "user_id = ?"), append(args, scope.userID)
	}
	if scope.played {
		clauses, args = append(clauses, "role <> ?"), append(args, roleSpectator)
	}
	// Les débuts s'écrivent « AAAA-MM-JJ HH:MM:SS… » : ils se comparent en texte.
	if scope.period.start != "" {
		clauses, args = append(clauses, "started_at >= ?"), append(args, scope.period.start)
	}
	if scope.period.until != "" {
		clauses, args = append(clauses, "started_at < ?"), append(args, scope.period.until)
	}

	return " WHERE " + strings.Join(clauses, " AND "), args
}

// query — une requête de la portée : la durée prend l'heure de maintenant, puis viennent les filtres.
func (scope usageScope) query(db *sql.DB, selection, rest string) (*sql.Rows, error) {
	where, args := scope.where()

	return db.Query(selection+" FROM usage.play_history"+where+" "+rest, append([]any{scope.now}, args...)...)
}

// usageOf — ce que dit l'historique, pour un compte (avec ses parties) ou pour le serveur (avec ses membres).
func (server *Server) usageOf(userID int64, period usagePeriod) (usageResponse, error) {
	all := usageScope{userID: userID, period: period, now: now()}
	scope := all
	scope.played = true
	answer := usageResponse{From: period.from, To: period.to, Hours: []usageHour{}, Games: []usageGame{}, Consoles: []usageConsole{}}
	var err error
	if answer.Kept, err = server.usageKept(); err != nil {
		return answer, err
	}

	rows, err := scope.query(server.db, `SELECT COUNT(*), COALESCE(SUM(`+usageSeconds+`), 0),
		COALESCE(SUM(bytes_received IS NOT NULL), 0),
		COUNT(DISTINCT console_id || '/' || reference), COUNT(DISTINCT console_id), COUNT(DISTINCT user_id)`, "")
	if err != nil {
		return answer, err
	}
	totals := &answer.Totals
	var players int64
	if rows.Next() {
		err = rows.Scan(&totals.Sessions, &totals.Seconds, &totals.Measured, &totals.Games, &totals.Consoles, &players)
	}
	rows.Close()
	if err != nil {
		return answer, err
	}
	if userID == 0 {
		totals.Players = players
	}

	// Par rôle : les parties rejointes, celles qu'on a regardées ; et les octets de toutes les lignes.
	rows, err = all.query(server.db, `SELECT COALESCE(SUM(`+usageSeconds+`), 0), role, COUNT(*), COALESCE(SUM(bytes_received), 0)`, "GROUP BY role")
	if err != nil {
		return answer, err
	}
	for rows.Next() {
		var role string
		var share usageShare
		var bytes int64
		if err := rows.Scan(&share.Seconds, &role, &share.Sessions, &bytes); err != nil {
			rows.Close()
			return answer, err
		}
		totals.Bytes += bytes
		switch role {
		case rolePlayer:
			totals.Joined = share
		case roleSpectator:
			totals.Watched = share
		}
	}
	rows.Close()

	// Le temps de jeu, heure par heure.
	rows, err = scope.query(server.db, `SELECT COALESCE(SUM(`+usageSeconds+`), 0), strftime('%Y-%m-%dT%H:00:00Z', started_at) AS hour`, "GROUP BY hour ORDER BY hour")
	if err != nil {
		return answer, err
	}
	for rows.Next() {
		var hour usageHour
		if err := rows.Scan(&hour.Seconds, &hour.At); err != nil {
			rows.Close()
			return answer, err
		}
		answer.Hours = append(answer.Hours, hour)
	}
	rows.Close()

	// Ses jeux : du plus joué au moins joué. Le titre est le dernier connu (un jeu renommé garde le sien).
	rows, err = scope.query(server.db, `SELECT console_id, reference, MAX(title), COUNT(*), COALESCE(SUM(`+usageSeconds+`), 0),
		COALESCE(SUM(COALESCE(bytes_received, 0)), 0), MAX(started_at)`, "GROUP BY console_id, reference ORDER BY 5 DESC, 4 DESC")
	if err != nil {
		return answer, err
	}
	for rows.Next() {
		var game usageGame
		var title, last sql.NullString
		if err := rows.Scan(&game.ConsoleID, &game.Reference, &title, &game.Sessions, &game.Seconds, &game.Bytes, &last); err != nil {
			rows.Close()
			return answer, err
		}
		game.Title, game.LastPlayed = text(title), isoDatetime(last)
		answer.Games = append(answer.Games, game)
	}
	rows.Close()

	rows, err = scope.query(server.db, `SELECT console_id, COUNT(*), COALESCE(SUM(`+usageSeconds+`), 0),
		COALESCE(SUM(COALESCE(bytes_received, 0)), 0), MAX(started_at)`, "GROUP BY console_id ORDER BY 3 DESC, 2 DESC")
	if err != nil {
		return answer, err
	}
	for rows.Next() {
		var entry usageConsole
		var last sql.NullString
		if err := rows.Scan(&entry.ConsoleID, &entry.Sessions, &entry.Seconds, &entry.Bytes, &last); err != nil {
			rows.Close()
			return answer, err
		}
		entry.LastPlayed = isoDatetime(last)
		answer.Consoles = append(answer.Consoles, entry)
	}
	rows.Close()

	if userID > 0 {
		return answer, server.usageSessions(all, &answer)
	}

	return answer, server.usageMembers(all, &answer)
}

// usageSessions — les parties d'un compte, une à une, de la plus récente.
func (server *Server) usageSessions(scope usageScope, answer *usageResponse) error {
	rows, err := scope.query(server.db, `SELECT id, console_id, reference, title, role, started_at, ended_at, `+usageSeconds+`, bytes_received`,
		"ORDER BY started_at DESC, id DESC LIMIT "+strconv.Itoa(usageSessionsShown))
	if err != nil {
		return err
	}
	defer rows.Close()

	answer.Sessions = []usageSession{}
	for rows.Next() {
		var entry usageSession
		var title, started, ended sql.NullString
		var received sql.NullInt64
		if err := rows.Scan(&entry.ID, &entry.ConsoleID, &entry.Reference, &title, &entry.Role, &started, &ended, &entry.Seconds, &received); err != nil {
			return err
		}
		entry.Title, entry.StartedAt, entry.EndedAt, entry.Bytes = text(title), isoDatetime(started), isoDatetime(ended), nullableInt(received)
		answer.Sessions = append(answer.Sessions, entry)
	}

	return rows.Err()
}

// usageMembers — un membre par ligne, du plus joueur : ses parties et son temps de jeu, et tout ce qu'il a reçu. Qui n'a
// fait que regarder y est aussi, sans temps de jeu ; qui n'a rien fait sur la période n'y est pas.
func (server *Server) usageMembers(scope usageScope, answer *usageResponse) error {
	// Les colonnes de l'historique n'ont pas de nom commun avec celles des comptes, sauf `id` : seul celui-là se qualifie.
	where, args := scope.where()
	rows, err := server.db.Query(`SELECT users.id, users.username, users.display_name, COALESCE(SUM(role <> ?), 0),
		COALESCE(SUM(CASE WHEN role <> ? THEN `+usageSeconds+` ELSE 0 END), 0), COALESCE(SUM(COALESCE(bytes_received, 0)), 0), MAX(started_at)
		FROM usage.play_history JOIN users ON users.id = play_history.user_id`+where+`
		GROUP BY users.id ORDER BY 5 DESC, 4 DESC, 7 DESC`, append([]any{roleSpectator, roleSpectator, scope.now}, args...)...)
	if err != nil {
		return err
	}
	defer rows.Close()

	answer.Members = []usageMember{}
	for rows.Next() {
		var member usageMember
		var last sql.NullString
		if err := rows.Scan(&member.UserID, &member.Username, &member.DisplayName, &member.Sessions, &member.Seconds, &member.Bytes, &last); err != nil {
			return err
		}
		member.LastPlayed = isoDatetime(last)
		answer.Members = append(answer.Members, member)
	}

	return rows.Err()
}

// usagePeriodOf — la période demandée (`from`, `to`) ; faux, avec la réponse qui le dit, pour un jour illisible ou une
// période à l'envers.
func usagePeriodOf(w http.ResponseWriter, r *http.Request) (usagePeriod, bool) {
	period := usagePeriod{from: strings.TrimSpace(r.URL.Query().Get("from")), to: strings.TrimSpace(r.URL.Query().Get("to"))}
	var err error
	if period.start, err = usageBound(period.from, 0); err == nil {
		period.until, err = usageBound(period.to, 1)
	}
	if err != nil {
		respondErrorCode(w, http.StatusUnprocessableEntity, "bad_request", "A day is written YYYY-MM-DD.")
		return period, false
	}
	if period.start != "" && period.until != "" && period.start >= period.until {
		respondErrorCode(w, http.StatusUnprocessableEntity, "bad_request", "The period ends before it starts.")
		return period, false
	}

	return period, true
}

// usageBound — une borne à l'heure de la base : un instant tel quel, un jour à son début, ou à celui d'après (`days`) quand il
// ferme la période.
func usageBound(value string, days int) (string, error) {
	if value == "" {
		return "", nil
	}
	if instant, err := time.Parse(time.RFC3339, value); err == nil {
		return instant.UTC().Format(time.DateTime), nil
	}
	day, err := time.Parse(usageDay, value)
	if err != nil {
		return "", err
	}

	return day.AddDate(0, 0, days).Format(time.DateTime), nil
}

func (server *Server) respondUsage(w http.ResponseWriter, r *http.Request, userID int64) {
	period, ok := usagePeriodOf(w, r)
	if !ok {
		return
	}
	answer, err := server.usageOf(userID, period)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, answer)
}

// handleMyUsage — GET /api/v1/history/usage : les miennes.
func (server *Server) handleMyUsage(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	server.respondUsage(w, r, principal.ID)
}

// recentGamesShown — les derniers jeux que l'accueil reçoit : il en montre cinq, ceux qui sont encore là.
const recentGamesShown = 10

// recentGame — un jeu, et sa dernière partie : quand elle a commencé, et ce qu'elle a duré.
type recentGame struct {
	ConsoleID string `json:"console_id"`
	Reference string `json:"reference"`
	Title     any    `json:"title"`
	StartedAt any    `json:"started_at"`
	Seconds   int64  `json:"seconds"`
}

// handleRecentGames — GET /api/v1/history/recent : LES DERNIERS JEUX (chantier 111, `#1039`), du plus récent au plus ancien, chacun
// une fois. Regarder n'est pas jouer ; ce que le serveur ne retient pas n'y est pas, et `kept` le dit à la page.
func (server *Server) handleRecentGames(w http.ResponseWriter, _ *http.Request, principal auth.Principal) {
	answer := struct {
		Kept  bool         `json:"kept"`
		Games []recentGame `json:"games"`
	}{Games: []recentGame{}}
	kept, err := server.usageKept()
	if err == nil {
		answer.Kept = kept.Played || kept.Joined
		answer.Games, err = server.recentGames(principal.ID)
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, answer)
}

// recentGames — SQLite rend, avec MAX(started_at), les autres colonnes de cette ligne-là : la dernière partie de chaque jeu.
func (server *Server) recentGames(userID int64) ([]recentGame, error) {
	games := []recentGame{}
	rows, err := usageScope{userID: userID, played: true, now: now()}.query(server.db,
		`SELECT `+usageSeconds+`, console_id, reference, title, MAX(started_at)`,
		"GROUP BY console_id, reference ORDER BY 5 DESC LIMIT "+strconv.Itoa(recentGamesShown))
	if err != nil {
		return games, err
	}
	defer rows.Close()

	for rows.Next() {
		var game recentGame
		var title, started sql.NullString
		if err := rows.Scan(&game.Seconds, &game.ConsoleID, &game.Reference, &title, &started); err != nil {
			return games, err
		}
		game.Title, game.StartedAt = text(title), isoDatetime(started)
		games = append(games, game)
	}

	return games, rows.Err()
}

// handleServerUsage — GET /api/v1/users/usage : tout le serveur (administration).
func (server *Server) handleServerUsage(w http.ResponseWriter, r *http.Request, _ auth.Principal) {
	server.respondUsage(w, r, 0)
}

// handleMemberUsage — GET /api/v1/users/{id}/usage : celles d'un membre (administration).
func (server *Server) handleMemberUsage(w http.ResponseWriter, r *http.Request, _ auth.Principal) {
	id, ok := server.usageMember(w, r)
	if !ok {
		return
	}
	server.respondUsage(w, r, id)
}

// usageMember — le membre que nomme l'adresse, ou la réponse qui dit qu'il n'existe pas.
func (server *Server) usageMember(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err == nil {
		err = server.db.QueryRow(`SELECT id FROM users WHERE id = ?`, id).Scan(&id)
	}
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return 0, false
	}

	return id, true
}

// handleResetServerUsage — DELETE /api/v1/users/usage : tout l'historique du serveur (administration).
func (server *Server) handleResetServerUsage(w http.ResponseWriter, _ *http.Request, principal auth.Principal) {
	server.resetUsage(w, principal, 0)
}

// handleResetMemberUsage — DELETE /api/v1/users/{id}/usage : l'historique d'un membre (administration).
func (server *Server) handleResetMemberUsage(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, ok := server.usageMember(w, r)
	if !ok {
		return
	}
	server.resetUsage(w, principal, id)
}

func (server *Server) resetUsage(w http.ResponseWriter, principal auth.Principal, userID int64) {
	query, args := `DELETE FROM usage.play_history`, []any{}
	if userID > 0 {
		query, args = query+` WHERE user_id = ?`, append(args, userID)
	}
	result, err := server.db.Exec(query, args...)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	removed, _ := result.RowsAffected()
	slog.Info("usage data reset", "by", principal.Username, "user_id", userID, "removed", removed)
	respondItem(w, http.StatusOK, map[string]int64{"removed": removed})
}

// handleCloseHistory — POST /internal/history/close (le kernel) : les lignes qu'une page n'a pas fermées (un onglet
// tué, un téléphone qui coupe l'application). `session_id` : celles d'une partie qui vient de finir. `running` : au
// démarrage du kernel, celles de toutes les parties qui ne tournent plus.
func (server *Server) handleCloseHistory(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		SessionID string   `json:"session_id"`
		Running   []string `json:"running"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	var closed int64
	var err error
	if body.SessionID != "" {
		closed, err = server.CloseSessionHistory(body.SessionID)
	} else {
		closed, err = server.CloseStoppedHistory(body.Running)
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, map[string]int64{"closed": closed})
}

// CloseSessionHistory — fermer les lignes encore ouvertes d'une partie finie ; le téléphone l'appelle directement.
func (server *Server) CloseSessionHistory(sessionID string) (int64, error) {
	result, err := server.db.Exec(`UPDATE usage.play_history SET ended_at = ? WHERE go_session_id = ? AND ended_at IS NULL`, now(), sessionID)
	if err != nil {
		return 0, err
	}

	return result.RowsAffected()
}

// CloseStoppedHistory — fermer les lignes ouvertes de toutes les parties qui ne sont pas dans `running` : celles qu'un
// kernel arrêté n'a pas pu fermer, et celles d'une page d'avant ce chantier. Leur fin est inconnue : elles se ferment
// à leur début, sans temps de jeu. Fermées maintenant, une partie de l'ancienne page restée ouverte en août compterait
// quatre mois de jeu (vu sur la base de la dev le 2026-12-26).
func (server *Server) CloseStoppedHistory(running []string) (int64, error) {
	query, args := `UPDATE usage.play_history SET ended_at = COALESCE(started_at, ?) WHERE ended_at IS NULL`, []any{now()}
	if len(running) > 0 {
		query += ` AND (go_session_id IS NULL OR go_session_id NOT IN (?` + strings.Repeat(", ?", len(running)-1) + `))`
		for _, id := range running {
			args = append(args, id)
		}
	}
	result, err := server.db.Exec(query, args...)
	if err != nil {
		return 0, err
	}

	return result.RowsAffected()
}
