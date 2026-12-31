package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"gameflex/consoles"
	"gameflex/credential/internal/auth"
)

type credentialsBody struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type meUpdateBody struct {
	DisplayName     *string `json:"display_name"`
	CurrentPassword *string `json:"current_password"`
	NewPassword     *string `json:"new_password"`
	// Appearance — l'apparence choisie (appearanceOf) ; `null` ou `{}`, celle d'un compte neuf ; absente, elle ne change pas.
	Appearance json.RawMessage `json:"appearance"`
}

// appearanceMax — la taille d'une apparence, en octets : une dizaine de choix d'un mot.
const appearanceMax = 1024

// appearanceOf — L'APPARENCE DE L'INTERFACE, AU CHOIX DE CHAQUE JOUEUR (`#1073` ; le porteur, 2026-12-29 : « l'esthétique
// de l'App on pourra le rajouter dans /account pour que chaque joueur modifie l'aspect comme il veut ») : un objet JSON que
// la page écrit et relit (libs/appearance.js). CE SERVICE N'EN CONNAÎT PAS LES CHOIX : une interface neuve a les siens, et
// une page qui lit un choix qu'elle ne connaît pas prend celui d'un compte neuf. Il n'en borne que la forme et la taille.
// Rend ce qui s'écrit en base, nil pour celle d'un compte neuf ; faux, un refus.
func appearanceOf(raw json.RawMessage) (any, bool) {
	var look map[string]any
	if len(raw) > appearanceMax || json.Unmarshal(raw, &look) != nil {
		return nil, false
	}
	if len(look) == 0 {
		return nil, true
	}
	written, err := json.Marshal(look)

	return string(written), err == nil
}

func decodeBody(w http.ResponseWriter, r *http.Request, target any) bool {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "Invalid request body.")
		return false
	}
	return true
}

