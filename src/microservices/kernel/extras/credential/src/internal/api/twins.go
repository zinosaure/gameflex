package api

// LES JUMELAGES — GameFlex EX (chantier 107 ; le porteur, 2026-12-16 : « On fait le jumelage qu'une seule fois et les 2
// serveurs se partagent les contenus »).
//
// Un jumelage a deux moitiés, de chaque côté : l'accès que je délivre à l'autre (`federation_tokens`, rattaché à son
// serveur par `server_id` : ce que je partage avec lui, le relais) et le jeton qu'il m'a délivré
// (`federation_servers.token`). Il se fait une fois, par le code d'appairage seul :
//
//  1. chez celui qui tape le code (B), le kernel demande ici une moitié en attente — l'accès qu'il délivrera à l'autre
//     (POST /internal/federation/twins/pending) ;
//  2. il échange le code chez l'autre (A) en apportant ce jeton et son adresse : le service des comptes de A, en
//     consommant le code, range B avec ce jeton et lui délivre son propre accès (deliverTwin) ;
//  3. B range A avec le jeton reçu et y rattache sa moitié en attente (POST /internal/federation/twins). Un échange
//     refusé la retire (DELETE /internal/federation/twins/pending/{id}) ; une moitié restée en attente part au
//     démarrage (database.twinBothWays).
//
// PAS D'ÉCHÉANCE : il dure jusqu'à ce que l'un des deux administrateurs le retire. Le kernel qui le retire prévient
// l'autre, avec le jeton que celui-ci nous avait délivré (son POST /internal/federation/twins/forget), puis le retire ici
// (DELETE /internal/federation/twins/{id}) : ses deux moitiés partent, des deux côtés. Un jumelage refait remplace
// l'ancien.

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"gameflex/credential/internal/config"
	"gameflex/credential/internal/database"
)

// Twin — la moitié du jumelage qu'apporte le serveur qui échange un code de serveur : son adresse (`Link`), le jeton
// qu'il nous délivre (`Token`) ; et notre nom, sous lequel il nous connaît (`Self`).
type Twin struct {
	Link  string
	Token string
	Self  string
}

// ErrTwinRequired — un serveur a échangé un code de serveur sans apporter sa moitié du jumelage : rien n'est consommé.
var ErrTwinRequired = errors.New("a server twins both ways")

// trimmed — sans espaces, l'adresse sans sa barre finale.
func (twin Twin) trimmed() Twin {
	return Twin{Link: strings.TrimRight(strings.TrimSpace(twin.Link), "/"), Token: strings.TrimSpace(twin.Token), Self: strings.TrimSpace(twin.Self)}
}

// complete — l'adresse et le jeton y sont.
func (twin Twin) complete() bool {
	return twin.Link != "" && twin.Token != ""
}

// rangeTwin — le serveur jumelé, avec le jeton qu'il nous délivre, et l'accès que nous lui délivrons (`issued`) qui s'y
// rattache : sa ligne sans compte (les comptes fédérés ont chacun la leur). Un jumelage à refaire garde son nom et son code,
// prend le nouveau jeton, et ses anciens accès délivrés partent. Rend l'identifiant du serveur.
func (server *Server) rangeTwin(link, token, hostname, identity string, issued int64, createdBy any) (int64, error) {
	if hostname = trimmedTo(hostname, accountTokenLabelMax); hostname == "" {
		hostname = link
	}
	// Avant la transaction : la base n'a qu'une connexion (database.Open), que la transaction tiendrait.
	code := database.ServerCode(link, database.TakenServerCode(server.db))

	transaction, err := server.db.Begin()
	if err != nil {
		return 0, err
	}
	defer transaction.Rollback()

	if _, err := transaction.Exec(
		`INSERT INTO federation_servers (link, code, token, hostname, identity, created_at, created_by_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT (link, account) DO UPDATE SET token = excluded.token, identity = excluded.identity`,
		link, code, token, hostname, trimmedTo(identity, accountTokenLabelMax), now(), createdBy,
	); err != nil {
		return 0, fmt.Errorf("range the twin: %w", err)
	}
	var id int64
	if err := transaction.QueryRow(`SELECT id FROM federation_servers WHERE link = ? AND account = ''`, link).Scan(&id); err != nil {
		return 0, fmt.Errorf("range the twin: %w", err)
	}
	if _, err := transaction.Exec(`DELETE FROM federation_tokens WHERE server_id = ? AND id <> ?`, id, issued); err != nil {
		return 0, fmt.Errorf("replace the former twin: %w", err)
	}
	result, err := transaction.Exec(`UPDATE federation_tokens SET server_id = ?, label = ?, kind = 'server' WHERE id = ?`, id, hostname, issued)
	if err != nil {
		return 0, fmt.Errorf("attach the issued half: %w", err)
	}
	if attached, _ := result.RowsAffected(); attached == 0 {
		return 0, errors.New("the issued half is gone")
	}
	if err := transaction.Commit(); err != nil {
		return 0, err
	}

	return id, nil
}

