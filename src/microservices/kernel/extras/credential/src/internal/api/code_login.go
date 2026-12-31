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
//   - L'OTP D'UN AUTRE SERVEUR, qui rejoignait celui-ci avec le même nom et le même code (chantier 107), est parti (le
//     porteur, 2026-12-23) : un autre serveur rejoint un compte par le code de « Fédérer mon compte » seulement.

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

	userID, username, err := server.codeOnlyAccount(body.Username, body.Code, claimedClientAddress(r), "code", r.Header.Get("Origin"))
	var throttled ThrottledError
	switch {
	case errors.As(err, &throttled):
		minutes := int((throttled.Wait + time.Minute - 1) / time.Minute)
		w.Header().Set("Retry-After", strconv.Itoa(int(throttled.Wait.Seconds())+1))
		respondErrorCode(w, http.StatusTooManyRequests, "too_many_attempts", fmt.Sprintf("Too many failed sign-ins. Try again in %d minute(s).", minutes))
	case errors.Is(err, errCodeOnlyRefused):
		respondErrorCode(w, http.StatusUnauthorized, "login_refused", "Invalid username or code.")
	case err != nil:
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
	default:
		server.grantSession(w, r, userID, username, "code", nil)
	}
}

// errCodeOnlyRefused — le refus unique du nom et du code seuls.
var errCodeOnlyRefused = errors.New("invalid username or code")

// codeOnlyAccount — LE COMPTE QUE CE NOM ET CE CODE DE SON APPLICATION OUVRENT, sans mot de passe : la connexion par code
// seul (handleLoginCode). L'attente de la limite d'aujourd'hui (ThrottledError) avant de regarder le code, puis le refus
// unique (errCodeOnlyRefused) — un code faux d'un compte qui a la double authentification le rapproche du blocage. `how`
// le dit au journal (`code`), `origin` aussi.
func (server *Server) codeOnlyAccount(name, code, address, how, origin string) (int64, string, error) {
	server.guesses.Lock()
	defer server.guesses.Unlock()
	if wait := server.logins.wait(name, address); wait > 0 {
		slog.Warn("login delayed", "username", name, "how", how, "from", address, "wait", wait.Round(time.Second))

		return 0, "", ThrottledError{Wait: wait}
	}

	// refuse — le même refus pour tout ; `counted` : un code faux d'un compte qui a la double authentification, qui
	// rapproche ce compte du blocage.
	refuse := func(reason string, counted int64) (int64, string, error) {
		server.logins.fail(name, address)
		if counted != 0 {
			var failures int
			_, _ = server.db.Exec(`UPDATE users SET code_only_failures = code_only_failures + 1 WHERE id = ?`, counted)
			if server.db.QueryRow(`SELECT code_only_failures FROM users WHERE id = ?`, counted).Scan(&failures) == nil &&
				failures == codeOnlyMaxFailures {
				slog.Warn("code-only sign-in closed: the password reopens it", "username", name, "failures", failures)
			}
		}
		slog.Warn("login refused", "username", name, "how", how, "reason", reason, "from", address, "origin", origin)

		return 0, "", errCodeOnlyRefused
	}

	var userID int64
	var username, hashedPassword string
	var roleLevel, failures int
	err := server.db.QueryRow(`SELECT id, username, hashed_password, role_level, code_only_failures FROM users WHERE username = ?`,
		name).Scan(&userID, &username, &hashedPassword, &roleLevel, &failures)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return refuse("no such account", 0)
	case err != nil:
		slog.Error("login failed", "username", name, "how", how, "error", err)

		return 0, "", err
	case hashedPassword == "":
		return refuse("awaiting its invitation link", 0)
	case roleLevel == auth.RoleRoot:
		return refuse("root signs in with its password", 0)
	case failures >= codeOnlyMaxFailures:
		return refuse("code-only sign-in closed: the password reopens it", 0)
	}

	record, err := server.loadMfa(userID)
	if err != nil {
		return 0, "", err
	}
	if record == nil || !record.enabled {
		return refuse("no two-step verification", 0)
	}
	secret, ok := server.openSecret(userID, record)
	if !ok {
		return refuse("no two-step verification", 0)
	}
	step, ok := mfa.Verify(secret, code, time.Now(), record.lastStep)
	if !ok {
		return refuse("wrong code", userID)
	}
	_, _ = server.db.Exec(`UPDATE user_mfa SET last_step = ? WHERE user_id = ?`, step, userID)

	return userID, username, nil
}

// reopenCodeOnly — la connexion habituelle a réussi (le mot de passe, puis le code) : la connexion par code seul se
// rouvre, son compteur repart de zéro.
func (server *Server) reopenCodeOnly(userID int64) {
	_, _ = server.db.Exec(`UPDATE users SET code_only_failures = 0 WHERE id = ? AND code_only_failures != 0`, userID)
}
