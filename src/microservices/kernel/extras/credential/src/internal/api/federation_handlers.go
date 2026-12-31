package api

// Jetons de catalogue — chantier 6.
//
// Un jeton donne à quelqu'un qui n'a pas de compte ici le droit de LIRE le
// catalogue et de télécharger un jeu ou un BIOS. Il n'ouvre ni session, ni
// sauvegarde, ni administration.
//
// Pourquoi ce service et pas le kernel : le kernel possède les fichiers,
// celui-ci possède l'identité et la base. Un jeton EST une identité — la
// plus pauvre qui soit, un nom et rien d'autre — donc il vit ici, et le
// kernel vient le faire vérifier par le plan interne. Une seule copie.
//
// Le secret ne sort qu'UNE fois, à la création. Ensuite la base n'en a que
// le SHA-256 : rien ne peut le ré-afficher, pas même l'administrateur qui
// l'a créé. C'est la contrepartie de ne pas avoir de compte en face — si le
// jeton se perd, on en crée un autre et on révoque l'ancien.
//
// C'EST LE LIEN, ET RIEN QUE LE LIEN (le porteur, 2026-10-21 : « le lien entre
// 2 serveurs reste comme avant »). Jouer chez nous depuis l'autre serveur ne
// passe jamais par lui : un membre d'en face qui a un compte ici colle le
// jeton de ce compte (account_tokens.go), et c'est son compte qui décide.

import (
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"gameflex/credential/internal/auth"
)

// tokenPrefixLength — de quoi reconnaître un jeton dans une liste sans
// jamais le redonner en entier.
const tokenPrefixLength = 8

// ScopeCatalog — lire le catalogue, télécharger un jeu ou un BIOS.
//
// Il n'y a toujours pas de portée "play". Lancer une session démarre un
// conteneur sur la machine de celui qui prête — mémoire, bloc de ports ICE,
// port alloué — et remoteplay touche une console physique chez lui. Prêter sa
// bibliothèque et prêter sa machine sont deux décisions différentes ; les
// confondre dans un même jeton, c'est faire prendre la seconde à quelqu'un
// qui croyait prendre la première.
//
// Ce commentaire posait aussi la condition à laquelle "play" devrait
// répondre : QUI joue. Le chantier 9 y répond sans ce jeton — on se CONNECTE
// au serveur d'en face avec un compte de chez lui, et il sait alors exactement
// qui est là ; depuis le chantier 20, avec le jeton de ce compte plutôt
// qu'un mot de passe (account_tokens.go). Un jeton de CATALOGUE n'aura donc
// jamais à porter cette question.
const ScopeCatalog = "catalog"

// LES CONSOLES D'UN ACCÈS (chantier 66) SONT PARTIES (chantier 107) : jouer chez nous depuis ailleurs est GameFlex FE,
// sous un compte d'ici, et ce sont les consoles de ce compte qui décident.

// ScopeMetadataProviders — PARTAGER MES FOURNISSEURS DE MÉTADONNÉES (chantier
// 57, `#719` ; le porteur, 2026-11-15 : « En plus de partager les jeux et
// consoles on propose de partager les fournisseurs metadata. Comme ça si je
// partage à moi-même il n'y a pas de risques d'abus de quota »). Avec elle, la
// recherche des fiches de ce serveur interroge aussi ses comptes (IGDB,
// SteamGridDB) pour le porteur du jeton, pour un titre qu'il n'a pas ; ses
// clés ne sortent jamais. Sans elle, il ne prête que les fiches de ses jeux.
// Coupée par défaut, et séparée : aucun jeton déjà distribué ne s'élargit sans
// qu'on le décide.
const ScopeMetadataProviders = "metadata-providers"

// grantableScopes — ce qu'un administrateur peut accorder. Une portée
// inconnue est REFUSÉE plutôt qu'ignorée : un jeton créé avec une faute de
// frappe ouvrirait moins que ce que son créateur croit, et rien ne le lui
// dirait avant que l'autre ne se plaigne.
var grantableScopes = map[string]bool{
	ScopeCatalog:           true,
	ScopeMetadataProviders: true,
}