// issueHalf — l'accès que nous délivrons à un serveur, pas encore rattaché : le jeton (montré cette fois seulement) et
// son identifiant.
func (server *Server) issueHalf(label, scopes string, relayAllowed bool, createdBy any) (int64, string, error) {
	secret := config.RandomToken(32)
	inserted, err := server.db.Exec(
		`INSERT INTO federation_tokens (label, scopes, relay_allowed, token_hash, prefix, created_at, created_by_id, kind)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'server')`,
		trimmedTo(label, accountTokenLabelMax), scopes, relayAllowed, hashToken(secret), secret[:tokenPrefixLength], now(), createdBy,
	)
	if err != nil {
		return 0, "", fmt.Errorf("create the issued half: %w", err)
	}
	id, _ := inserted.LastInsertId()

	return id, secret, nil
}

// deliverTwin — chez celui qui a montré le code (A) : le serveur qui l'échange (B) apporte sa moitié ; nous le rangeons
// avec elle, et lui délivrons la nôtre — les portées et le relais choisis avec le code. `from` : son nom, qui nomme aussi
// l'accès. `vpnKey` : son tunnel, attaché à l'accès né ici, comme pour un appareil (deliverVPN).
func (server *Server) deliverTwin(label, scopes string, rights accessRights, createdBy sql.NullInt64, from, address, vpnKey string, twin Twin) (Redeemed, error) {
	name := pairedName(from, address)
	if name == "" {
		name = label
	}
	issued, secret, err := server.issueHalf(name, scopes, rights.RelayAllowed, createdBy)
	if err != nil {
		return Redeemed{}, err
	}
	if _, err := server.rangeTwin(twin.Link, twin.Token, name, twin.Self, issued, createdBy); err != nil {
		_, _ = server.db.Exec(`DELETE FROM federation_tokens WHERE id = ?`, issued)

		return Redeemed{}, err
	}
	server.twinsChanged()
	slog.Info("twinned", "with", name, "link", twin.Link, "from", address)

	return Redeemed{Kind: InvitationFederation, Token: secret, Identity: name, Scopes: scopes,
		VPN: server.deliverVPN(vpnKey, vpnDeviceLabel(from, name), vpnAccess{federation: issued})}, nil
}

// twinsChanged — un jumelage fait ou retiré : la copie des kernels (les accès délivrés) et le client VPN suivent.
func (server *Server) twinsChanged() {
	server.accountsChanged()
	server.vpnClientChanged()
}

// handlePendingTwin — POST /internal/federation/twins/pending {link} : chez celui qui tape le code (B), l'accès qu'il
// délivrera à l'autre, en attente — rendu avec son jeton, que le kernel apporte à l'échange. Il ne partage que les jeux
// (le catalogue) ; le reste se règle ensuite, sur la page du jumelage.
func (server *Server) handlePendingTwin(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Link string `json:"link"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	id, secret, err := server.PendingTwin(body.Link)
	if errors.Is(err, errTwinIncomplete) {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "A link is required.")

		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	respondItem(w, http.StatusCreated, map[string]any{"id": id, "token": secret})
}

// handleDropPendingTwin — DELETE /internal/federation/twins/pending/{id} : l'échange a été refusé, l'accès en attente
// part. Un accès déjà rattaché à son serveur n'est pas touché.
func (server *Server) handleDropPendingTwin(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err := server.DropPendingTwin(id); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleCompleteTwin — POST /internal/federation/twins {pending, link, token, hostname, identity} : chez B, l'échange a
// réussi — l'autre serveur, avec le jeton qu'il nous a délivré, et notre moitié en attente qui s'y rattache.
func (server *Server) handleCompleteTwin(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Pending  int64  `json:"pending"`
		Link     string `json:"link"`
		Token    string `json:"token"`
		Hostname string `json:"hostname"`
		Identity string `json:"identity"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	id, err := server.CompleteTwin(body.Pending, body.Link, body.Token, body.Hostname, body.Identity)
	if errors.Is(err, errTwinIncomplete) {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "A pending half, a link and a token are required.")

		return
	}
	if err != nil {
		slog.Error("twin not ranged", "link", body.Link, "error", err)
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	var item FederationServer
	var identity sql.NullString
	if err := server.db.QueryRow(`SELECT id, link, code, hostname, identity FROM federation_servers WHERE id = ?`, id).
		Scan(&item.ID, &item.Link, &item.Code, &item.Hostname, &identity); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	item.Identity = identity.String
	respondItem(w, http.StatusCreated, item)
}