func (server *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var body credentialsBody
	if !decodeBody(w, r, &body) {
		return
	}

	// TROP D'ÉCHECS : ATTENDRE (#454, login_limiter.go). Avant de regarder le
	// mot de passe, pour qu'un essai de plus ne dise rien, juste ou faux.
	address := claimedClientAddress(r)
	if wait := server.logins.wait(body.Username, address); wait > 0 {
		minutes := int((wait + time.Minute - 1) / time.Minute)
		slog.Warn("login delayed", "username", body.Username, "from", address, "wait", wait.Round(time.Second))
		w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
		respondErrorCode(w, http.StatusTooManyRequests, "too_many_attempts", fmt.Sprintf("Too many failed sign-ins. Try again in %d minute(s).", minutes))
		return
	}

	var userID int64
	var username, hashedPassword string
	var roleLevel int
	err := server.db.QueryRow(
		`SELECT id, username, hashed_password, role_level FROM users WHERE username = ?`,
		body.Username,
	).Scan(&userID, &username, &hashedPassword, &roleLevel)

	// ROOT, LE COMPTE DE RÉCUPÉRATION, NE SE CONNECTE QUE D'ICI (chantier 94 ; le porteur : « le compte root, avec mot de
	// passe, ne fonctionnera qu'en local ») : refusé avant son mot de passe — d'ailleurs, rien ne s'y devine.
	if err == nil && roleLevel == auth.RoleRoot && !localRequest(r) {
		slog.Warn("login refused", "username", body.Username, "reason", "root from outside the local network", "from", address)
		respondErrorCode(w, http.StatusForbidden, "root_local_only", "The root account works from this machine or its local network only.")
		return
	}

	// UN REFUS LAISSE UNE TRACE, ET C'EST TOUT CE QU'IL LAISSE.
	//
	// Ce service authentifiait sans rien noter de qui essayait : une tentative
	// ratée ne s'écrivait NULLE PART, et la seule mémoire d'une réussite était
	// `last_login`, écrasée à chaque fois. On ne pouvait donc ni voir
	// quelqu'un s'acharner sur un mot de passe, ni confirmer à quelqu'un qu'on
	// l'avait bien vu arriver (constaté le 2026-09-07, en essayant de faire
	// exactement ça).
	//
	// Ça pèse plus lourd depuis ce matin : `/api/v1/auth/login` est désormais
	// joignable depuis une AUTRE origine (chantier 9, C9-P3), donc depuis le
	// GameFlex de quelqu'un d'autre. La surface s'est élargie ; sa mémoire
	// était restée vide.
	//
	// La cause exacte du refus est dite ICI et seulement ici. La réponse HTTP,
	// elle, reste la même dans les deux cas — « invalid username or password »
	// — sinon elle dirait à un inconnu quels comptes existent.
	//
	// UN COMPTE QUI ATTEND SON LIEN (chantier 55) n'a pas de mot de passe : il est
	// refusé avant bcrypt, avec la même réponse et le même compte d'échecs qu'un
	// mot de passe faux — rien ne dit à un inconnu qu'un compte attend.
	awaiting := err == nil && hashedPassword == ""
	if errors.Is(err, sql.ErrNoRows) || awaiting || (err == nil && !auth.VerifyPassword(body.Password, hashedPassword)) {
		reason := "wrong password"
		if errors.Is(err, sql.ErrNoRows) {
			reason = "no such account"
		} else if awaiting {
			reason = "awaiting its invitation link"
		}
		server.logins.fail(body.Username, address)
		slog.Warn("login refused",
			"username", body.Username, "reason", reason,
			"from", address, "origin", r.Header.Get("Origin"))
		respondErrorCode(w, http.StatusUnauthorized, "login_refused", "Invalid username or password.")
		return
	}
	if err != nil {
		slog.Error("login failed", "username", body.Username, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}

	// LA SESSION, OU LE CODE D'ABORD (chantier 80, mfa.go).
	server.finishSignIn(w, r, userID, username, "password")
}

// firstLaunchOpen — LE PREMIER LANCEMENT (chantier 94 ; le porteur : « au premier lancement on ne demande plus de mot de
// passe root, on se connecte directement », « en local seulement ») : aucun admin qui puisse se connecter (un compte
// qui attend son lien ne compte pas), et une page locale (localRequest).
func (server *Server) firstLaunchOpen(r *http.Request) bool {
	var admins int
	if server.db.QueryRow(`SELECT COUNT(*) FROM users WHERE role_level = ? AND hashed_password != ''`, auth.RoleAdmin).Scan(&admins) != nil {
		return false
	}

	return admins == 0 && localRequest(r)
}

// handleFirstLaunchState — GET /api/v1/auth/first : la page de connexion entre-t-elle d'elle-même ?
func (server *Server) handleFirstLaunchState(w http.ResponseWriter, r *http.Request) {
	respondItem(w, http.StatusOK, map[string]any{"open": server.firstLaunchOpen(r)})
}

// handleFirstLaunch — POST /api/v1/auth/first : la session de root, sans mot de passe, tant que le premier lancement
// est ouvert ; root n'y fait que créer l'admin (withUser).
func (server *Server) handleFirstLaunch(w http.ResponseWriter, r *http.Request) {
	if !server.firstLaunchOpen(r) {
		respondErrorCode(w, http.StatusForbidden, "first_launch_closed", "An admin account exists: sign in.")
		return
	}
	var id int64
	var username string
	if err := server.db.QueryRow(`SELECT id, username FROM users WHERE role_level = ? ORDER BY id LIMIT 1`, auth.RoleRoot).Scan(&id, &username); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	server.grantSession(w, r, id, username, "first launch", nil)
}

// closeFirstLaunch — LE PREMIER LANCEMENT SE FERME POUR TOUTES LES PAGES. Chacune de celles qui l'ont ouvert, sur la
// machine ou le réseau, tient une session de root prise sans mot de passe : le premier administrateur (`adminID`) là,
// elles s'arrêtent. Elles duraient jusqu'à leur échéance : une autre page du réseau créait encore des administrateurs, et
// elle restait sur « Créez le compte administrateur » au lieu de demander le compte. Root rentre avec son mot de passe.
func (server *Server) closeFirstLaunch(adminID int64) {
	if _, err := server.db.Exec(`UPDATE users SET session_generation = session_generation + 1 WHERE role_level = ?
		AND EXISTS (SELECT 1 FROM users WHERE id = ? AND role_level = ?)
		AND NOT EXISTS (SELECT 1 FROM users WHERE id != ? AND role_level = ? AND hashed_password != '')`,
		auth.RoleRoot, adminID, auth.RoleAdmin, adminID, auth.RoleAdmin); err != nil {
		slog.Error("the sessions of the first launch stay open", "error", err)
	}
}

func (server *Server) handleMe(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	user := server.ownAccount(principal.ID)
	// LE RANG DE CETTE SESSION, pas celui du compte (chantier 73) : ouverte depuis un serveur fédéré, elle joue, sauf la
	// session d'administration que sa connexion permet (remote_admin.go).
	if principal.Federated {
		user.RoleLevel = principal.RoleLevel
		user.Appearance = nil // la page de là-bas a la sienne
	}
	// L'EXIGENCE DU CODE PIN DE SA CONNEXION, telle qu'elle est maintenant (chantier 107) : coupée dans Mes fédérations
	// depuis l'ouverture de la session, l'écran du kiosque ne se ferme plus. Et si elle permet de m'administrer d'en face
	// (le porteur, 2026-12-25), pour le menu de là-bas.
	if principal.Federated && principal.Connection > 0 {
		var required, allowed bool
		var role int
		if err := server.db.QueryRow(`SELECT t.pin_required, t.remote_admin = 1, u.role_level FROM account_tokens t JOIN users u ON u.id = t.user_id
			WHERE t.id = ? AND t.user_id = ?`, principal.Connection, principal.ID).Scan(&required, &allowed, &role); err == nil {
			administers := allowed && mayAdministerFromAfar(role)
			user.PinRequired, user.RemoteAdmin = &required, &administers
		}
	}
	respondItem(w, http.StatusOK, user)
}

func (server *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if refuseFederated(w, principal) {
		return
	}
	var body meUpdateBody
	if !decodeBody(w, r, &body) {
		return
	}

	updates := map[string]any{}
	if body.DisplayName != nil {
		updates["display_name"] = *body.DisplayName
	}
	if body.Appearance != nil {
		look, ok := appearanceOf(body.Appearance)
		if !ok {
			respondErrorCode(w, http.StatusUnprocessableEntity, "bad_request", fmt.Sprintf("appearance must be a JSON object of at most %d bytes.", appearanceMax))
			return
		}
		updates["appearance"] = look
	}
	// UN NOUVEAU MOT DE PASSE (chantier 55, le porteur : « ça reste, et pareil
	// comme pour l'initialisation du mot de passe, il faut que ça soit sur les
	// mêmes recommandations ») : la règle du lien, puis la génération des
	// sessions avance — les autres appareils tombent, celui-ci reçoit un jeton
	// neuf (`access_token`, à côté du compte).
	changingPassword := body.NewPassword != nil && *body.NewPassword != ""
	if changingPassword {
		if body.CurrentPassword == nil || !server.verifyCurrentPassword(principal.ID, *body.CurrentPassword) {
			respondErrorCode(w, http.StatusBadRequest, "password_wrong", "Current password is incorrect.")
			return
		}
		if refusals := auth.PasswordRefusals(*body.NewPassword); len(refusals) > 0 {
			respondPasswordRefused(w, refusals)
			return
		}
		hashed, err := auth.HashPassword(*body.NewPassword)
		if err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		updates["hashed_password"] = hashed
		updates["password_set_at"] = now()
	}

	if len(updates) > 0 {
		if err := server.applyUserUpdate(principal.ID, updates); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
	}
	// Le nom affiché part au kernel avec les comptes (chantier 100, S5) : il le donne chez les serveurs fédérés.
	if body.DisplayName != nil {
		server.accountsChanged()
	}
	if !changingPassword {
		respondItem(w, http.StatusOK, server.ownAccount(principal.ID))
		return
	}

	if err := server.AdvanceSessions(principal.ID); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	token, err := server.SessionToken(principal.ID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	slog.Info("password changed", "username", principal.Username)
	respondItem(w, http.StatusOK, struct {
		userResponse
		AccessToken string `json:"access_token"`
	}{server.ownAccount(principal.ID), token})
}

func (server *Server) handleLogout(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	// Stateless JWT — nothing to invalidate server-side, same as Python.
	respondItem(w, http.StatusOK, map[string]any{"logged_out": true})
}

func (server *Server) handleResolveUsers(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	var body struct {
		Usernames []string `json:"usernames"`
	}
	if !decodeBody(w, r, &body) {
		return
	}

	resolved := map[string]string{}
	for _, username := range body.Usernames {
		var displayName string
		err := server.db.QueryRow(`SELECT display_name FROM users WHERE username = ?`, username).Scan(&displayName)
		if err == nil {
			resolved[username] = displayName
		}
	}
	respondItem(w, http.StatusOK, resolved)
}

// ── Admin member management ──

// handleListMembers — invite panel source: every member, most recent
// connection first (offline users included — the frontend overlays live
// presence badges on top). Not admin-gated: any member can invite another.
// Un compte suspendu ou désactivé n'y paraît plus (`#852` ; le porteur,
// 2026-12-08 : « il n'apparaît plus tant qu'il est désactivé »). NI ROOT
// (`#1022`) : depuis le chantier 94, il ne fait que créer l'admin.
func (server *Server) handleListMembers(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	rows, err := server.db.Query(
		`SELECT id, username, display_name, last_login
		 FROM users
		 WHERE role_level > ? AND suspended_at IS NULL AND deactivated_at IS NULL
		 ORDER BY last_login IS NULL, last_login DESC, username ASC`, auth.RoleRoot,
	)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	defer rows.Close()

	type member struct {
		ID          int64   `json:"id"`
		Username    string  `json:"username"`
		DisplayName string  `json:"display_name"`
		LastLogin   *string `json:"last_login"`
	}

	members := make([]member, 0, 16)
	for rows.Next() {
		var entry member
		if err := rows.Scan(&entry.ID, &entry.Username, &entry.DisplayName, &entry.LastLogin); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		members = append(members, entry)
	}
	if err := rows.Err(); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}

	respondItem(w, http.StatusOK, map[string]any{"members": members})
}

func (server *Server) handleListUsers(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	page := queryInt(r, "page", 1)
	if page < 1 {
		page = 1
	}
	itemsPerPage := queryInt(r, "items_per_page", 20)
	if itemsPerPage < 1 || itemsPerPage > 100 {
		itemsPerPage = 20
	}

	// role_level est filtrable depuis le 2026-09-01 : l'écran des membres
	// propose un filtre par rôle, et la liste est paginée PAR LE SERVEUR —
	// trier côté page n'aurait filtré que la page affichée, en laissant le
	// compteur annoncer le total non filtré.
	//
	// password_set_at depuis le chantier 55 : le filtre « invitation validée »
	// (`not_null` : ceux qui ont choisi leur mot de passe ; `null` : ceux qui
	// attendent leur lien).
	where, args, err := parseSearch(r.URL.Query().Get("search"), "username,display_name,role_level,password_set_at")
	if err != nil {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "Invalid 'search' parameter. Expected a JSON object or array of objects.")
		return
	}

	// token_enabled=1 depuis le 2026-11-14 (chantier 53, P11) : le filtre des
	// membres du launcher propose « avec une connexion active » (une connexion,
	// chantier 90 ; sans échéance depuis le chantier 107). Les connexions vivent dans leur table
	// (account_tokens.go) : il se joint ici, au serveur, pour la même raison que
	// le rôle — la liste est paginée, et le compteur doit dire le total filtré.
	// Les groupes de `search` se combinent en OU : ils restent entre parenthèses.
	if r.URL.Query().Get("token_enabled") == "1" {
		tokenClause := "id IN (SELECT user_id FROM account_tokens)"
		if where != "" {
			where = "(" + where + ") AND " + tokenClause
		} else {
			where = tokenClause
		}
	}

	base := "SELECT " + userColumns + " FROM users"
	countQuery := "SELECT COUNT(*) FROM users"
	if where != "" {
		base += " WHERE " + where
		countQuery += " WHERE " + where
	}

	var count int
	if err := server.db.QueryRow(countQuery, args...).Scan(&count); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}

	offset := (page - 1) * itemsPerPage
	rows, err := server.db.Query(base+" ORDER BY id LIMIT ? OFFSET ?", append(args, itemsPerPage, offset)...)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	defer rows.Close()

	users := []userResponse{}
	for rows.Next() {
		user, err := scanUser(rows)
		if err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		users = append(users, user)
	}
	rows.Close()
	for index := range users {
		users[index].Connections = server.liveAccountTokens(users[index].ID)
		users[index].Invitation = server.memberLink(users[index].ID)
	}
	respondItems(w, http.StatusOK, users, newPagination(count, page, itemsPerPage))
}

