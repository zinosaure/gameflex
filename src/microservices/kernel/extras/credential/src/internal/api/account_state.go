package api

import (
	"database/sql"
	"errors"
	"log/slog"
	"net/http"

	"gameflex/credential/internal/auth"
)

// UN COMPTE SUSPENDU OU DÉSACTIVÉ (`#852`, `#853` ; le porteur, 2026-12-08 : « compte suspendu quand c'est l'admin qui
// le fait et compte désactivé quand c'est le joueur lui-même » ; une suspension « est considérée comme un ban »). Deux
// états, `users.suspended_at` et `users.deactivated_at` (database.go), qui peuvent valoir ensemble :
//   - SUSPENDU par un administrateur (Réglages › Membres, `PATCH /users/{id}` : ni root, ni son propre compte) : la
//     connexion est refusée, et seul un administrateur lève la suspension ;
//   - DÉSACTIVÉ par le membre lui-même (Réglages › Profil, `POST /auth/me/deactivate`, son mot de passe redemandé ; ni
//     le dernier administrateur actif, ni le propriétaire du téléphone) : il se reconnecte, et la connexion, après le
//     mot de passe et le code, lui propose de le réactiver (`reactivate`, puis `POST /auth/login/reactivate`).
//
// Suspendu et désactivé, la suspension l'emporte : la connexion est refusée. Levée, il reste désactivé : c'est à lui de
// revenir. L'un ou l'autre fait avancer ses deux générations (endAllSessions) : ses sessions tombent, sa présence se
// ferme, ses parties en cours finissent au kernel. Puis il est refusé à chaque porte :
//   - la connexion, par mot de passe ou par son lien (finishSignIn, grantSession), APRÈS le bon mot de passe — à un
//     inconnu, la réponse reste celle d'un mot de passe faux (handleLogin) ;
//   - chaque requête (auth.LoadToken : le service des comptes, la présence, le téléphone) ;
//   - ses connexions vers le compte, depuis un autre serveur ou un appareil (AccountByToken) : refusées, pas révoquées,
//     elles reviennent telles quelles ensuite ;
//   - le kernel, qui juge les jetons sur sa copie des comptes (`blocked` dans la liste, accounts_ws.go), et le VPN ;
//   - la liste des membres qu'on invite (handleListMembers) : il n'y paraît plus.
// Rien n'est supprimé.

// ErrAccountSuspended, ErrAccountDeactivated — le compte derrière ce jeton est suspendu, ou désactivé. Ils sont aussi
// des ErrTokenRefused, pour qui ne distingue pas : qui distingue les teste d'abord.
var (
	ErrAccountSuspended   = errors.Join(ErrTokenRefused, auth.ErrAccountSuspended)
	ErrAccountDeactivated = errors.Join(ErrTokenRefused, auth.ErrAccountDeactivated)
)

// OwnerAccountQuery — le compte du propriétaire d'un téléphone (embed) : SON compte administrateur, le premier créé ;
// tant qu'il n'existe pas, root. Ici pour que la désactivation le refuse (`#853`).
const OwnerAccountQuery = `SELECT id, username, role_level FROM users
	WHERE role_level <= 1
	ORDER BY CASE role_level WHEN 1 THEN 0 ELSE 1 END, id
	LIMIT 1`

type accountState struct {
	suspended   bool
	deactivated bool
}

// accountStateOf — où en est ce compte ; un compte absent est actif (la porte suivante le refuse).
func (server *Server) accountStateOf(userID int64) (accountState, error) {
	var state accountState
	err := server.db.QueryRow(`SELECT suspended_at IS NOT NULL, deactivated_at IS NOT NULL FROM users WHERE id = ?`, userID).
		Scan(&state.suspended, &state.deactivated)
	if errors.Is(err, sql.ErrNoRows) {
		return accountState{}, nil
	}

	return state, err
}

// refuseSuspended — à la connexion : le mot de passe (ou le lien) est bon, mais le compte est suspendu. Vrai quand la
// réponse est partie. Un compte désactivé passe : la connexion lui propose de revenir (grantSession).
func (server *Server) refuseSuspended(w http.ResponseWriter, r *http.Request, userID int64, username, how string) bool {
	state, err := server.accountStateOf(userID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return true
	}
	if !state.suspended {
		return false
	}
	slog.Warn("login refused", "username", username, "reason", "account suspended", "how", how, "from", claimedClientAddress(r))
	respondErrorCode(w, http.StatusForbidden, "account_suspended", "This account is suspended. Ask an administrator to lift the suspension.")

	return true
}

