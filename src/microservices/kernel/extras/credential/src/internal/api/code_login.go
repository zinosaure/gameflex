package api

// SE CONNECTER AVEC LE NOM ET LE CODE, SANS LE MOT DE PASSE (`#914` ; le porteur, 2026-12-08 : « pouvoir se connecter
// qu'avec le OTP. Si on a activé le OTP on peut donc se connecter juste avec un username et le OTP pour valider la
// connexion […] au bout de 20 essaies le compte est bloqué et il faut le mot de passe pour débloquer. » ; ses réponses du
// 2026-12-09 : tout compte qui a la double authentification, d'office ; les limites d'aujourd'hui ; seule la connexion
// habituelle rouvre).
//
//   - POST /api/v1/auth/login/code {username, code} : un code de l'application d'un compte qui a la double
//     authentification ouvre la session (ou la question de la réactivation, grantSession). Les codes de secours restent
//     liés au mot de passe : ils ne valent qu'au second temps de la connexion habituelle.
//   - Les échecs comptent dans la limite d'aujourd'hui (login_limiter.go : 5 depuis une adresse, 20 pour le compte, puis
//     une attente qui double).
//   - `users.code_only_failures`, GARDÉ EN BASE pour qu'un redémarrage ou une mise à jour ne l'efface pas : au 20e code
//     faux, la connexion par code seul se ferme pour ce compte. La connexion habituelle (le mot de passe, puis le code)
//     la rouvre et remet le compteur à zéro (handleLoginMfa) ; une connexion par code seul réussie ne le remet pas à
//     zéro, sinon des essais glissés entre deux connexions du titulaire n'arriveraient jamais au blocage.
//   - UN SEUL REFUS pour tout — nom inconnu, compte qui attend son lien, root, compte sans double authentification, code
//     faux, code seul fermé : rien ne dit quels comptes existent ni lesquels ont un code. La cause se lit au journal.

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/mfa"
)

// codeOnlyMaxFailures — les codes faux après lesquels la connexion par code seul se ferme pour un compte.
const codeOnlyMaxFailures = 20

// POST /api/v1/auth/login/code — la connexion par le nom et le code de l'application.
func (server *Server) handleLoginCode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Code     string `json:"code"`
	}
	if !decodeBody(w, r, &body) {
		return
	}

	// TROP D'ÉCHECS : ATTENDRE, comme au mot de passe (handleLogin), avant de regarder le code.
	address := claimedClientAddress(r)
	if wait := server.logins.wait(body.Username, address); wait > 0 {
		minutes := int((wait + time.Minute - 1) / time.Minute)
		slog.Warn("login delayed", "username", body.Username, "how", "code", "from", address, "wait", wait.Round(time.Second))
		w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
		respondErrorCode(w, http.StatusTooManyRequests, "too_many_attempts", fmt.Sprintf("Too many failed sign-ins. Try again in %d minute(s).", minutes))

		return
	}

	// refuse — le même refus pour tout ; `counted` : un code faux d'un compte qui a la double authentification, qui
	// rapproche ce compte du blocage.
	refuse := func(reason string, counted int64) {
		server.logins.fail(body.Username, address)
		if counted != 0 {
			var failures int
			_, _ = server.db.Exec(`UPDATE users SET code_only_failures = code_only_failures + 1 WHERE id = ?`, counted)
			if server.db.QueryRow(`SELECT code_only_failures FROM users WHERE id = ?`, counted).Scan(&failures) == nil &&
				failures == codeOnlyMaxFailures {
				slog.Warn("code-only sign-in closed: the password reopens it", "username", body.Username, "failures", failures)
			}
		}
		slog.Warn("login refused", "username", body.Username, "how", "code", "reason", reason, "from", address, "origin", r.Header.Get("Origin"))
		respondErrorCode(w, http.StatusUnauthorized, "login_refused", "Invalid username or code.")
	}

	var userID int64
	var username, hashedPassword string
	var roleLevel, failures int
	err := server.db.QueryRow(`SELECT id, username, hashed_password, role_level, code_only_failures FROM users WHERE username = ?`,
		body.Username).Scan(&userID, &username, &hashedPassword, &roleLevel, &failures)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		refuse("no such account", 0)

		return
	case err != nil:
		slog.Error("login failed", "username", body.Username, "how", "code", "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	case hashedPassword == "":
		refuse("awaiting its invitation link", 0)

		return
	case roleLevel == auth.RoleRoot:
		refuse("root signs in with its password", 0)

		return
	case failures >= codeOnlyMaxFailures:
		refuse("code-only sign-in closed: the password reopens it", 0)

		return
	}

	record, err := server.loadMfa(userID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	if record == nil || !record.enabled {
		refuse("no two-step verification", 0)

		return
	}
	secret, ok := server.openSecret(userID, record)
	if !ok {
		refuse("no two-step verification", 0)

		return
	}
	step, ok := mfa.Verify(secret, body.Code, time.Now(), record.lastStep)
	if !ok {
		refuse("wrong code", userID)

		return
	}
	_, _ = server.db.Exec(`UPDATE user_mfa SET last_step = ? WHERE user_id = ?`, step, userID)
	server.grantSession(w, r, userID, username, "code", nil)
}

// reopenCodeOnly — la connexion habituelle a réussi (le mot de passe, puis le code) : la connexion par code seul se
// rouvre, son compteur repart de zéro.
func (server *Server) reopenCodeOnly(userID int64) {
	_, _ = server.db.Exec(`UPDATE users SET code_only_failures = 0 WHERE id = ? AND code_only_failures != 0`, userID)
}