func (server *Server) handleFetchUser(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return
	}

	row := server.db.QueryRow(
		"SELECT "+userColumns+" FROM users WHERE id = ?", id,
	)
	user, err := scanUser(row)
	if errors.Is(err, sql.ErrNoRows) {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	user.Connections = server.liveAccountTokens(user.ID)
	user.Invitation = server.memberLink(user.ID)
	respondItem(w, http.StatusOK, user)
}

// usernamePattern — un nom de compte : celui que le kernel accepte pour lancer
// une partie (manager.usernamePattern), trois caractères au moins. Le nom
// devient un dossier (saves/<nom>) : ni `/`, ni `..` (revue de sécurité du
// kernel, #601). Le kernel les refusait déjà ; un compte au nom refusé ne
// pouvait que se connecter.
var usernamePattern = regexp.MustCompile(`^[A-Za-z0-9._-]{3,32}$`)

// newUsernameMax — la longueur d'un nom à la création d'un compte.
const newUsernameMax = 20

// assignableRole — les rangs qu'un administrateur donne : administrateur ou
// joueur. Ni root, ni un rang inventé : un rang négatif comptait comme
// administrateur, ici comme dans le kernel (« <= 1 »).
func assignableRole(level int) bool {
	return level == auth.RoleAdmin || level == auth.RoleUser
}

