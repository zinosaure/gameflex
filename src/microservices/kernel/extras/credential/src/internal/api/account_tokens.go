package api

// LES CONNEXIONS VERS UN COMPTE — chantier 90 (le porteur, 2026-11-30 : « un jeton par connexion »), après le jeton
// unique du chantier 20.
//
// Une connexion sert à JOUER ICI DEPUIS UN AUTRE SERVEUR (ou un appareil) sous ce compte. Elle naît de « Fédérer mon
// compte » (le porteur, 2026-12-23) : le code à 6 chiffres qu'un autre serveur échange avec le nom du compte, et la
// connexion prend le nom de qui l'a tapé ; le serveur d'en face l'échange ensuite contre une session à son nom
// (handleFederationSession). Elle vaut jusqu'à ce qu'on la révoque — plus de durée —, SEULE : les autres connexions du
// compte n'en savent rien. Ce qu'elle ouvre ne vit pas ici mais dans le compte : ses consoles (`users.consoles`).
//
// Elle n'est PAS le lien entre deux serveurs : celui-là reste un jeton de catalogue (federation_handlers.go), qui fait
// lister et télécharger.
//
// UNE SESSION FÉDÉRÉE JOUE : elle peut exiger le CODE PIN du compte avant chaque partie (`pin_required`, pin.go). Elle
// n'administre que si la connexion le permet (`remote_admin`, « Ce serveur peut m'administrer » ; le porteur, 2026-12-25)
// et par la session d'administration qu'elle ouvre alors (remote_admin.go).

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gameflex/consoles"
	"gameflex/credential/internal/auth"
)

// accountTokenResponse — une connexion vers un compte. `token` n'y est qu'à sa naissance, pour l'échange qui la rend
// (deliverInvitation) : jamais sur une page. `connections`, qui s'en sert, est sur sa page seulement.
type accountTokenResponse struct {
	ID         int64  `json:"id"`
	Label      string `json:"label"`
	Token      string `json:"token,omitempty"`
	CreatedAt  any    `json:"created_at"`
	UseCount   int    `json:"use_count"`
	LastUsedAt any    `json:"last_used_at"`
	// PinRequired — une partie lancée avec elle demande le code PIN du compte (le porteur, 2026-12-23) ; PinBlockedUntil
	// — après cinq codes faux de suite, la fin de l'attente (nulle sinon).
	PinRequired     bool `json:"pin_required"`
	PinBlockedUntil any  `json:"pin_blocked_until"`
	// RemoteAdmin — « Ce serveur peut m'administrer » (le porteur, 2026-12-25) : depuis le serveur ou l'appareil de cette
	// connexion, le compte administre ce serveur, s'il en est administrateur (remote_admin.go).
	RemoteAdmin bool `json:"remote_admin"`
	// Connections — qui s'en sert (#781) : les serveurs et appareils qui l'ont échangée, le plus récent d'abord.
	Connections []tokenConnection `json:"connections,omitempty"`
	// LastConnection — QUI ET OÙ, dans la liste (chantier 100, S5) : le dernier qui s'en est servi, pour le sous-titre
	// « Gino chez gameflex-dev ».
	LastConnection *tokenConnection `json:"last_connection,omitempty"`
}

// tokenConnection — un serveur ou un appareil qui a ouvert une session avec ce jeton : le nom qu'il se donne, l'adresse
// d'où il est venu, la première et la dernière fois, combien de fois.
type tokenConnection struct {
	Name string `json:"name"`
	// Member, Kind — le compte qui a collé le jeton chez l'appelant, et ce qu'est l'appelant (`server`, `phone`) :
	// déclarés par lui (#787), pour que le propriétaire reconnaisse les siens.
	Member string `json:"member"`
	// MemberName — le nom affiché de la personne (chantier 100, S5) : celui du membre sur un serveur, celui que la personne
	// donne sur le client de la fédération, qui n'a pas de compte.
	MemberName string `json:"member_name"`
	Kind       string `json:"kind"`
	Address    string `json:"address"`
	// Here — l'adresse est celle d'où le propriétaire lit la page : ce que l'appelant ne peut pas inventer.
	Here        bool `json:"here"`
	FirstUsedAt any  `json:"first_used_at"`
	LastUsedAt  any  `json:"last_used_at"`
	UseCount    int  `json:"use_count"`
}