// parseScopes — la liste demandée, nettoyée, dédoublonnée et remise dans un
// ordre stable. LE CATALOGUE EST TOUJOURS ACCORDÉ (le porteur, 2026-11-16 :
// « par défaut les jeux sont toujours autorisé ») : un accès délivré ouvre
// toujours les jeux ; les consoles et les fournisseurs de métadonnées s'y
// ajoutent ou non. Cela remplace « les consoles se demandent seules » (un
// jeton `devices` sans le catalogue n'existe plus). Vide veut donc dire
// ScopeCatalog, comme avant.
func parseScopes(asked []string) (string, error) {
	granted := []string{}
	seen := map[string]bool{}

	for _, one := range asked {
		scope := strings.TrimSpace(one)
		if scope == "" {
			continue
		}
		if !grantableScopes[scope] {
			return "", fmt.Errorf("unknown scope %q", scope)
		}
		if !seen[scope] {
			seen[scope] = true
			granted = append(granted, scope)
		}
	}

	if !seen[ScopeCatalog] {
		granted = append(granted, ScopeCatalog)
	}
	sort.Strings(granted)

	return strings.Join(granted, ","), nil
}

type federationTokenResponse struct {
	ID     int64  `json:"id"`
	Label  string `json:"label"`
	Prefix string `json:"prefix"`
	Scopes string `json:"scopes"`
	// RelayAllowed — le serveur qui a cet accès peut repasser nos jeux à ses appareils (chantier 83) ; RelayedServers —
	// les serveurs fédérés d'ici qu'on relaie au porteur de cet accès, un par un.
	RelayAllowed   bool    `json:"relay_allowed"`
	RelayedServers []int64 `json:"relayed_servers"`
	// Kind — qui a échangé l'accès (chantier 100, S2) : `server`, `phone`, `client`, ou vide (un jeton collé à la main) ;
	// `account` pour le jeton d'une connexion à un compte (chantier 107, accountCatalogToken).
	Kind string `json:"kind"`
	// Account, Consoles — le compte de cette connexion et les consoles qu'il peut lancer (chantier 107) : un compte de
	// chez nous qui lit notre catalogue depuis sa liste FE. Vides pour un jumelage.
	Account    string   `json:"account,omitempty"`
	Consoles   []string `json:"consoles,omitempty"`
	CreatedAt  any      `json:"created_at"`
	LastUsedAt any      `json:"last_used_at"`
	// Token n'est rempli qu'à la création, jamais dans une liste.
	Token string `json:"token,omitempty"`
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// handleListFederationTokens — GET /api/v1/catalog-tokens : LES ACCÈS DES APPAREILS (le téléphone, l'application GameFlex
// FE) — ceux d'un jumelage se lisent avec leur serveur (handleListFederationServers, `issued`) ; une moitié de jumelage
// en attente (sorte `server`, sans serveur, le temps de l'échange) n'y est pas.
func (server *Server) handleListFederationTokens(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	rows, err := server.db.Query(
		`SELECT id, label, scopes, prefix, created_at, last_used_at, relay_allowed, relayed_servers, kind FROM federation_tokens
		 WHERE server_id IS NULL AND kind <> 'server' ORDER BY id DESC`,
	)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	defer rows.Close()

	items := []federationTokenResponse{}
	for rows.Next() {
		var item federationTokenResponse
		var createdAt, lastUsedAt sql.NullString
		var relayed string
		if err := rows.Scan(&item.ID, &item.Label, &item.Scopes, &item.Prefix, &createdAt, &lastUsedAt, &item.RelayAllowed, &relayed, &item.Kind); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		item.CreatedAt = isoDatetime(createdAt)
		item.LastUsedAt = isoDatetime(lastUsedAt)
		item.RelayedServers = parseRelayed(relayed)
		items = append(items, item)
	}
	respondItems(w, http.StatusOK, items, newPagination(len(items), 1, allItems))
}

// handleUpdateFederationToken — PATCH /api/v1/catalog-tokens/{id} {label?, scopes?, relay_allowed?, relayed_servers?}.
// Le relais (chantier 83) ne se change jamais depuis une session venue d'ailleurs.
//
// Change CE QU'UN JETON OUVRE, sans toucher au secret. Les deux sont
// délibérément dissociés : le secret ne peut pas être réémis (la base n'en a
// que l'empreinte), mais ce qu'il ouvre est une décision qu'on doit pouvoir
// revoir.
//
// Sans cette route, élargir un accès obligeait à révoquer et recréer — donc à
// retourner coller un nouveau jeton sur chaque appareil qui l'avait. Cette
// friction pousse à tout accorder d'avance « au cas où », ce qui est
// exactement le contraire de ce que les portées séparées cherchent à obtenir.
//
// Elle ne donne aucun pouvoir nouveau : celui qui peut modifier ici est celui
// qui pouvait déjà révoquer et recréer.
func (server *Server) handleUpdateFederationToken(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	var body struct {
		// Label — son nom : celui du serveur qui a échangé le code d'appairage, ou celui tapé pour un QR code ou un jeton
		// (chantier 106) ; il se change ensuite.
		Label          *string   `json:"label"`
		Scopes         *[]string `json:"scopes"`
		RelayAllowed   *bool     `json:"relay_allowed"`
		RelayedServers *[]int64  `json:"relayed_servers"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	// LE RELAIS NE SE CHANGE PAS D'AILLEURS : une session qui nous administre à distance ne s'en donne pas plus, et n'en
	// ouvre pas à un autre.
	if (body.RelayAllowed != nil || body.RelayedServers != nil) && refuseFederated(w, principal) {
		return
	}
	answer := federationTokenResponse{}
	if body.Label != nil {
		label := trimmedTo(*body.Label, accountTokenLabelMax)
		if label == "" {
			respondErrorCode(w, http.StatusBadRequest, "bad_request", "A name is required.")
			return
		}
		if !server.updateFederationToken(w, r, `UPDATE federation_tokens SET label = ? WHERE id = ?`, label) {
			return
		}
		answer.Label = label
	}
	if body.Scopes != nil {
		scopes, err := parseScopes(*body.Scopes)
		if err != nil {
			respondValidationError(w, []map[string]any{{
				"loc": []string{"body", "scopes"}, "msg": err.Error(), "type": "value_error",
			}})
			return
		}
		if !server.updateFederationToken(w, r, `UPDATE federation_tokens SET scopes = ? WHERE id = ?`, scopes) {
			return
		}
		answer.Scopes = scopes
	}
	if body.RelayAllowed != nil {
		allowed := "0"
		if *body.RelayAllowed {
			allowed = "1"
		}
		if !server.updateFederationToken(w, r, `UPDATE federation_tokens SET relay_allowed = ? WHERE id = ?`, allowed) {
			return
		}
		answer.RelayAllowed = *body.RelayAllowed
		slog.Info("federation relay allowed", "username", principal.Username, "access", r.PathValue("id"), "allowed", *body.RelayAllowed)
	}
	if body.RelayedServers != nil {
		if !server.updateFederationToken(w, r, `UPDATE federation_tokens SET relayed_servers = ? WHERE id = ?`, joinRelayed(*body.RelayedServers)) {
			return
		}
		answer.RelayedServers = parseRelayed(joinRelayed(*body.RelayedServers))
		slog.Info("federation relayed servers", "username", principal.Username, "access", r.PathValue("id"), "servers", answer.RelayedServers)
	}

	respondItem(w, http.StatusOK, answer)
}

// updateFederationToken — une colonne d'un jeton ; false, la réponse d'erreur est partie.
func (server *Server) updateFederationToken(w http.ResponseWriter, r *http.Request, statement, value string) bool {
	result, err := server.db.Exec(statement, value, r.PathValue("id"))
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return false
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Token not found.")
		return false
	}

	return true
}

// handleRevokeFederationToken — DELETE /api/v1/catalog-tokens/{id} : l'accès d'un appareil. Celui d'un jumelage ne se
// révoque pas seul : retirer le jumelage retire ses deux moitiés (twins.go).
// La ligne part : un jeton révoqué n'a pas d'histoire à garder, et le
// garder en "revoked" laisserait croire qu'on peut le rallumer.
func (server *Server) handleRevokeFederationToken(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	result, err := server.db.Exec(`DELETE FROM federation_tokens WHERE id = ? AND server_id IS NULL`, r.PathValue("id"))
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Token not found.")
		return
	}
	// Le tunnel de l'appareil qui le tenait part avec lui (vpn.go suit la copie des comptes).
	server.accountsChanged()
	w.WriteHeader(http.StatusNoContent)
}

// internalCaller — la requête vient-elle du kernel ? Une route `/internal/…`
// ne sert que lui, avec le secret partagé (`X-Internal-Secret`) ; sinon elle
// répond elle-même le refus, et l'appelant s'arrête.
//
// UNE SEULE VÉRIFICATION, pour toutes ces routes (2026-10-21). Elle était
// recopiée dans chacune, et la troisième, `/internal/storage/mounts`, l'avait
// oubliée : elle rendait les mots de passe des partages distants à quiconque
// joignait le port publié du service (10203, 11203), sans rien demander.
//
// Un secret interne vide ne doit JAMAIS ouvrir la porte — sans ça, un
// déploiement qui oublie la variable transforme la vérification en tampon
// automatique.
func (server *Server) internalCaller(w http.ResponseWriter, r *http.Request) bool {
	if server.config.InternalSecret == "" {
		respondErrorCode(w, http.StatusServiceUnavailable, "server_failed", "Internal secret not configured.")

		return false
	}
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Internal-Secret")), []byte(server.config.InternalSecret)) != 1 {
		respondErrorCode(w, http.StatusUnauthorized, "server_failed", "Invalid internal secret.")

		return false
	}

	return true
}

// handleVerifyFederationToken — POST /internal/federation/verify {token}.
//
// Appelée par le kernel, jamais par un navigateur. Répond l'identité
// derrière le jeton, ou 401. C'est ici que last_used_at est touché : le
// kernel n'a pas à savoir qu'on tient ce compteur.
func (server *Server) handleVerifyFederationToken(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}

	var body struct {
		Token string `json:"token"`
	}
	if !decodeBody(w, r, &body) {
		return
	}

	item, err := server.federationAccess(body.Token)
	if errors.Is(err, ErrCatalogTokenRefused) {
		respondErrorCode(w, http.StatusUnauthorized, "auth_required", "Invalid token.")
		return
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}

	respondItem(w, http.StatusOK, item)
}

// ErrCatalogTokenRefused — ce jeton de catalogue n'existe pas, ou plus (révoqué).
var ErrCatalogTokenRefused = errors.New("catalog token refused")

// federationAccess — CE QU'UN JETON OUVRE ICI : un jumelage ou un accès délivré (verifyFederationToken), sinon la
// connexion à un compte d'ici (accountCatalogToken, chantier 107), ou ErrCatalogTokenRefused. UNE SEULE RÈGLE pour les
// deux hôtes : la route interne la sert au kernel du serveur, le téléphone l'appelle en process (VerifyFederationToken),
// lui qui n'a pas de secret interne.
func (server *Server) federationAccess(token string) (federationTokenResponse, error) {
	item, err := server.verifyFederationToken(token)
	if errors.Is(err, ErrCatalogTokenRefused) {
		item, err = server.accountCatalogToken(token)
	}

	return item, err
}

// verifyFederationToken — l'identité derrière un jeton de jumelage ou un accès délivré, ou ErrCatalogTokenRefused. Elle
// touche last_used_at : le kernel n'a pas à savoir qu'on tient ce compteur.
func (server *Server) verifyFederationToken(token string) (federationTokenResponse, error) {
	var item federationTokenResponse
	var createdAt, lastUsedAt sql.NullString
	var relayed string
	err := server.db.QueryRow(
		`SELECT id, label, scopes, prefix, created_at, last_used_at, relay_allowed, relayed_servers, kind FROM federation_tokens WHERE token_hash = ?`,
		hashToken(token),
	).Scan(&item.ID, &item.Label, &item.Scopes, &item.Prefix, &createdAt, &lastUsedAt, &item.RelayAllowed, &relayed, &item.Kind)
	if errors.Is(err, sql.ErrNoRows) || token == "" {
		return federationTokenResponse{}, ErrCatalogTokenRefused
	}
	if err != nil {
		return federationTokenResponse{}, err
	}

	// Best-effort : savoir qu'un jeton sert encore est utile, mais ça ne
	// vaut pas de refuser un téléchargement parce que l'écriture a échoué.
	server.db.Exec(`UPDATE federation_tokens SET last_used_at = ? WHERE id = ?`, now(), item.ID)

	item.CreatedAt = isoDatetime(createdAt)
	item.LastUsedAt = isoDatetime(lastUsedAt)
	item.RelayedServers = parseRelayed(relayed)

	return item, nil
}

// accountCatalogToken — LE JETON D'UNE CONNEXION À UN COMPTE LIT AUSSI LE CATALOGUE (chantier 107, FE) : le serveur
// où ce compte nous a ajoutés à sa liste lit avec lui ce que nous lui montrons — la portée du catalogue, sans rien
// d'EX (ni relais, ni fournisseurs ; le kernel ferme à ce jeton les routes de l'échange). Ni la dernière utilisation ni
// le compteur de la connexion ne bougent : seule une session compte « une connexion ».
func (server *Server) accountCatalogToken(token string) (federationTokenResponse, error) {
	account, err := server.AccountByToken(token)
	if errors.Is(err, ErrTokenRefused) || errors.Is(err, ErrAccountSuspended) || errors.Is(err, ErrAccountDeactivated) {
		return federationTokenResponse{}, ErrCatalogTokenRefused
	}
	if err != nil {
		return federationTokenResponse{}, err
	}

	return federationTokenResponse{ID: account.TokenID, Label: account.Username, Scopes: ScopeCatalog, Kind: accountKind,
		Account: account.Username, Consoles: account.Grants, RelayedServers: []int64{}}, nil
}

// accountKind — la sorte d'un jeton de connexion à un compte, dans la réponse de la vérification.
const accountKind = "account"

// VerifiedToken — ce qu'un jeton ouvre ici, pour un hôte qui embarque ce service : sous quel nom il est connu, ses
// portées (« catalog, metadata-providers »), le relais de la fédération par cet accès (chantier 83), et pour la
// connexion à un compte (chantier 107) le nom de ce compte et les consoles qu'il peut lancer.
type VerifiedToken struct {
	Label        string
	Scopes       string
	RelayAllowed bool
	Relayed      []int64
	Account      string
	Consoles     []string
}

// VerifyFederationToken — ce qu'ouvre un jeton (federationAccess), pour un hôte qui embarque ce service (le téléphone),
// ou ErrCatalogTokenRefused.
func (server *Server) VerifyFederationToken(token string) (VerifiedToken, error) {
	item, err := server.federationAccess(token)
	if err != nil {
		return VerifiedToken{}, err
	}

	return VerifiedToken{Label: item.Label, Scopes: item.Scopes, RelayAllowed: item.RelayAllowed,
		Relayed: item.RelayedServers, Account: item.Account, Consoles: item.Consoles}, nil
}

// DisabledConsoles — les consoles coupées pour tout le serveur (chantier 66), pour un hôte qui embarque ce service.
func (server *Server) DisabledConsoles() ([]string, error) {
	return server.disabledConsoles()
}

// ── L'autre sens : les serveurs auxquels NOUS avons accès ────────────────
//
// Un jeton reçu de quelqu'un d'autre, et l'adresse à laquelle le présenter.
//
// Ce service les GARDE ; c'est le kernel qui les VÉRIFIE (il possède le
// client fédéré, et le module partagé qui va avec). Un serveur n'entre ici que
// par un jumelage (twins.go), ou par la liste FE d'un compte
// (federated_accounts.go) : jamais par un jeton collé (chantier 107).

// FederationServer — une ligne du registre des serveurs : un jumelage, ou l'entrée d'un compte fédéré. Exportée pour le
// kernel du téléphone, qui la lit dans le même processus (embed.FederationServers) ; celui du serveur la lit par le
// plan interne.
type FederationServer struct {
	ID   int64  `json:"id"`
	Link string `json:"link"`
	// Account — le compte de là-bas que cette entrée fait jouer (le porteur, 2026-12-23 : une entrée par compte
	// fédéré) ; vide pour un jumelage.
	Account string `json:"account,omitempty"`
	// AccountName — le nom affiché de ce compte là-bas, que l'entrée montre (le porteur, 2026-12-23 : « c'est le display
	// name qu'il faut afficher, pas le username ») ; vide pour un jumelage, ou tant qu'il n'en a pas.
	AccountName string `json:"account_name,omitempty"`
	// Code — l'adresse de ses pages, `/<code>/…` (chantier 107, database.ServerCode, database.AccountCode).
	Code      string `json:"code"`
	Hostname  string `json:"hostname"`
	Identity  string `json:"identity"`
	CreatedAt any    `json:"created_at"`
	// Token ne sort JAMAIS vers un navigateur — seulement vers le kernel,
	// par le plan interne, qui en a besoin pour aller chercher le catalogue.
	// Vide : pas de jumelage, le serveur n'est là que par des listes FE.
	Token string `json:"token,omitempty"`
	// Accounts — sa place dans les listes FE (chantier 107) : les comptes d'ici qui l'ont ajouté, chacun avec son
	// accès. Sur le plan interne seulement, comme Token.
	Accounts []FederatedAccountEntry `json:"accounts,omitempty"`
	// Issued — la moitié du jumelage que NOUS lui délivrons (chantier 107, GameFlex EX) : ce que nous partageons avec
	// lui, le relais, sa dernière utilisation ; jamais le secret. Dans la liste de l'administrateur seulement.
	Issued *federationTokenResponse `json:"issued,omitempty"`
}

// FederatedAccountEntry — un compte d'ici qui a ce serveur dans sa liste FE, et son accès là-bas.
type FederatedAccountEntry struct {
	Username string `json:"username"`
	Account  string `json:"account"`
	Token    string `json:"token"`
}

func (server *Server) scanServers(rows *sql.Rows, withToken bool) ([]FederationServer, error) {
	defer rows.Close()

	items := []FederationServer{}
	for rows.Next() {
		var item FederationServer
		var identity, createdAt sql.NullString
		var token string
		if err := rows.Scan(&item.ID, &item.Link, &item.Account, &item.AccountName, &item.Code, &token, &item.Hostname, &identity, &createdAt); err != nil {
			return nil, err
		}
		item.Identity = identity.String
		item.CreatedAt = isoDatetime(createdAt)
		if withToken {
			item.Token = token
		}
		items = append(items, item)
	}

	return items, nil
}

// handleListFederationServers — GET /api/v1/server-registry : les serveurs jumelés (GameFlex EX), chacun avec la moitié
// du jumelage que nous lui délivrons (`issued` : ce que nous partageons, le relais). Ceux que seules des listes FE
// connaissent n'y sont pas : ce sont celles des comptes.
func (server *Server) handleListFederationServers(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	rows, err := server.db.Query(
		`SELECT id, link, account, account_name, code, token, hostname, identity, created_at FROM federation_servers WHERE token <> '' ORDER BY id`)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}

	items, err := server.scanServers(rows, false)
	if err == nil {
		err = server.withIssuedHalves(items)
	}
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItems(w, http.StatusOK, items, newPagination(len(items), 1, allItems))
}

// handleRenameFederationServer — PATCH /api/v1/server-registry/{id} {hostname} : le nom d'un serveur rejoint, dans notre
// liste. Il prend celui que l'autre se donne en le rejoignant (chantier 106 ; le porteur, 2026-12-10 : « On récupère le
// nom directement mais on garde toujours la possibilité de le changer si on veut ») ; vide, il reprend son adresse,
// comme à l'ajout.
func (server *Server) handleRenameFederationServer(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	var body struct {
		Hostname string `json:"hostname"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	result, err := server.db.Exec(`UPDATE federation_servers SET hostname = COALESCE(NULLIF(?, ''), link) WHERE id = ?`,
		trimmedTo(body.Hostname, accountTokenLabelMax), r.PathValue("id"))
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Server not found.")
		return
	}
	var item FederationServer
	var identity sql.NullString
	if err := server.db.QueryRow(`SELECT id, link, account, account_name, code, hostname, identity FROM federation_servers WHERE id = ?`, r.PathValue("id")).
		Scan(&item.ID, &item.Link, &item.Account, &item.AccountName, &item.Code, &item.Hostname, &identity); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	item.Identity = identity.String
	respondItem(w, http.StatusOK, item)
}

// handleInternalFederationServers — GET /internal/federation/servers.
//
// La seule réponse qui contient les jetons. Elle ne sort pas de la machine :
// c'est le kernel qui la lit, pour aller chercher les catalogues.
func (server *Server) handleInternalFederationServers(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}

	items, err := server.FederationRegistry()
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItems(w, http.StatusOK, items, newPagination(len(items), 1, allItems))
}

