package api

// LA LISTE FE D'UN COMPTE (chantier 107 ; avant, chantier 20 : mon compte chez un serveur du registre). Le porteur,
// 2026-12-16 : « Chaque compte aura sa liste de FE propre à lui ». Tout compte, administrateur ou joueur, ajoute
// lui-même ses comptes fédérés — « Rajouter un compte fédéré » (le porteur, 2026-12-23) : l'adresse du serveur, le nom
// du compte là-bas et le code à 6 chiffres de son « Fédérer mon compte ». Le kernel l'essaie chez lui avant de le
// confier ici, avec le nom du compte là-bas ; il lit le catalogue avec ce jeton, et l'échange contre une session quand le
// compte y joue. La connexion n'a plus d'échéance : elle vaut jusqu'à ce qu'on la révoque.
//
// UNE ENTRÉE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23 : « un seul serveur peut servir plusieurs comptes en FE ») :
// chaque compte va au registre (`federation_servers`) sur sa propre ligne — l'adresse et le compte —, avec son code,
// sans jeton de jumelage. Elle n'y reste que tant qu'un compte d'ici l'a dans sa liste. Gardé avec le compte d'ici,
// donc sur tous ses appareils.
//
// Tout passe par le plan interne : ce jeton ouvre un compte chez quelqu'un d'autre, il ne ressort jamais vers un
// navigateur.

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/database"
)

// ErrNoFederatedAccount — ce membre n'a pas de jeton pour ce serveur (ou l'un
// des deux n'existe pas).
var ErrNoFederatedAccount = errors.New("no federated account")

// ErrOtherAccount — se reconnecter à une entrée avec un autre compte de là-bas : chaque compte est sa propre entrée
// (« Rajouter un compte fédéré » en fait une autre).
var ErrOtherAccount = errors.New("another account of this server")

// FederatedAccountToken — le jeton que ce membre a collé pour ce serveur. Le kernel le demande pour ouvrir une session
// chez lui : c'est sa dernière utilisation (chantier 90, « Connecté • dernière utilisation »).
func (server *Server) FederatedAccountToken(username string, serverID int64) (string, error) {
	var token string
	err := server.db.QueryRow(
		`SELECT a.token FROM federated_accounts a JOIN users u ON u.id = a.user_id
		 WHERE u.username = ? AND a.server_id = ?`,
		username, serverID,
	).Scan(&token)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNoFederatedAccount
	}
	if err == nil {
		_, _ = server.db.Exec(`UPDATE federated_accounts SET last_used_at = ?
			WHERE server_id = ? AND user_id = (SELECT id FROM users WHERE username = ?)`, now(), serverID, username)
	}

	return token, err
}

// handleListMyFederatedAccounts — GET /api/v1/auth/me/federated-accounts : ma liste FE — chaque compte fédéré, son
// serveur, depuis quand et ma dernière utilisation. Jamais les jetons.
func (server *Server) handleListMyFederatedAccounts(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if refuseFederated(w, principal) {
		return
	}
	rows, err := server.db.Query(`SELECT server_id, account, created_at, last_used_at FROM federated_accounts
		WHERE user_id = ? ORDER BY server_id`, principal.ID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var (
			serverID          int64
			account           string
			created, lastUsed sql.NullString
		)
		if err := rows.Scan(&serverID, &account, &created, &lastUsed); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		items = append(items, map[string]any{"server_id": serverID, "account": account, "created_at": isoDatetime(created),
			"last_used_at": isoDatetime(lastUsed)})
	}
	respondItems(w, http.StatusOK, items, newPagination(len(items), 1, allItems))
}

// FederatedAccess — l'accès d'un compte d'ici chez un compte fédéré de sa liste : son jeton, et le nom de ce compte
// là-bas.
type FederatedAccess struct {
	Token   string
	Account string
	// AccountName — le nom affiché de ce compte là-bas, tel que sa session l'a dit ; vide, l'entrée garde le sien.
	AccountName string
}