// setSuspended — suspend ce compte (ses sessions et ses parties s'arrêtent), ou lève sa suspension.
func (server *Server) setSuspended(userID int64, suspended bool) error {
	if !suspended {
		// Les kernels le reprennent ensuite (handleUpdateUser publie la liste), s'il n'est pas désactivé lui-même.
		_, err := server.db.Exec(`UPDATE users SET suspended_at = NULL WHERE id = ?`, userID)

		return err
	}
	if _, err := server.db.Exec(`UPDATE users SET suspended_at = ? WHERE id = ? AND suspended_at IS NULL`, now(), userID); err != nil {
		return err
	}

	return server.endAllSessions(userID)
}

// handleDeactivateMe — POST /api/v1/auth/me/deactivate {password} : le membre désactive son propre compte (`#853` ; le
// porteur, 2026-12-08 : avec la fenêtre de confirmation ET le mot de passe redemandé). Pas depuis une session venue
// d'un autre serveur ; ni le dernier administrateur actif (le serveur n'en aurait plus), ni le propriétaire du
// téléphone (l'appareil est à lui). Désactivé, toutes ses sessions tombent, celle-ci comprise.
func (server *Server) handleDeactivateMe(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if refuseFederated(w, principal) {
		return
	}
	var body struct {
		Password string `json:"password"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	if !server.verifyCurrentPassword(principal.ID, body.Password) {
		respondErrorCode(w, http.StatusBadRequest, "password_wrong", "Current password is incorrect.")

		return
	}
	if server.config.Device {
		var owner int64
		var name string
		var role int
		if err := server.db.QueryRow(OwnerAccountQuery).Scan(&owner, &name, &role); err == nil && owner == principal.ID {
			respondErrorCode(w, http.StatusForbidden, "device_owner", "The owner of this device cannot deactivate their account.")

			return
		}
	}
	// LE DERNIER ADMINISTRATEUR ACTIF, root NON COMPTÉ (`#978` ; le porteur, 2026-12-12 : « refuser quand c'est le seul
	// compte qui reste ») : root ne fait que créer des administrateurs, il ne tient pas la machine. Le compter laissait
	// le seul compte de l'AppImage se désactiver, et la fenêtre tournait en rond au démarrage.
	if principal.RoleLevel <= auth.RoleAdmin {
		var others int
		if err := server.db.QueryRow(`SELECT COUNT(*) FROM users WHERE role_level = ? AND id != ? AND hashed_password != ''
			AND suspended_at IS NULL AND deactivated_at IS NULL`, auth.RoleAdmin, principal.ID).Scan(&others); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

			return
		}
		if others == 0 {
			respondErrorCode(w, http.StatusConflict, "last_admin", "You are the last active administrator.")

			return
		}
	}
	if _, err := server.db.Exec(`UPDATE users SET deactivated_at = ? WHERE id = ?`, now(), principal.ID); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	if err := server.endAllSessions(principal.ID); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	slog.Info("account deactivated by its member", "username", principal.Username, "from", claimedClientAddress(r))
	respondItem(w, http.StatusOK, map[string]any{"deactivated": true})
}

// handleLoginReactivate — POST /api/v1/auth/login/reactivate {reactivate_token} : le dernier temps de la connexion d'un
// compte que son membre a désactivé. Le mot de passe (et le code) sont donnés ; il répond « Réactiver », et la session
// s'ouvre. « Annuler » n'appelle rien : le jeton d'étape s'éteint seul.
func (server *Server) handleLoginReactivate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ReactivateToken string `json:"reactivate_token"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	challenge := server.mfa.find(body.ReactivateToken)
	if challenge == nil || !challenge.reactivate {
		respondErrorCode(w, http.StatusUnauthorized, "mfa_expired", "This sign-in has expired. Enter your password again.")

		return
	}
	server.mfa.close(body.ReactivateToken)
	if _, err := server.db.Exec(`UPDATE users SET deactivated_at = NULL WHERE id = ?`, challenge.userID); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	server.accountsChanged()
	slog.Info("account reactivated by its member", "username", challenge.username, "from", claimedClientAddress(r))
	// Suspendu entre-temps : grantSession le refuse encore.
	server.grantSession(w, r, challenge.userID, challenge.username, challenge.how+"+reactivation", challenge.recovery)
}