// FederationRegistry — TOUT LE REGISTRE, jetons compris (chantier 107) : chaque serveur, avec son jeton de jumelage
// (vide sans jumelage) et les comptes d'ici qui l'ont dans leur liste FE, chacun avec son accès. Le kernel du serveur
// le lit par le plan interne, celui du téléphone directement (embed.FederationServers).
func (server *Server) FederationRegistry() ([]FederationServer, error) {
	rows, err := server.db.Query(
		`SELECT id, link, account, account_name, code, token, hostname, identity, created_at FROM federation_servers ORDER BY id`)
	if err != nil {
		return nil, err
	}
	items, err := server.scanServers(rows, true)
	if err != nil {
		return nil, err
	}

	return items, server.withFederatedAccounts(items)
}

// withFederatedAccounts — chaque serveur avec les comptes d'ici qui l'ont dans leur liste FE (chantier 107).
func (server *Server) withFederatedAccounts(items []FederationServer) error {
	rows, err := server.db.Query(`SELECT a.server_id, u.username, a.account, a.token
		FROM federated_accounts a JOIN users u ON u.id = a.user_id ORDER BY a.server_id, u.username`)
	if err != nil {
		return err
	}
	defer rows.Close()
	byServer := map[int64][]FederatedAccountEntry{}
	for rows.Next() {
		var (
			serverID int64
			entry    FederatedAccountEntry
		)
		if err := rows.Scan(&serverID, &entry.Username, &entry.Account, &entry.Token); err != nil {
			return err
		}
		byServer[serverID] = append(byServer[serverID], entry)
	}
	for index := range items {
		items[index].Accounts = byServer[items[index].ID]
	}

	return rows.Err()
}

// parseRelayed — les serveurs relayés d'un accès, tels qu'ils sont rangés (« 3,7 ») ; jamais nul : une liste vide dit
// « aucun ».
func parseRelayed(stored string) []int64 {
	ids := []int64{}
	for _, part := range strings.Split(stored, ",") {
		if id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64); err == nil && id > 0 {
			ids = append(ids, id)
		}
	}

	return ids
}

// joinRelayed — la forme rangée d'une liste de serveurs relayés : les identifiants valides, sans doublon.
func joinRelayed(ids []int64) string {
	seen := map[int64]bool{}
	parts := []string{}
	for _, id := range ids {
		if id > 0 && !seen[id] {
			seen[id] = true
			parts = append(parts, strconv.FormatInt(id, 10))
		}
	}

	return strings.Join(parts, ",")
}