func (server *Server) handleCreateUser(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	// LE MOT DE PASSE OU LE LIEN, AU CHOIX DE L'ADMINISTRATEUR (le porteur, 2026-11-26 : « Il faut que l'administrateur
	// ait le choix. […] Il peut donc donner un mot de passe défaut ou envoyer un lien d'invitation ») : `password`
	// donné, il suit la règle de tout mot de passe (PasswordRefusals) et le compte naît sans lien ; absent, le membre le
	// choisit par son lien (chantier 55).
	var body struct {
		Username    string    `json:"username"`
		DisplayName string    `json:"display_name"`
		RoleLevel   *int      `json:"role_level"`
		Consoles    *[]string `json:"consoles"`
		Password    string    `json:"password"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	roleLevel := auth.RoleUser
	if body.RoleLevel != nil {
		roleLevel = *body.RoleLevel
	}

	if roleLevel == auth.RoleRoot {
		respondErrorCode(w, http.StatusForbidden, "root_locked", "Cannot create another root account.")
		return
	}
	// Root ne crée que des admins (chantier 94) : c'est tout ce qu'il fait.
	if principal.IsRoot() && roleLevel != auth.RoleAdmin {
		respondErrorCode(w, http.StatusForbidden, "root_creates_admins", "The root account only creates admin accounts.")
		return
	}
	if !assignableRole(roleLevel) {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "Role must be 1 (admin) or 2 (user).")
		return
	}
	grants := consoles.GrantAll
	if body.Consoles != nil {
		parsed, err := consoles.ParseGrants(*body.Consoles)
		if err != nil {
			respondErrorCode(w, http.StatusBadRequest, "bad_request", err.Error())
			return
		}
		grants = parsed
	}
	// UN NOUVEAU COMPTE : 20 caractères au plus (le porteur, 2026-11-25 : « pas d'espace, minimum 3 characters et max
	// 20 », la règle de Réglages › Membres) ; les comptes d'avant, jusqu'à 32, se connectent et jouent toujours
	// (usernamePattern, celui du kernel).
	if !usernamePattern.MatchString(body.Username) || len(body.Username) > newUsernameMax {
		respondErrorCode(w, http.StatusBadRequest, "username_invalid", "Username must be 3 to 20 letters, digits, dots, dashes or underscores.")
		return
	}
	if body.Password != "" {
		server.createUserWithPassword(w, principal, body.Username, body.DisplayName, body.Password, roleLevel, grants)
		return
	}
	// Le compte et son lien, dans la même transaction : un compte n'existe
	// jamais sans le moyen d'y entrer.
	label := body.DisplayName
	if label == "" {
		label = body.Username
	}
	var userID int64
	link, err := server.inTransaction(func(transaction *sql.Tx) (memberLinkResponse, error) {
		result, err := transaction.Exec(
			`INSERT INTO users (username, hashed_password, display_name, role_level, created_at, created_by_id, consoles)
			 VALUES (?, '', ?, ?, ?, ?, ?)`,
			body.Username, body.DisplayName, roleLevel, now(), principal.ID, grants,
		)
		if err != nil {
			return memberLinkResponse{}, err
		}
		userID, _ = result.LastInsertId()

		return replaceMemberLink(transaction, InvitationJoin, userID, label, principal)
	})
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			respondErrorCode(w, http.StatusConflict, "username_taken", "Username already taken.")
			return
		}
		slog.Error("create member failed", "username", body.Username, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	server.accountsChanged()
	slog.Info("member invited", "username", body.Username, "by", principal.Username, "until", link.ExpiresAt)
	respondItem(w, http.StatusCreated, server.memberWithLink(userID, link))
}

// createUserWithPassword — un compte dont l'administrateur donne le mot de passe : la règle de tout mot de passe, puis
// le compte, sans lien (il peut entrer tout de suite).
func (server *Server) createUserWithPassword(w http.ResponseWriter, principal auth.Principal, username, displayName, password string, roleLevel int, grants string) {
	if refusals := auth.PasswordRefusals(password); len(refusals) > 0 {
		respondPasswordRefused(w, refusals)
		return
	}
	hashed, err := auth.HashPassword(password)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	created := now()
	result, err := server.db.Exec(
		`INSERT INTO users (username, hashed_password, display_name, role_level, created_at, created_by_id, consoles, password_set_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		username, hashed, displayName, roleLevel, created, principal.ID, grants, created,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			respondErrorCode(w, http.StatusConflict, "username_taken", "Username already taken.")
			return
		}
		slog.Error("create member failed", "username", username, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	userID, _ := result.LastInsertId()
	server.closeFirstLaunch(userID)
	server.accountsChanged()
	slog.Info("member created with a password", "username", username, "by", principal.Username)
	respondItem(w, http.StatusCreated, server.memberResponse(userID))
}

func (server *Server) handleUpdateUser(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return
	}

	var targetRole int
	err = server.db.QueryRow(`SELECT role_level FROM users WHERE id = ?`, id).Scan(&targetRole)
	if errors.Is(err, sql.ErrNoRows) {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if targetRole == auth.RoleRoot {
		respondErrorCode(w, http.StatusForbidden, "root_locked", "Cannot modify the root account.")
		return
	}

	// `password` n'est plus un champ (chantier 55) : un administrateur
	// réinitialise (member_links.go), il ne choisit plus.
	var body struct {
		DisplayName *string   `json:"display_name"`
		RoleLevel   *int      `json:"role_level"`
		Consoles    *[]string `json:"consoles"`
		// MfaRequired — imposer la double authentification à ce membre (chantier 80).
		MfaRequired *bool `json:"mfa_required"`
		// Suspended — le suspendre, ou lever sa suspension (`#852`, account_state.go) ; jamais son propre compte : celui-là
		// se désactive depuis son profil (le porteur, 2026-12-08 : « en passant par profile et non par admin/members »).
		Suspended *bool `json:"suspended"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	if body.Suspended != nil && id == principal.ID {
		respondErrorCode(w, http.StatusForbidden, "own_account_suspend", "Cannot suspend your own account.")
		return
	}

	if body.RoleLevel != nil && *body.RoleLevel == auth.RoleRoot {
		respondErrorCode(w, http.StatusForbidden, "root_locked", "Cannot grant root access.")
		return
	}
	if body.RoleLevel != nil && !assignableRole(*body.RoleLevel) {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "Role must be 1 (admin) or 2 (user).")
		return
	}

	updates := map[string]any{}
	if body.Consoles != nil {
		grants, err := consoles.ParseGrants(*body.Consoles)
		if err != nil {
			respondErrorCode(w, http.StatusBadRequest, "bad_request", err.Error())
			return
		}
		updates["consoles"] = grants
	}
	if body.DisplayName != nil {
		updates["display_name"] = *body.DisplayName
	}
	if body.RoleLevel != nil {
		updates["role_level"] = *body.RoleLevel
	}
	if body.MfaRequired != nil {
		updates["mfa_required"] = *body.MfaRequired
	}
	if err := server.applyUserUpdate(id, updates); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if body.Suspended != nil {
		if err := server.setSuspended(id, *body.Suspended); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		slog.Info("member account", "user_id", id, "suspended", *body.Suspended, "by", principal.Username)
	}
	server.accountsChanged()
	respondItem(w, http.StatusOK, server.memberResponse(id))
}

func (server *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return
	}
	if id == principal.ID {
		respondErrorCode(w, http.StatusBadRequest, "own_account_delete", "Cannot delete your own account.")
		return
	}

	var (
		targetName string
		targetRole int
	)
	err = server.db.QueryRow(`SELECT username, role_level FROM users WHERE id = ?`, id).Scan(&targetName, &targetRole)
	if errors.Is(err, sql.ErrNoRows) {
		respondErrorCode(w, http.StatusNotFound, "not_found", "User not found.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if targetRole == auth.RoleRoot {
		respondErrorCode(w, http.StatusForbidden, "root_locked", "Cannot delete the root account.")
		return
	}

	// SUPPRIMER UN COMPTE, C'EST AUSSI SUPPRIMER CE QUI LUI APPARTIENT.
	//
	// Toutes les clés étrangères vers users(id) sont en NO ACTION, et
	// `foreign_keys=ON` (voir database.go) : un DELETE nu échouait donc en 500
	// dès que le compte avait un favori, une ligne d'historique ou un mapping
	// de manette. Relevé par l'utilisateur le 2026-09-18 — sur un compte dont
	// il venait justement d'effacer les sauvegardes, ce qui n'y était pour
	// rien : les sauvegardes sont des FICHIERS, la base n'en sait rien. Les
	// deux faits paraissaient liés, ils ne l'étaient pas.
	//
	// Deux traitements, et la distinction EST le correctif :
	//   - ce qui APPARTIENT à la personne part avec elle ;
	//   - ce qui note seulement QUI A CRÉÉ une ressource partagée (un autre
	//     compte, un jeton de catalogue, un montage distant, un serveur
	//     fédéré) perd son auteur, et rien d'autre. Supprimer un
	//     administrateur ne doit ni révoquer les accès qu'il a distribués, ni
	//     effacer les comptes qu'il a créés.
	//
	// SES SAUVEGARDES PARTENT AUSSI (le porteur, 2026-11-14 : « Supprimer ») :
	// ce sont des fichiers, au kernel, qui les efface quand la liste des comptes
	// le nomme supprimé (server.deleted). Pas en silence : la fenêtre qui
	// confirme la suppression le dit.
	ownedByUser := []string{
		// Ses parties, dans leur propre base (database/usage.go).
		"usage.play_history",
		"controller_mappings", "key_mappings",
		"key_positionings", "notification_preferences", "push_subscriptions",
		// Ses jetons chez nos amis (chantier 20) : ses comptes là-bas, à lui.
		"federated_accounts",
		// Ses favoris (favorites.go).
		"favorites",
		// Les disques internes qu'il a cachés (hidden_disks.go).
		"hidden_disks",
		// Sa double authentification (mfa.go).
		"user_mfa",
	}
	// Chaque table et sa colonne d'auteur. LE FOURNISSEUR DE MÉTADONNÉES (chantier 49) note QUI a enregistré ses
	// clés (`metadata_services.updated_by_id`) : il perd son auteur, jamais son réglage — il manquait ici, et
	// supprimer un administrateur qui avait configuré un fournisseur échouait sur la clé étrangère (un 500).
	authoredByUser := []struct{ table, column string }{
		{"users", "created_by_id"}, {"federation_tokens", "created_by_id"},
		{"federation_servers", "created_by_id"}, {"metadata_services", "updated_by_id"},
	}

	transaction, err := server.db.Begin()
	if err != nil {
		slog.Error("delete user: begin failed", "user_id", id, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}

	defer transaction.Rollback()

	// Les noms de tables et de colonnes sont des constantes écrites juste
	// au-dessus, jamais une valeur venue de la requête.
	for _, table := range ownedByUser {
		if _, err := transaction.Exec("DELETE FROM "+table+" WHERE user_id = ?", id); err != nil {
			slog.Error("delete user: owned rows failed", "user_id", id, "table", table, "error", err)
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

			return
		}
	}

	for _, authored := range authoredByUser {
		if _, err := transaction.Exec("UPDATE "+authored.table+" SET "+authored.column+" = NULL WHERE "+authored.column+" = ?", id); err != nil {
			slog.Error("delete user: authorship failed", "user_id", id, "table", authored.table, "error", err)
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

			return
		}
	}

	// JOURNALISER L'ERREUR RÉELLE. Le client ne doit rien apprendre de la
	// base, mais nous si : « Internal server error. » était tout ce qui
	// existait, côté écran comme côté machine, et c'est pourquoi ce défaut
	// n'avait aucune piste à offrir.
	if _, err := transaction.Exec(`DELETE FROM users WHERE id = ?`, id); err != nil {
		slog.Error("delete user failed", "user_id", id, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}

	if err := transaction.Commit(); err != nil {
		slog.Error("delete user: commit failed", "user_id", id, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}

	slog.Info("user deleted", "user_id", id, "username", targetName, "by", principal.Username)
	server.deleted.add(targetName, time.Now())
	// Sa liste FE est partie avec lui : un serveur que plus personne n'y a, et qui n'est pas jumelé, part aussi.
	server.forgetOrphanServers()
	server.accountsChanged()
	w.WriteHeader(http.StatusNoContent)
}

// ── helpers ──

func (server *Server) fetchUserResponse(userID int64) userResponse {
	row := server.db.QueryRow(
		"SELECT "+userColumns+" FROM users WHERE id = ?", userID,
	)
	user, err := scanUser(row)
	if err != nil {
		slog.Error("fetch user failed", "user_id", userID, "error", err)
	}
	return user
}

// ownAccount — un compte tel qu'il se lit lui-même (`/auth/me`, l'ouverture de sa session) : avec l'apparence qu'il a
// choisie (`#1073`). Les listes de l'administrateur ne la portent pas.
func (server *Server) ownAccount(userID int64) userResponse {
	user := server.fetchUserResponse(userID)
	var look sql.NullString
	if err := server.db.QueryRow(`SELECT appearance FROM users WHERE id = ?`, userID).Scan(&look); err == nil && look.Valid {
		user.Appearance = json.RawMessage(look.String)
	}

	return user
}

// memberResponse — un compte tel que l'écran « Membres » le montre, jeton
// compris (chantier 20) : la réponse d'une création ou d'une modification
// remplace sa ligne sur place, et ne doit pas lui faire perdre son jeton.
func (server *Server) memberResponse(userID int64) userResponse {
	user := server.fetchUserResponse(userID)
	user.Connections = server.liveAccountTokens(userID)
	user.Invitation = server.memberLink(userID)

	return user
}

func (server *Server) verifyCurrentPassword(userID int64, password string) bool {
	var hashed string
	err := server.db.QueryRow(`SELECT hashed_password FROM users WHERE id = ?`, userID).Scan(&hashed)
	return err == nil && auth.VerifyPassword(password, hashed)
}

func (server *Server) applyUserUpdate(userID int64, updates map[string]any) error {
	if len(updates) == 0 {
		return nil
	}
	columns := []string{}
	args := []any{}
	for column, value := range updates {
		columns = append(columns, column+" = ?")
		args = append(args, value)
	}
	args = append(args, userID)
	_, err := server.db.Exec(
		fmt.Sprintf("UPDATE users SET %s WHERE id = ?", strings.Join(columns, ", ")),
		args...,
	)
	return err
}

func queryInt(r *http.Request, name string, fallback int) int {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return value
}