// AddFederatedAccount — AJOUTER UN COMPTE FÉDÉRÉ À LA LISTE de ce membre : son entrée (l'adresse et le compte de
// là-bas) entre au registre si elle n'y est pas, sans jumelage, avec son code ; puis l'accès du membre s'y range — il
// remplace le précédent. Rend l'entrée.
func (server *Server) AddFederatedAccount(username, link, hostname, identity string, access FederatedAccess) (FederationServer, error) {
	link = strings.TrimRight(strings.TrimSpace(link), "/")
	if link == "" || strings.TrimSpace(access.Token) == "" {
		return FederationServer{}, ErrNoFederatedAccount
	}
	var userID int64
	if err := server.db.QueryRow(`SELECT id FROM users WHERE username = ?`, username).Scan(&userID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return FederationServer{}, ErrNoFederatedAccount
		}

		return FederationServer{}, err
	}
	hostname = strings.TrimSpace(hostname)
	if hostname == "" {
		hostname = link
	}
	// Le code se tire AVANT l'écriture : la base n'a qu'une connexion.
	account := trimmedTo(access.Account, accountTokenLabelMax)
	if account == "" {
		return FederationServer{}, ErrNoFederatedAccount
	}
	var item FederationServer
	var known sql.NullString
	// Déjà au registre, l'entrée garde son code ; sinon, le sien se tire de l'adresse et du compte, AVANT l'écriture —
	// la base n'a qu'une connexion.
	err := server.db.QueryRow(`SELECT id FROM federation_servers WHERE link = ? AND lower(account) = lower(?)`, link, account).Scan(&item.ID)
	if errors.Is(err, sql.ErrNoRows) {
		code := database.AccountCode(link, account, database.TakenServerCode(server.db))
		result, insertErr := server.db.Exec(`INSERT INTO federation_servers (link, account, code, token, hostname, identity, created_at, created_by_id)
			VALUES (?, ?, ?, '', ?, ?, ?, ?)`,
			link, account, code, trimmedTo(hostname, accountTokenLabelMax), strings.TrimSpace(identity), now(), userID)
		if insertErr != nil {
			return FederationServer{}, insertErr
		}
		item.ID, err = result.LastInsertId()
	}
	if err != nil {
		return FederationServer{}, err
	}
	if err := server.SetFederatedAccountToken(username, item.ID, access); err != nil {
		return FederationServer{}, err
	}
	if err := server.db.QueryRow(`SELECT id, link, account, account_name, code, hostname, identity FROM federation_servers WHERE id = ?`, item.ID).
		Scan(&item.ID, &item.Link, &item.Account, &item.AccountName, &item.Code, &item.Hostname, &known); err != nil {
		return FederationServer{}, err
	}
	item.Identity = known.String
	server.vpnClientChanged()

	return item, nil
}

// SetFederatedAccountToken — garder l'accès de ce membre chez ce compte fédéré de sa liste ; il remplace le précédent
// (se reconnecter avec un nouveau code). Le compte de là-bas est celui de l'entrée, ou ErrOtherAccount ; un jumelage
// (sans compte) n'est l'entrée d'aucun : ErrNoFederatedAccount.
func (server *Server) SetFederatedAccountToken(username string, serverID int64, access FederatedAccess) error {
	account := strings.TrimSpace(access.Account)
	var entry string
	if err := server.db.QueryRow(`SELECT account FROM federation_servers WHERE id = ?`, serverID).Scan(&entry); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNoFederatedAccount
		}

		return err
	}
	if entry == "" {
		return ErrNoFederatedAccount
	}
	if !strings.EqualFold(entry, account) {
		return ErrOtherAccount
	}
	result, err := server.db.Exec(
		`INSERT INTO federated_accounts (user_id, server_id, token, account, created_at)
		 SELECT u.id, s.id, ?, ?, ? FROM users u, federation_servers s WHERE u.username = ? AND s.id = ?
		 ON CONFLICT (user_id, server_id) DO UPDATE SET token = excluded.token, account = excluded.account,
		 created_at = excluded.created_at, last_used_at = NULL`,
		strings.TrimSpace(access.Token), account, now(), username, serverID,
	)
	if err != nil {
		return err
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		return ErrNoFederatedAccount
	}
	// Le nom affiché du compte, tel que la connexion vient de le dire : l'entrée le montre.
	if name := trimmedTo(access.AccountName, accountTokenLabelMax); name != "" {
		if _, err := server.db.Exec(`UPDATE federation_servers SET account_name = ? WHERE id = ?`, name, serverID); err != nil {
			return err
		}
	}

	return nil
}

// ForgetFederatedAccountToken — RETIRER CE COMPTE FÉDÉRÉ DE LA LISTE de ce membre. Une entrée que plus aucun compte
// d'ici n'a dans sa liste, et qui n'est pas jumelée, quitte aussi le registre.
func (server *Server) ForgetFederatedAccountToken(username string, serverID int64) error {
	result, err := server.db.Exec(
		`DELETE FROM federated_accounts WHERE server_id = ? AND user_id = (SELECT id FROM users WHERE username = ?)`,
		serverID, username,
	)
	if err != nil {
		return err
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		return ErrNoFederatedAccount
	}
	server.forgetOrphanServers()

	return nil
}