// TokenCaller — qui présente un jeton de compte : le nom qu'il déclare (`X-GameFlex-From`, vide pour un appelant qui
// ne le dit pas) et l'adresse que le proxy a vue. Pour le montrer à son propriétaire, jamais pour autoriser.
type TokenCaller struct {
	Name       string
	Member     string
	MemberName string
	Kind       string
	Address    string
}

// trimmedTo — une valeur venue d'ailleurs, sans espaces autour, coupée à `limit` caractères.
func trimmedTo(value string, limit int) string {
	value = strings.TrimSpace(value)
	if runes := []rune(value); len(runes) > limit {
		value = string(runes[:limit])
	}

	return value
}

// storedTime — le format des dates de la base (celui de now()) : de l'UTC,
// sans fuseau — l'héritage du service Python. L'ÉCHÉANCE d'un jeton,
// elle, s'écrit en UTC au format RFC 3339 : comparée à l'instant, elle ne doit
// pas dépendre du fuseau de qui la relit (un téléphone à l'heure de Paris, un
// serveur en UTC). Le pilote SQLite relit d'ailleurs une colonne DATETIME en
// date, et la rend en RFC 3339 : ce format-là revient tel quel.
const storedTime = "2006-01-02 15:04:05.999999"

func parseStoredTime(raw sql.NullString) (time.Time, bool) {
	if !raw.Valid || raw.String == "" {
		return time.Time{}, false
	}
	if parsed, err := time.Parse(time.RFC3339Nano, raw.String); err == nil {
		return parsed, true
	}
	parsed, err := time.Parse(storedTime, raw.String)
	if err != nil {
		return time.Time{}, false
	}

	return parsed, true
}

// effectiveGrants — ce qu'un compte peut lancer. Un administrateur a tout,
// quoi que dise sa ligne : « quand c'est un admin, toutes les consoles sont
// checked et on ne peut pas changer ».
func effectiveGrants(roleLevel int, stored string) []string {
	if roleLevel <= auth.RoleAdmin {
		return []string{consoles.GrantAll}
	}

	return consoles.SplitGrants(stored)
}

// accountTokenLabelMax — la longueur du nom d'une connexion (« Pour qui ? »).
const accountTokenLabelMax = 100