// Untwin — les deux moitiés d'un jumelage partent : le jeton gardé, les accès délivrés, et sa ligne. Les comptes FE
// de ce serveur sont leurs propres entrées (une par compte) : ils restent. Faux si ce serveur n'était pas jumelé.
func (server *Server) Untwin(id int64) (bool, error) {
	result, err := server.db.Exec(`UPDATE federation_servers SET token = '' WHERE id = ? AND token <> ''`, id)
	if err != nil {
		return false, err
	}
	twinned, _ := result.RowsAffected()
	if _, err := server.db.Exec(`DELETE FROM federation_tokens WHERE server_id = ?`, id); err != nil {
		return false, err
	}
	server.forgetOrphanServers()
	server.twinsChanged()

	return twinned > 0, nil
}

// handleRemoveTwin — DELETE /internal/federation/twins/{id} : l'administrateur retire le jumelage (le kernel a déjà
// prévenu l'autre serveur, s'il répondait).
func (server *Server) handleRemoveTwin(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Server not found.")

		return
	}
	twinned, err := server.Untwin(id)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	if !twinned {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Server not found.")

		return
	}
	slog.Info("untwinned", "server", id)
	w.WriteHeader(http.StatusNoContent)
}

// handleForgetTwin — POST /internal/federation/twins/forget {token} : l'autre serveur a retiré notre jumelage ; il le
// dit avec le jeton que nous lui avions délivré. Les deux moitiés partent ici aussi. 404 si ce jeton n'est pas celui
// d'un jumelage.
func (server *Server) handleForgetTwin(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Token string `json:"token"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	forgotten, err := server.ForgetTwin(body.Token)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")

		return
	}
	if !forgotten {
		respondErrorCode(w, http.StatusNotFound, "not_found", "No twin has this token.")

		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// errTwinIncomplete — une moitié en attente sans adresse, un jumelage sans moitié, sans adresse ou sans jeton.
var errTwinIncomplete = errors.New("a twin needs a pending half, a link and a token")

// PendingTwin — notre moitié en attente pour l'autre serveur, à `link` (handlePendingTwin ; le téléphone l'appelle
// directement) : son identifiant et son jeton.
func (server *Server) PendingTwin(link string) (int64, string, error) {
	link = strings.TrimRight(strings.TrimSpace(link), "/")
	if link == "" {
		return 0, "", errTwinIncomplete
	}

	return server.issueHalf(link, ScopeCatalog, false, nil)
}

// DropPendingTwin — l'échange refusé : la moitié en attente part (une moitié rattachée n'est pas touchée).
func (server *Server) DropPendingTwin(id int64) error {
	_, err := server.db.Exec(`DELETE FROM federation_tokens WHERE id = ? AND kind = 'server' AND server_id IS NULL`, id)

	return err
}

// CompleteTwin — l'autre serveur rangé avec son jeton, notre moitié en attente rattachée : l'identifiant du serveur.
func (server *Server) CompleteTwin(pending int64, link, token, hostname, identity string) (int64, error) {
	twin := Twin{Link: link, Token: token}.trimmed()
	if !twin.complete() || pending == 0 {
		return 0, errTwinIncomplete
	}
	id, err := server.rangeTwin(twin.Link, twin.Token, hostname, identity, pending, nil)
	if err != nil {
		return 0, err
	}
	server.twinsChanged()
	slog.Info("twinned", "with", hostname, "link", twin.Link)

	return id, nil
}

// ForgetTwin — l'autre serveur retire le jumelage, avec le jeton que nous lui avons délivré : faux s'il n'est pas
// celui d'un jumelage.
func (server *Server) ForgetTwin(token string) (bool, error) {
	var serverID sql.NullInt64
	err := server.db.QueryRow(`SELECT server_id FROM federation_tokens WHERE token_hash = ?`, hashToken(strings.TrimSpace(token))).Scan(&serverID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !serverID.Valid) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if _, err := server.Untwin(serverID.Int64); err != nil {
		return false, err
	}
	slog.Info("untwinned by the other server", "server", serverID.Int64)

	return true, nil
}

// withIssuedHalves — chaque serveur jumelé avec l'accès que nous lui délivrons (la liste de l'administrateur).
func (server *Server) withIssuedHalves(items []FederationServer) error {
	rows, err := server.db.Query(`SELECT server_id, id, label, scopes, prefix, created_at, last_used_at, relay_allowed, relayed_servers, kind
		FROM federation_tokens WHERE server_id IS NOT NULL`)
	if err != nil {
		return err
	}
	defer rows.Close()
	byServer := map[int64]*federationTokenResponse{}
	for rows.Next() {
		var (
			serverID              int64
			item                  federationTokenResponse
			createdAt, lastUsedAt sql.NullString
			relayed               string
		)
		if err := rows.Scan(&serverID, &item.ID, &item.Label, &item.Scopes, &item.Prefix, &createdAt, &lastUsedAt, &item.RelayAllowed, &relayed, &item.Kind); err != nil {
			return err
		}
		item.CreatedAt = isoDatetime(createdAt)
		item.LastUsedAt = isoDatetime(lastUsedAt)
		item.RelayedServers = parseRelayed(relayed)
		byServer[serverID] = &item
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for index := range items {
		items[index].Issued = byServer[items[index].ID]
	}

	return nil
}