// forgetOrphanServers — les serveurs du registre sans jumelage ni compte FE partent (chantier 107). Le meilleur
// effort : une ligne qui resterait ne se montre à personne.
func (server *Server) forgetOrphanServers() {
	result, err := server.db.Exec(`DELETE FROM federation_servers WHERE token = ''
		AND NOT EXISTS (SELECT 1 FROM federated_accounts a WHERE a.server_id = federation_servers.id)`)
	if err != nil {
		return
	}
	if affected, _ := result.RowsAffected(); affected > 0 {
		server.vpnClientChanged()
	}
}

// federatedAccountOf — le membre et le serveur nommés par la requête :
// `?username=…&server=…`. Répond lui-même en cas d'échec.
func federatedAccountOf(w http.ResponseWriter, username, rawServer string) (string, int64, bool) {
	username = strings.TrimSpace(username)
	serverID, err := strconv.ParseInt(strings.TrimSpace(rawServer), 10, 64)
	if username == "" || err != nil {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "A member and a server are required.")

		return "", 0, false
	}

	return username, serverID, true
}

// handleInternalFederatedAccount — GET /internal/federation/accounts
// ?username=…&server=… : le jeton de ce membre pour ce serveur, ou 404.
func (server *Server) handleInternalFederatedAccount(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	username, serverID, ok := federatedAccountOf(w, r.URL.Query().Get("username"), r.URL.Query().Get("server"))
	if !ok {
		return
	}
	token, err := server.FederatedAccountToken(username, serverID)
	if errors.Is(err, ErrNoFederatedAccount) {
		respondErrorCode(w, http.StatusNotFound, "no_token_here", "No token for this server.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, map[string]string{"token": token})
}

// federatedAccessBody — l'accès d'un membre tel que le kernel le confie, déjà essayé chez le serveur.
type federatedAccessBody struct {
	Username string `json:"username"`
	Server   int64  `json:"server"`
	Token    string `json:"token"`
	Account  string `json:"account"`
	// AccountName — le nom affiché de ce compte là-bas (sa session) : celui que l'entrée montre.
	AccountName string `json:"account_name"`
	// Link, Hostname, Identity — à l'ajout d'un serveur (POST) : son adresse, le nom qu'il se donne, et sous quel nom
	// il nous connaît.
	Link     string `json:"link"`
	Hostname string `json:"hostname"`
	Identity string `json:"identity"`
}

func (body federatedAccessBody) access() FederatedAccess {
	return FederatedAccess{Token: body.Token, Account: body.Account, AccountName: body.AccountName}
}

// handleInternalAddFederatedAccount — POST /internal/federation/accounts {username, link, hostname, identity, token,
// account, account_name} : ajouter un compte fédéré à la liste de ce membre (AddFederatedAccount). Rend son entrée.
func (server *Server) handleInternalAddFederatedAccount(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body federatedAccessBody
	if !decodeBody(w, r, &body) {
		return
	}
	if strings.TrimSpace(body.Username) == "" || strings.TrimSpace(body.Link) == "" || strings.TrimSpace(body.Token) == "" {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "A member, a link and a token are required.")
		return
	}
	item, err := server.AddFederatedAccount(strings.TrimSpace(body.Username), body.Link, body.Hostname, body.Identity, body.access())
	if errors.Is(err, ErrNoFederatedAccount) {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Unknown member.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusCreated, item)
}

// handleInternalSetFederatedAccount — PUT /internal/federation/accounts {username, server, token, account,
// account_name} : se reconnecter à un compte fédéré de sa liste ; le kernel l'a déjà essayé chez lui. 409 `otherAccount`
// pour un autre compte de ce serveur.
func (server *Server) handleInternalSetFederatedAccount(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body federatedAccessBody
	if !decodeBody(w, r, &body) {
		return
	}
	username, serverID, ok := federatedAccountOf(w, body.Username, strconv.FormatInt(body.Server, 10))
	if !ok {
		return
	}
	if strings.TrimSpace(body.Token) == "" {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "A token is required.")
		return
	}
	err := server.SetFederatedAccountToken(username, serverID, body.access())
	if errors.Is(err, ErrNoFederatedAccount) {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Unknown member or server.")
		return
	}
	if errors.Is(err, ErrOtherAccount) {
		respondErrorCode(w, http.StatusConflict, "otherAccount", "This entry plays with another account of this server.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleInternalForgetFederatedAccount — DELETE /internal/federation/accounts
// ?username=…&server=….
func (server *Server) handleInternalForgetFederatedAccount(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	username, serverID, ok := federatedAccountOf(w, r.URL.Query().Get("username"), r.URL.Query().Get("server"))
	if !ok {
		return
	}
	err := server.ForgetFederatedAccountToken(username, serverID)
	if errors.Is(err, ErrNoFederatedAccount) {
		respondErrorCode(w, http.StatusNotFound, "no_token_here", "No token for this server.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