// createAccountToken — une connexion neuve vers ce compte : son nom, un jeton tiré maintenant, et le code PIN exigé ou
// non avant chaque partie. Seul l'échange du code de « Fédérer mon compte » la crée (le porteur, 2026-12-23 : plus d'OTP
// ni de durée).
func (server *Server) createAccountToken(userID int64, label string, pinRequired, remoteAdmin bool) (accountTokenResponse, error) {
	token := newAccountTokenValue()
	result, err := server.db.Exec(`INSERT INTO account_tokens (user_id, label, token, created_at, pin_required, remote_admin) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, trimmedTo(label, accountTokenLabelMax), token, now(), pinRequired, remoteAdmin)
	if err != nil {
		return accountTokenResponse{}, err
	}
	id, _ := result.LastInsertId()
	// Une connexion de plus dans la copie des kernels : une session ouverte avec elle y est reconnue.
	server.accountsChanged()

	return server.accountToken(userID, id, true)
}

// newAccountTokenValue — 256 bits d'aléa en hexadécimal, comme les jetons de compte l'ont toujours été.
func newAccountTokenValue() string {
	buffer := make([]byte, 32)
	if _, err := rand.Read(buffer); err != nil {
		panic(err) // entropy failure is unrecoverable
	}

	return hex.EncodeToString(buffer)
}

// accountToken — une connexion de ce compte, telle que sa page la montre ; `withValue` : avec son jeton et qui s'en
// sert. sql.ErrNoRows si elle n'est pas à lui.
func (server *Server) accountToken(userID, id int64, withValue bool) (accountTokenResponse, error) {
	var (
		row                          accountTokenResponse
		token                        string
		createdAt, lastUsed, blocked sql.NullString
	)
	err := server.db.QueryRow(
		`SELECT id, label, token, created_at, use_count, last_used_at, pin_required, pin_blocked_until, remote_admin = 1 FROM account_tokens WHERE id = ? AND user_id = ?`, id, userID,
	).Scan(&row.ID, &row.Label, &token, &createdAt, &row.UseCount, &lastUsed, &row.PinRequired, &blocked, &row.RemoteAdmin)
	if err != nil {
		return accountTokenResponse{}, err
	}
	row.CreatedAt, row.LastUsedAt = isoDatetime(createdAt), isoDatetime(lastUsed)
	if until, dated := parseStoredTime(blocked); dated && time.Now().Before(until) {
		row.PinBlockedUntil = until.UTC().Format(time.RFC3339)
	}
	connections, err := server.tokenConnections(id)
	if err != nil {
		return accountTokenResponse{}, err
	}
	if withValue {
		row.Token, row.Connections = token, connections
	} else if len(connections) > 0 {
		row.LastConnection = &connections[0]
	}

	return row, nil
}

// tokenConnections — qui s'est servi de cette connexion, le plus récent d'abord.
func (server *Server) tokenConnections(tokenID int64) ([]tokenConnection, error) {
	rows, err := server.db.Query(`SELECT name, member, member_name, kind, address, first_used_at, last_used_at, use_count FROM account_token_connections
		WHERE token_id = ? ORDER BY last_used_at DESC`, tokenID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []tokenConnection{}
	for rows.Next() {
		var (
			row         tokenConnection
			first, last sql.NullString
		)
		if err := rows.Scan(&row.Name, &row.Member, &row.MemberName, &row.Kind, &row.Address, &first, &last, &row.UseCount); err != nil {
			return nil, err
		}
		row.FirstUsedAt, row.LastUsedAt = isoDatetime(first), isoDatetime(last)
		list = append(list, row)
	}

	return list, rows.Err()
}

// liveAccountTokens — le nombre de connexions de ce compte (la liste des membres) : sans échéance, toutes valent.
func (server *Server) liveAccountTokens(userID int64) int {
	var count int
	_ = server.db.QueryRow(`SELECT count(*) FROM account_tokens WHERE user_id = ?`, userID).Scan(&count)

	return count
}

// handleListMyAccountTokens — GET /api/v1/auth/me/tokens : mes connexions, la plus récemment utilisée d'abord (puis la
// plus récente), sans leurs jetons ; et les consoles qu'elles ouvrent (celles du compte). Jamais depuis une session
// ouverte par une connexion (refuseFederated) : une connexion ne lit pas les autres.
func (server *Server) handleListMyAccountTokens(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if refuseFederated(w, principal) {
		return
	}
	rows, err := server.db.Query(`SELECT id FROM account_tokens WHERE user_id = ? ORDER BY last_used_at IS NULL, last_used_at DESC, id DESC`, principal.ID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	ids := []int64{}
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	items := make([]accountTokenResponse, 0, len(ids))
	for _, id := range ids {
		item, err := server.accountToken(principal.ID, id, false)
		if err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		items = append(items, item)
	}
	respondItems(w, http.StatusOK, items, newPagination(len(items), 1, allItems))
}

// myAccountTokenID — la connexion nommée par l'adresse (`{id}`), si elle est à l'appelant. Répond lui-même sinon.
func (server *Server) myAccountTokenID(w http.ResponseWriter, r *http.Request, principal auth.Principal) (int64, bool) {
	if refuseFederated(w, principal) {
		return 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err == nil {
		var owner int64
		err = server.db.QueryRow(`SELECT user_id FROM account_tokens WHERE id = ?`, id).Scan(&owner)
		if err == nil && owner != principal.ID {
			err = sql.ErrNoRows
		}
	}
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Connection not found.")

		return 0, false
	}

	return id, true
}

// handleMyAccountToken — GET /api/v1/auth/me/tokens/{id} : une connexion et qui s'en sert — « Depuis votre réseau
// actuel » quand une ligne vient de l'adresse d'où son propriétaire lit la page. Jamais son jeton : il ne se recolle
// nulle part (chantier 107).
func (server *Server) handleMyAccountToken(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, ok := server.myAccountTokenID(w, r, principal)
	if !ok {
		return
	}
	server.respondAccountToken(w, r, principal.ID, id)
}

// handleUpdateMyAccountToken — PATCH /api/v1/auth/me/tokens/{id} {label?, pin_required?, remote_admin?} : la renommer
// (chantier 106 : elle prend le nom de celui qui a échangé le code, qui se change ensuite), EXIGER OU NON LE CODE PIN à
// tout moment (le porteur, 2026-12-23 : « Dans mes Fédérations, on pourra a n'importe quel moment changer l'exigence du
// code Pin pour lancer les jeux »), et permettre ou non de m'administrer d'en face (le 2026-12-25, remote_admin.go :
// l'allumer est refusé à un compte qui n'administre pas ; le couper, jamais). Jamais depuis une session ouverte par une
// connexion (myAccountTokenID) : le kiosque ne retire pas le code qui le garde, ni ne se donne l'administration. Elle ne
// se prolonge ni ne se régénère : une autre se crée par « Fédérer mon compte ».
func (server *Server) handleUpdateMyAccountToken(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, ok := server.myAccountTokenID(w, r, principal)
	if !ok {
		return
	}
	var body struct {
		Label       *string `json:"label"`
		PinRequired *bool   `json:"pin_required"`
		RemoteAdmin *bool   `json:"remote_admin"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	if body.RemoteAdmin != nil && refuseRemoteAdmin(w, principal, *body.RemoteAdmin) {
		return
	}
	if body.Label != nil {
		label := trimmedTo(*body.Label, accountTokenLabelMax)
		if label == "" {
			respondErrorCode(w, http.StatusBadRequest, "bad_request", "A name is required.")
			return
		}
		if _, err := server.db.Exec(`UPDATE account_tokens SET label = ? WHERE id = ?`, label, id); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
	}
	if body.PinRequired != nil {
		if _, err := server.db.Exec(`UPDATE account_tokens SET pin_required = ? WHERE id = ?`, *body.PinRequired, id); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		// Le kernel décide d'une partie sur sa copie : elle change tout de suite.
		server.accountsChanged()
	}
	if body.RemoteAdmin != nil {
		if _, err := server.db.Exec(`UPDATE account_tokens SET remote_admin = ? WHERE id = ?`, *body.RemoteAdmin, id); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		// Coupé, les sessions d'administration de cette connexion tombent : chez nous (LoadToken) comme au kernel, dont la
		// copie ferme leurs canaux.
		server.accountsChanged()
		slog.Info("remote administration allowed", "username", principal.Username, "connection", id, "allowed", *body.RemoteAdmin)
	}
	server.respondAccountToken(w, r, principal.ID, id)
}

// handleRevokeMyAccountToken — DELETE /api/v1/auth/me/tokens/{id} : la connexion part, et les sessions ouvertes avec
// elle ; les autres restent.
func (server *Server) handleRevokeMyAccountToken(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, ok := server.myAccountTokenID(w, r, principal)
	if !ok {
		return
	}
	if _, err := server.db.Exec(`DELETE FROM account_tokens WHERE id = ?`, id); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	server.accountsChanged()
	w.WriteHeader(http.StatusNoContent)
}

// respondAccountToken — une connexion et qui s'en sert, à son propriétaire ; jamais son jeton.
func (server *Server) respondAccountToken(w http.ResponseWriter, r *http.Request, userID, id int64) {
	token, err := server.accountToken(userID, id, true)
	if errors.Is(err, sql.ErrNoRows) {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Connection not found.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	token.Token = ""
	viewer := claimedClientAddress(r)
	for index := range token.Connections {
		token.Connections[index].Here = viewer != "" && token.Connections[index].Address == viewer
	}
	respondItem(w, http.StatusOK, token)
}

// refuseFederated — une session ouverte par le jeton du compte, depuis le
// serveur de son propriétaire, JOUE, et rien d'autre : elle ne relit pas le
// jeton et ne change pas le compte (mot de passe, nom). Rend vrai si elle a
// refusé.
func refuseFederated(w http.ResponseWriter, principal auth.Principal) bool {
	if !principal.Federated {
		return false
	}
	respondErrorCode(w, http.StatusForbidden, "federated_session_play_only", "A session opened with an account token cannot manage the account.")

	return true
}

// TokenAccount — le compte derrière un jeton, s'il vaut encore : la connexion existe, et le compte aussi. Sinon
// ErrTokenRefused. Exporté pour le téléphone, dont le kernel échange ces jetons sans passer par HTTP (embed). `TokenID` :
// la connexion ; `PinRequired` : elle demande le code PIN avant chaque partie.
type TokenAccount struct {
	UserID      int64
	TokenID     int64
	Username    string
	DisplayName string
	RoleLevel   int
	Grants      []string
	Generation  string
	PinRequired bool
}

var ErrTokenRefused = errors.New("token refused")

// AccountByToken — le compte de la connexion de ce jeton, si elle existe encore.
func (server *Server) AccountByToken(token string) (TokenAccount, error) {
	if len(token) < 16 {
		return TokenAccount{}, ErrTokenRefused
	}
	var (
		account TokenAccount
		stored  string
		blocked accountState
	)
	err := server.db.QueryRow(
		`SELECT u.id, t.id, u.username, u.display_name, u.role_level, u.consoles, t.pin_required, u.suspended_at IS NOT NULL, u.deactivated_at IS NOT NULL
		 FROM account_tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?`,
		token,
	).Scan(&account.UserID, &account.TokenID, &account.Username, &account.DisplayName, &account.RoleLevel, &stored, &account.PinRequired, &blocked.suspended, &blocked.deactivated)
	if errors.Is(err, sql.ErrNoRows) {
		return TokenAccount{}, ErrTokenRefused
	}
	if err != nil {
		return TokenAccount{}, err
	}
	// Un compte suspendu ou désactivé (`#852`, `#853`) : sa connexion reste, refusée tant qu'il l'est.
	if blocked.suspended {
		return TokenAccount{}, ErrAccountSuspended
	}
	if blocked.deactivated {
		return TokenAccount{}, ErrAccountDeactivated
	}
	account.Grants = effectiveGrants(account.RoleLevel, stored)
	account.Generation = token[:8]

	return account, nil
}

// handleFederationSession — POST /internal/federation/session {token}.
//
// Le propriétaire du jeton veut jouer ici depuis son serveur : une session au
// nom du compte, jamais administrateur, qui porte la génération du jeton (le
// kernel la coupe quand le jeton change). C'est « une connexion » : le
// compteur avance, et la dernière utilisation avec lui. `pin_required` : ses
// parties demanderont le code PIN du compte (le kiosque le demande avant).
func (server *Server) handleFederationSession(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Token      string `json:"token"`
		From       string `json:"from"`
		Member     string `json:"member"`
		MemberName string `json:"member_name"`
		Kind       string `json:"kind"`
		Address    string `json:"address"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	session, account, err := server.FederatedSession(body.Token, TokenCaller{Name: body.From, Member: body.Member, MemberName: body.MemberName, Kind: body.Kind, Address: body.Address})
	if errors.Is(err, ErrAccountSuspended) {
		respondErrorCode(w, http.StatusForbidden, "account_suspended", "This account is suspended.")
		return
	}
	if errors.Is(err, ErrAccountDeactivated) {
		respondErrorCode(w, http.StatusForbidden, "account_deactivated", "This account is deactivated.")
		return
	}
	if errors.Is(err, ErrTokenRefused) {
		respondErrorCode(w, http.StatusUnauthorized, "auth_required", "Invalid token.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, map[string]any{
		"access_token": session,
		"pin_required": account.PinRequired,
		"user": map[string]any{
			"id":           account.UserID,
			"username":     account.Username,
			"display_name": account.DisplayName,
			"consoles":     account.Grants,
		},
	})
}

// FederatedSession — une session au nom du compte de ce jeton, jamais administrateur (auth.LoadToken), qui porte la
// génération de sa connexion ; le compteur de la connexion avance (« une connexion »), et la ligne de son
// appelant (#781). ErrTokenRefused si le jeton ne vaut plus. La route interne du serveur et le téléphone (embed) passent
// par ici.
func (server *Server) FederatedSession(token string, caller TokenCaller) (string, TokenAccount, error) {
	account, err := server.AccountByToken(token)
	if err != nil {
		return "", TokenAccount{}, err
	}
	var sessions int
	if err := server.db.QueryRow(`SELECT session_generation FROM users WHERE id = ?`, account.UserID).Scan(&sessions); err != nil {
		return "", TokenAccount{}, err
	}
	session, err := auth.CreateFederatedToken(server.config.JWTSecret, account.UserID, account.Username,
		account.Generation, sessions, auth.TokenLifetime)
	if err != nil {
		return "", TokenAccount{}, err
	}
	at := now()
	_, _ = server.db.Exec(`UPDATE account_tokens SET use_count = use_count + 1, last_used_at = ? WHERE id = ?`, at, account.TokenID)
	kind := callerKind(caller.Kind)
	_, _ = server.db.Exec(`INSERT INTO account_token_connections (token_id, name, member, member_name, kind, address, first_used_at, last_used_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (token_id, name, address)
		DO UPDATE SET last_used_at = excluded.last_used_at, use_count = use_count + 1, member = excluded.member,
		member_name = excluded.member_name, kind = excluded.kind`,
		account.TokenID, trimmedTo(caller.Name, 100), trimmedTo(caller.Member, 64), trimmedTo(caller.MemberName, 100), kind,
		trimmedTo(caller.Address, 64), at, at)

	return session, account, nil
}

// callerKind — ce que dit être celui qui présente un jeton ou échange un code : un serveur, un téléphone, ou un client de
// la fédération (chantier 100, une TV ou un navigateur qui ne fait que rejoindre). Une autre sorte s'inscrit vide.
func callerKind(kind string) string {
	if kind != "server" && kind != "phone" && kind != "client" {
		return ""
	}

	return kind
}

// RevokeAccountToken — l'appareil qui se déconnecte révoque SA connexion, avec le jeton même (chantier 100) : c'est ce
// qui fait finir une connexion « jusqu'à déconnexion », que rien d'autre n'arrêterait. La connexion part, et les sessions
// ouvertes avec elle ; les autres connexions du compte restent. Avoir le jeton suffit : qui l'a peut déjà jouer avec, la
// révoquer est moins. ErrTokenRefused si aucune connexion n'a ce jeton. Exporté pour le téléphone (embed).
func (server *Server) RevokeAccountToken(token string) error {
	if len(token) < 16 {
		return ErrTokenRefused
	}
	result, err := server.db.Exec(`DELETE FROM account_tokens WHERE token = ?`, token)
	if err != nil {
		return err
	}
	if gone, _ := result.RowsAffected(); gone == 0 {
		return ErrTokenRefused
	}
	server.accountsChanged()

	return nil
}

// handleRevokeFederationSession — POST /internal/federation/session/revoke {token} : la route interne derrière celle
// du kernel (RevokeAccountToken).
func (server *Server) handleRevokeFederationSession(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Token string `json:"token"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	err := server.RevokeAccountToken(body.Token)
	if errors.Is(err, ErrTokenRefused) {
		respondErrorCode(w, http.StatusUnauthorized, "auth_required", "Invalid token.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
