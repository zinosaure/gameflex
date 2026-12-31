package api

// « CE SERVEUR PEUT M'ADMINISTRER », PAR FÉDÉRER MON COMPTE (le porteur, 2026-12-25 : « Je pense que c'est mieux de
// mettre "Ce serveur peut m'admistrer" dans fédérer mon compte. C'est mieux comme ça, parce que là au moins on saura qui
// fait des modifications sur le serveur et si le joueur n'est pas admin de base alors le switch sera grissé. »). Elle
// remplace l'administration par le jumelage (chantier 107, journal 1259).
//
// L'interrupteur vit sur la connexion (`account_tokens.remote_admin`) : choisi avec le code de Fédérer mon compte
// (pairing.go), changé ensuite sur la page de la connexion (account_tokens.go). Il ne vaut que pour un compte
// administrateur, jamais root, qui ne se connecte que d'ici. Depuis le serveur ou l'appareil de cette connexion, la page
// demande ici une session d'administration avec la session que la connexion lui ouvre déjà pour jouer : à SON compte,
// ce sont ses modifications. Quand la connexion exige le code PIN de fédération, il se tape à chaque ouverture, avec les
// essais comptés du lancement (pin.go). LoadToken la revérifie à chaque requête, le kernel aussi (sa copie des comptes) :
// l'interrupteur coupé, la connexion révoquée, le compte rétrogradé, elle ne vaut plus.
//
// Elle reste une session d'ailleurs (Federated) : elle administre le serveur, pas le compte (ni son mot de passe, ni ses
// connexions, ni son code PIN).

import (
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"gameflex/credential/internal/auth"
)

// remoteAdminLifetime — une session d'administration à distance ; la page en redemande une à la prochaine ouverture des
// Réglages avancés. Ce n'est pas sa protection : l'interrupteur l'est, revérifié à chaque requête.
const remoteAdminLifetime = 12 * time.Hour

// mayAdministerFromAfar — un compte de ce rang peut-il être administré d'ailleurs ? Un administrateur, jamais root.
func mayAdministerFromAfar(roleLevel int) bool {
	return roleLevel == auth.RoleAdmin
}

// refuseRemoteAdmin — l'interrupteur demandé par un compte qui ne peut pas l'allumer : 403 `remoteAdminNotAdmin`. Rend
// vrai s'il a refusé. Couper reste toujours permis.
func refuseRemoteAdmin(w http.ResponseWriter, principal auth.Principal, wanted bool) bool {
	if !wanted || mayAdministerFromAfar(principal.RoleLevel) {
		return false
	}
	respondErrorCode(w, http.StatusForbidden, "remoteAdminNotAdmin", "Only an admin account can be administered from another server.")

	return true
}

// handleRemoteAdminSession — POST /api/v1/auth/me/admin-session {pin} : la session d'administration de la connexion qui
// a ouvert cette session-ci. 403 `remote_admin_off` quand elle ne le permet pas (l'interrupteur coupé, ou un compte qui
// n'administre pas ici) ; les refus du code PIN, comme au lancement (respondPinVerdict).
func (server *Server) handleRemoteAdminSession(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if !principal.Federated || principal.Connection == 0 {
		respondErrorCode(w, http.StatusForbidden, "remote_admin_off", "Only a connection to this account administers it from another server.")

		return
	}
	var body struct {
		Pin string `json:"pin"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	var (
		allowed        bool
		fed            string
		role, sessions int
	)
	err := server.db.QueryRow(`SELECT t.remote_admin = 1, substr(t.token, 1, 8), u.role_level, u.session_generation
		FROM account_tokens t JOIN users u ON u.id = t.user_id WHERE t.id = ? AND t.user_id = ?`,
		principal.Connection, principal.ID).Scan(&allowed, &fed, &role, &sessions)
	if errors.Is(err, sql.ErrNoRows) {
		respondErrorCode(w, http.StatusUnauthorized, "auth_required", "This connection is gone.")

		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	if !allowed || !mayAdministerFromAfar(role) {
		respondErrorCode(w, http.StatusForbidden, "remote_admin_off", "This connection does not let you administer this server.")

		return
	}
	if err := server.VerifyConnectionPin(principal.Username, fed, body.Pin); err != nil {
		respondPinVerdict(w, err)

		return
	}
	session, err := auth.CreateRemoteAdminToken(server.config.JWTSecret, principal.ID, principal.Username, role, sessions, fed,
		remoteAdminLifetime)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	slog.Info("remote administration opened", "username", principal.Username, "connection", principal.Connection)
	respondItem(w, http.StatusOK, map[string]any{
		"access_token": session,
		"expires_at":   time.Now().Add(remoteAdminLifetime).UTC().Format(time.RFC3339),
	})
}
