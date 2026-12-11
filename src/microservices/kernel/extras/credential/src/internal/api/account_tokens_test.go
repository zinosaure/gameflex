package api

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/config"
	"gameflex/credential/internal/database"

	"github.com/gorilla/websocket"
)

const testInternalSecret = "le-secret-interne"

// tokenServer — un service sur une base neuve, avec un administrateur (id 1) et
// un joueur (id 2).
func tokenServer(t *testing.T) (*Server, *sql.DB) {
	t.Helper()
	config.DBPath = filepath.Join(t.TempDir(), "credential.db")
	db, err := database.Open()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, user := range []struct {
		name string
		role int
	}{{"admin", auth.RoleAdmin}, {"marc", auth.RoleUser}} {
		if _, err := db.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES (?, 'x', ?, ?)`,
			user.name, user.name, user.role); err != nil {
			t.Fatal(err)
		}
	}

	// L'ACCÈS DÉLIVRÉ du serveur qui ouvre les sessions de ces tests (chantier 66) : sans lui, pas de session.
	if _, err := db.Exec(`INSERT INTO federation_tokens (label, scopes, token_hash, prefix, created_at) VALUES ('Serveur d''essai', 'catalog', ?, 'acces-du', '2026-11-19')`,
		hashToken(testAccess)); err != nil {
		t.Fatal(err)
	}

	config.KeysDir = filepath.Join(t.TempDir(), "keys")

	return &Server{db: db, config: config.Config{InternalSecret: testInternalSecret, JWTSecret: "le-secret-des-jetons"},
		pairing: newPairing(systemClock{}), logins: newLoginLimiter(), mfa: newMfaChallenges()}, db
}

// testAccess — le jeton de catalogue que le serveur des tests présente en ouvrant une session.
const testAccess = "acces-du-serveur-d-essai-0123456789"

// newConnection — une connexion créée par son propriétaire `userID` (jeton classique), pour `duration`.
func newConnection(t *testing.T, server *Server, userID int64, label, duration string) accountTokenResponse {
	t.Helper()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"label":"`+label+`","duration":"`+duration+`"}`))
	server.handleCreateMyAccountToken(recorder, request, auth.Principal{ID: userID, Username: "member", RoleLevel: auth.RoleUser})
	if recorder.Code != http.StatusCreated {
		t.Fatalf("créer la connexion %q : %d %s", label, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Item accountTokenResponse `json:"item"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil || body.Item.Token == "" {
		t.Fatalf("connexion créée : %s (%v)", recorder.Body.String(), err)
	}

	return body.Item
}

// tokenByID — le jeton d'une connexion, lu dans la base.
func tokenByID(t *testing.T, db *sql.DB, id int64) string {
	t.Helper()
	var token string
	if err := db.QueryRow(`SELECT token FROM account_tokens WHERE id = ?`, id).Scan(&token); err != nil {
		t.Fatal(err)
	}

	return token
}

// connectionCall — un gestionnaire d'une connexion (`{id}`), au nom du membre `userID`.
func connectionCall(server *Server, handler func(http.ResponseWriter, *http.Request, auth.Principal), userID, id int64, body string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	request.SetPathValue("id", strconv.FormatInt(id, 10))
	handler(recorder, request, auth.Principal{ID: userID, Username: "member", RoleLevel: auth.RoleUser})

	return recorder
}

// sessionOf — le jeton de session qu'une connexion ouvre ; vide si refusée.
func sessionOf(t *testing.T, server *Server, token string) string {
	t.Helper()
	var body struct {
		Item struct {
			AccessToken string `json:"access_token"`
		} `json:"item"`
	}
	_ = json.Unmarshal(sessionCall(server, token).Body.Bytes(), &body)

	return body.Item.AccessToken
}

func adminCall(server *Server, handler func(http.ResponseWriter, *http.Request, auth.Principal), method, id, body string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, "/", strings.NewReader(body))
	request.SetPathValue("id", id)
	handler(recorder, request, auth.Principal{ID: 1, Username: "admin", RoleLevel: auth.RoleAdmin})

	return recorder
}

// sessionCall — une session ouverte par le serveur des tests, avec son accès délivré (chantier 66).
func sessionCall(server *Server, token string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"token":"`+token+`","access":"`+testAccess+`"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	server.handleFederationSession(recorder, request)

	return recorder
}

func internalCall(server *Server, handler http.HandlerFunc, token string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"token":"`+token+`"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	handler(recorder, request)

	return recorder
}

// UN COMPTE N'A AUCUNE CONNEXION TANT QUE SON PROPRIÉTAIRE N'EN CRÉE PAS (chantier 90) : plus de jeton né avec le compte.
// Une connexion demande un nom et une durée ; elle ouvre alors une session à son compte, et rend ses consoles — jamais
// sans l'accès délivré du serveur qui la présente (chantier 66).
func TestAnAccountHasNoConnectionUntilItsOwnerCreatesOne(t *testing.T) {
	server, db := tokenServer(t)
	var count int
	if err := db.QueryRow(`SELECT count(*) FROM account_tokens`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("connexions à la création des comptes : %d (%v), attendu aucune", count, err)
	}
	for _, body := range []string{`{"duration":"1m"}`, `{"label":"Gamebox"}`, `{"label":"Gamebox","duration":"5y"}`} {
		recorder := httptest.NewRecorder()
		server.handleCreateMyAccountToken(recorder, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body)), auth.Principal{ID: 2, Username: "marc"})
		if recorder.Code == http.StatusCreated {
			t.Fatalf("%s : acceptée, attendu un refus", body)
		}
	}
	created := newConnection(t, server, 2, "Gamebox", "1m")
	if created.Label != "Gamebox" || created.ExpiresAt == nil {
		t.Fatalf("connexion créée : %+v", created)
	}
	answer := sessionCall(server, created.Token)
	if answer.Code != http.StatusOK || !strings.Contains(answer.Body.String(), `"username":"marc"`) || !strings.Contains(answer.Body.String(), `"consoles":["*"]`) {
		t.Fatalf("session : %d %s", answer.Code, answer.Body.String())
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"token":"`+created.Token+`","access":"inconnu"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	server.handleFederationSession(recorder, request)
	if recorder.Code != http.StatusForbidden || !strings.Contains(recorder.Body.String(), "access_refused") {
		t.Fatalf("un accès inconnu : %d %s, attendu 403 access_refused", recorder.Code, recorder.Body.String())
	}
}

// UNE CONNEXION ÉCHUE NE VAUT PLUS ; la prolonger la rallume.
func TestAnExpiredConnectionIsRefusedUntilExtended(t *testing.T) {
	server, db := tokenServer(t)
	created := newConnection(t, server, 2, "Gamebox", "24h")
	past := time.Now().Add(-time.Minute).UTC().Format(time.RFC3339)
	if _, err := db.Exec(`UPDATE account_tokens SET expires_at = ? WHERE id = ?`, past, created.ID); err != nil {
		t.Fatal(err)
	}
	if answer := sessionCall(server, created.Token); answer.Code != http.StatusUnauthorized {
		t.Fatalf("échue : %d, attendu 401", answer.Code)
	}
	if answer := connectionCall(server, server.handleExtendMyAccountToken, 2, created.ID, `{"duration":"9d"}`); answer.Code != http.StatusBadRequest {
		t.Fatalf("une durée inconnue : %d, attendu 400", answer.Code)
	}
	if answer := connectionCall(server, server.handleExtendMyAccountToken, 2, created.ID, `{"duration":"1w"}`); answer.Code != http.StatusOK {
		t.Fatalf("prolonger : %d %s", answer.Code, answer.Body.String())
	}
	if answer := sessionCall(server, created.Token); answer.Code != http.StatusOK {
		t.Fatalf("prolongée : %d, attendu 200", answer.Code)
	}
}

// RÉGÉNÉRER UNE CONNEXION NE RETIRE QUE SON JETON : l'ancien ne vaut plus, le nouveau vaut, ses compteurs repartent —
// et l'autre connexion du compte n'en sait rien.
func TestRegeneratingAConnectionRetiresOnlyItsToken(t *testing.T) {
	server, db := tokenServer(t)
	gamebox := newConnection(t, server, 2, "Gamebox", "1w")
	phone := newConnection(t, server, 2, "Téléphone", "1w")
	sessionCall(server, gamebox.Token)

	if answer := connectionCall(server, server.handleRegenerateMyAccountToken, 2, gamebox.ID, ""); answer.Code != http.StatusOK {
		t.Fatalf("régénérer : %d %s", answer.Code, answer.Body.String())
	}
	fresh := tokenByID(t, db, gamebox.ID)
	if fresh == gamebox.Token {
		t.Fatal("le jeton n'a pas changé")
	}
	var uses int
	if err := db.QueryRow(`SELECT use_count FROM account_tokens WHERE id = ?`, gamebox.ID).Scan(&uses); err != nil || uses != 0 {
		t.Fatalf("compteur après régénération : %d / %v, attendu 0", uses, err)
	}
	if answer := sessionCall(server, gamebox.Token); answer.Code != http.StatusUnauthorized {
		t.Fatalf("l'ancien : %d, attendu 401", answer.Code)
	}
	for name, token := range map[string]string{"le nouveau": fresh, "l'autre connexion": phone.Token} {
		if answer := sessionCall(server, token); answer.Code != http.StatusOK {
			t.Fatalf("%s : %d, attendu 200", name, answer.Code)
		}
	}
}

// RÉVOQUER UNE CONNEXION COUPE SES SESSIONS, ET SEULEMENT LES SIENNES (chantier 90) : /auth/me refuse la session de la
// connexion révoquée, garde celle de l'autre.
func TestRevokingAConnectionCutsOnlyItsSessions(t *testing.T) {
	server, db := tokenServer(t)
	gamebox := newConnection(t, server, 2, "Gamebox", "1w")
	phone := newConnection(t, server, 2, "Téléphone", "1w")
	sessions := map[string]string{"Gamebox": sessionOf(t, server, gamebox.Token), "Téléphone": sessionOf(t, server, phone.Token)}
	me := func(session string) error {
		request := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
		request.Header.Set("Authorization", "Bearer "+session)
		_, err := auth.LoadUser(db, server.config.JWTSecret, request)

		return err
	}
	for name, session := range sessions {
		if err := me(session); err != nil {
			t.Fatalf("session neuve de %s : %v", name, err)
		}
	}
	if answer := connectionCall(server, server.handleRevokeMyAccountToken, 1, gamebox.ID, ""); answer.Code != http.StatusNotFound {
		t.Fatalf("la connexion d'un autre : %d, attendu 404", answer.Code)
	}
	if answer := connectionCall(server, server.handleRevokeMyAccountToken, 2, gamebox.ID, ""); answer.Code != http.StatusNoContent {
		t.Fatalf("révoquer : %d %s", answer.Code, answer.Body.String())
	}
	if err := me(sessions["Gamebox"]); err != auth.ErrInvalidToken {
		t.Fatalf("la session de la connexion révoquée : %v, attendu ErrInvalidToken", err)
	}
	if err := me(sessions["Téléphone"]); err != nil {
		t.Fatalf("la session de l'autre connexion : %v, attendu valable", err)
	}
	if answer := sessionCall(server, gamebox.Token); answer.Code != http.StatusUnauthorized {
		t.Fatalf("le jeton révoqué : %d, attendu 401", answer.Code)
	}
}

// LA SESSION D'UNE CONNEXION N'EST JAMAIS ADMINISTRATEUR, porte la génération de son jeton, ne dure pas plus qu'elle, et
// compte une connexion.
func TestATokenSessionIsNeverAdminAndCountsAConnection(t *testing.T) {
	server, db := tokenServer(t)
	created := newConnection(t, server, 1, "Gamebox", "24h")

	answer := sessionCall(server, created.Token)
	if answer.Code != http.StatusOK {
		t.Fatalf("session : %d %s", answer.Code, answer.Body.String())
	}
	var body struct {
		Item struct {
			AccessToken string `json:"access_token"`
			User        struct {
				Consoles []string `json:"consoles"`
			} `json:"user"`
		} `json:"item"`
	}
	if err := json.Unmarshal(answer.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	claims, err := auth.ParseToken(server.config.JWTSecret, body.Item.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	if claims.RoleLevel != auth.RoleUser || claims.Username != "admin" || claims.Fed != created.Token[:8] {
		t.Fatalf("session : rang %d, nom %q, génération %q", claims.RoleLevel, claims.Username, claims.Fed)
	}
	if time.Until(claims.ExpiresAt.Time) > 25*time.Hour {
		t.Fatalf("la session dure plus que la connexion (un jour) : %v", time.Until(claims.ExpiresAt.Time))
	}
	if len(body.Item.User.Consoles) != 1 || body.Item.User.Consoles[0] != "*" {
		t.Fatalf("consoles d'un administrateur : %v, attendu [*]", body.Item.User.Consoles)
	}
	var uses int
	if err := db.QueryRow(`SELECT use_count FROM account_tokens WHERE id = ?`, created.ID).Scan(&uses); err != nil || uses != 1 {
		t.Fatalf("connexions : %d / %v, attendu 1", uses, err)
	}
}

// LES CONSOLES D'UN COMPTE se règlent, une console inconnue est refusée, un
// rang inventé aussi ; un administrateur a tout, quoi que dise sa ligne.
func TestConsolesAndRolesAreBounded(t *testing.T) {
	server, db := tokenServer(t)
	created := newConnection(t, server, 2, "Gamebox", "1m")
	// La réponse remplace la ligne du membre sur place : le nombre de ses connexions y est, JAMAIS leurs jetons
	// (2026-11-20 : le jeton est à son propriétaire seul).
	if answer := adminCall(server, server.handleUpdateUser, http.MethodPatch, "2", `{"consoles":["switch","retro"]}`); answer.Code != http.StatusOK ||
		!strings.Contains(answer.Body.String(), `"consoles":["retro","switch"]`) || !strings.Contains(answer.Body.String(), `"connections":1`) ||
		strings.Contains(answer.Body.String(), created.Token) {
		t.Fatalf("consoles : %d %s", answer.Code, answer.Body.String())
	}
	if answer := adminCall(server, server.handleUpdateUser, http.MethodPatch, "2", `{"consoles":["ps33"]}`); answer.Code != http.StatusBadRequest {
		t.Fatalf("console inconnue : %d, attendu 400", answer.Code)
	}
	if answer := adminCall(server, server.handleUpdateUser, http.MethodPatch, "2", `{"consoles":[]}`); answer.Code != http.StatusOK ||
		!strings.Contains(answer.Body.String(), `"consoles":[]`) {
		t.Fatalf("aucune console : %d %s", answer.Code, answer.Body.String())
	}
	for _, role := range []string{"-1", "3"} {
		if answer := adminCall(server, server.handleUpdateUser, http.MethodPatch, "2", `{"role_level":`+role+`}`); answer.Code != http.StatusBadRequest {
			t.Fatalf("rang %s : %d, attendu 400", role, answer.Code)
		}
	}
	if _, err := db.Exec(`UPDATE users SET consoles = '' WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	if answer := adminCall(server, server.handleFetchUser, http.MethodGet, "1", ""); !strings.Contains(answer.Body.String(), `"consoles":["*"]`) {
		t.Fatalf("un administrateur a tout : %s", answer.Body.String())
	}
}

// MES CONNEXIONS : la liste sans leurs jetons, la plus récemment utilisée d'abord ; la page d'une connexion avec son
// jeton ; celle d'un autre compte, introuvable.
func TestMyConnectionsListWithoutTheirTokens(t *testing.T) {
	server, _ := tokenServer(t)
	gamebox := newConnection(t, server, 2, "Gamebox", "1m")
	phone := newConnection(t, server, 2, "Téléphone", "1m")
	newConnection(t, server, 1, "Celle de l'administrateur", "1m")
	sessionCall(server, gamebox.Token)

	recorder := httptest.NewRecorder()
	server.handleListMyAccountTokens(recorder, httptest.NewRequest(http.MethodGet, "/", nil), auth.Principal{ID: 2, Username: "marc"})
	var list struct {
		Items []accountTokenResponse `json:"items"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &list); err != nil || len(list.Items) != 2 {
		t.Fatalf("liste : %s (%v), attendu 2 connexions", recorder.Body.String(), err)
	}
	if list.Items[0].Label != "Gamebox" || list.Items[1].Label != "Téléphone" || strings.Contains(recorder.Body.String(), gamebox.Token) {
		t.Fatalf("liste : %s", recorder.Body.String())
	}
	if answer := connectionCall(server, server.handleMyAccountToken, 2, phone.ID, ""); answer.Code != http.StatusOK || !strings.Contains(answer.Body.String(), phone.Token) {
		t.Fatalf("la page d'une connexion : %d %s", answer.Code, answer.Body.String())
	}
	if answer := connectionCall(server, server.handleMyAccountToken, 1, phone.ID, ""); answer.Code != http.StatusNotFound {
		t.Fatalf("la connexion d'un autre : %d, attendu 404", answer.Code)
	}
}

// LES CONNEXIONS PARTENT AVEC LE COMPTE.
func TestDeletingAnAccountDeletesItsConnections(t *testing.T) {
	server, db := tokenServer(t)
	newConnection(t, server, 2, "Gamebox", "1m")
	if answer := adminCall(server, server.handleDeleteUser, http.MethodDelete, "2", ""); answer.Code != http.StatusNoContent {
		t.Fatalf("supprimer : %d %s", answer.Code, answer.Body.String())
	}
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM account_tokens WHERE user_id = 2`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("connexions restantes : %d / %v", count, err)
	}
}

// L'ANCIEN JETON UNIQUE PART AU DÉMARRAGE (chantier 90) : sa table, ses connexions et son déclencheur — la nouvelle
// table les remplace, et un compte créé ensuite n'a toujours aucune connexion.
func TestTheSingleAccountTokenIsDroppedAtStartup(t *testing.T) {
	config.DBPath = filepath.Join(t.TempDir(), "ancienne.db")
	old, err := sql.Open("sqlite", config.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username VARCHAR(50) UNIQUE, hashed_password VARCHAR(255), display_name VARCHAR(100), role_level INTEGER DEFAULT 2, created_at DATETIME)`,
		`CREATE TABLE account_tokens (user_id INTEGER PRIMARY KEY, token VARCHAR(64) NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 0, expires_at DATETIME, created_at DATETIME, use_count INTEGER NOT NULL DEFAULT 0, last_used_at DATETIME)`,
		`CREATE TABLE account_token_connections (user_id INTEGER NOT NULL, name TEXT NOT NULL, address TEXT NOT NULL, first_used_at DATETIME NOT NULL, last_used_at DATETIME NOT NULL, use_count INTEGER NOT NULL DEFAULT 1, member TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, name, address))`,
		`CREATE TRIGGER users_account_token AFTER INSERT ON users BEGIN INSERT OR IGNORE INTO account_tokens (user_id, token, created_at) VALUES (NEW.id, lower(hex(randomblob(32))), 'maintenant'); END`,
		`INSERT INTO users (username, hashed_password, display_name) VALUES ('marc', 'x', 'marc')`,
	} {
		if _, err := old.Exec(statement); err != nil {
			t.Fatalf("%s : %v", statement, err)
		}
	}
	old.Close()

	db, err := database.Open()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var labelled, triggers, rows int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('account_tokens') WHERE name = 'label'`).Scan(&labelled); err != nil || labelled != 1 {
		t.Fatalf("la nouvelle table : %d (%v)", labelled, err)
	}
	if _, err := db.Exec(`INSERT INTO users (username, hashed_password, display_name) VALUES ('alex', 'x', 'alex')`); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type = 'trigger' AND name = 'users_account_token'`).Scan(&triggers); err != nil || triggers != 0 {
		t.Fatalf("le déclencheur : %d (%v), attendu parti", triggers, err)
	}
	if err := db.QueryRow(`SELECT count(*) FROM account_tokens`).Scan(&rows); err != nil || rows != 0 {
		t.Fatalf("connexions : %d (%v), attendu aucune", rows, err)
	}
}

// LE KERNEL REÇOIT L'ÉTAT DES COMPTES : sans le secret interne, rien ; avec,
// la liste tout de suite, puis la liste à jour quand un compte change — ici,
// un compte supprimé qui disparaît de la liste.
func TestTheKernelReceivesTheAccounts(t *testing.T) {
	server, db := tokenServer(t)
	server.accounts = newAccountsHub()
	listener := httptest.NewServer(http.HandlerFunc(server.handleAccountsWS))
	defer listener.Close()
	address := "ws" + strings.TrimPrefix(listener.URL, "http")

	if _, response, err := websocket.DefaultDialer.Dial(address, nil); err == nil || response == nil || response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("sans secret : %v, attendu 401", err)
	}

	conn, _, err := websocket.DefaultDialer.Dial(address, http.Header{"X-Internal-Secret": {testInternalSecret}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	read := func() []accountEntry {
		t.Helper()
		// La trame `pairing` (chantier 60) passe sur le même canal : on la saute.
		for {
			conn.SetReadDeadline(time.Now().Add(5 * time.Second))
			var message struct {
				Type     string         `json:"type"`
				Accounts []accountEntry `json:"accounts"`
			}
			if err := conn.ReadJSON(&message); err != nil {
				t.Fatal(err)
			}
			if message.Type == "accounts" {
				return message.Accounts
			}
		}
	}
	if accounts := read(); len(accounts) != 2 || accounts[1].Username != "marc" || len(accounts[1].Tokens) != 0 {
		t.Fatalf("liste d'ouverture : %+v", accounts)
	}
	// Chaque connexion y passe, avec sa génération et son échéance (chantier 90).
	created := newConnection(t, server, 2, "Gamebox", "1w")
	if accounts := read(); len(accounts[1].Tokens) != 1 || accounts[1].Tokens[0].Generation != created.Token[:8] || accounts[1].Tokens[0].ExpiresAt == "" {
		t.Fatalf("après une connexion : %+v", accounts[1])
	}

	if _, err := db.Exec(`DELETE FROM users WHERE id = 2`); err != nil {
		t.Fatal(err)
	}
	server.accountsChanged()
	if accounts := read(); len(accounts) != 1 || accounts[0].Username != "admin" {
		t.Fatalf("après la suppression : %+v", accounts)
	}
}

// UNE SESSION OUVERTE PAR JETON JOUE, ELLE NE GÈRE PAS LE COMPTE : tous les
// membres du serveur qui l'a ouverte passent par elle — ils ne relisent pas le
// jeton, et ne changent pas le compte de celui qui le prête. Le compte, lui,
// connecté normalement, relit son jeton.
func TestATokenSessionCannotManageTheAccount(t *testing.T) {
	server, _ := tokenServer(t)
	created := newConnection(t, server, 2, "Gamebox", "1w")
	session := sessionOf(t, server, created.Token)
	call := func(handler http.HandlerFunc, method, path, payload, bearer string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, path, strings.NewReader(payload))
		request.Header.Set("Authorization", "Bearer "+bearer)
		recorder := httptest.NewRecorder()
		handler(recorder, request)

		return recorder
	}

	if got := call(server.withUser(server.handleListMyAccountTokens), http.MethodGet, "/api/v1/auth/me/tokens", "", session); got.Code != http.StatusForbidden {
		t.Fatalf("les connexions relues par une session de connexion : %d %s", got.Code, got.Body.String())
	}
	if got := call(server.withUser(server.handleCreateMyAccountToken), http.MethodPost, "/api/v1/auth/me/tokens", `{"label":"x","duration":"24h"}`, session); got.Code != http.StatusForbidden {
		t.Fatalf("une connexion créée par une session de connexion : %d %s", got.Code, got.Body.String())
	}
	if got := call(server.withUser(server.handleUpdateMe), http.MethodPatch, "/api/v1/auth/me", `{"display_name":"Pirate"}`, session); got.Code != http.StatusForbidden {
		t.Fatalf("le compte changé par une session de connexion : %d %s", got.Code, got.Body.String())
	}
	owner, err := auth.CreateToken(server.config.JWTSecret, 2, "marc", auth.RoleUser, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got := call(server.withUser(server.handleListMyAccountTokens), http.MethodGet, "/api/v1/auth/me/tokens", "", owner); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"label":"Gamebox"`) {
		t.Fatalf("le propriétaire ne relit pas ses connexions : %d %s", got.Code, got.Body.String())
	}
}

// SUPPRIMER UN ADMINISTRATEUR QUI A CONFIGURÉ UN FOURNISSEUR DE MÉTADONNÉES : le
// fournisseur perd son auteur (updated_by_id à NULL), jamais son réglage — la
// colonne manquait à la liste des auteurs, et la clé étrangère faisait échouer
// la suppression (un 500).
func TestDeletingAnAdminKeepsTheMetadataProviderItConfigured(t *testing.T) {
	server, db := tokenServer(t)
	if _, err := db.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('essai-admin', 'x', 'essai-admin', ?)`, auth.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO metadata_services (service, fields, updated_at, updated_by_id) VALUES ('igdb', '{"client_id":"scelle"}', CURRENT_TIMESTAMP, 3)`); err != nil {
		t.Fatal(err)
	}
	if answer := adminCall(server, server.handleDeleteUser, http.MethodDelete, "3", ""); answer.Code != http.StatusNoContent {
		t.Fatalf("supprimer l'administrateur : %d %s", answer.Code, answer.Body.String())
	}
	var fields string
	var author sql.NullInt64
	if err := db.QueryRow(`SELECT fields, updated_by_id FROM metadata_services WHERE service = 'igdb'`).Scan(&fields, &author); err != nil {
		t.Fatalf("le fournisseur a disparu avec le compte : %v", err)
	}
	if fields != `{"client_id":"scelle"}` || author.Valid {
		t.Fatalf("fournisseur après suppression : %q, auteur %v", fields, author)
	}
}

// QUI SE SERT DU JETON (#781) : une ligne par appelant — le nom qu'il se donne et l'adresse vue —, la première et la
// dernière fois, combien ; le plus récent d'abord dans le jeton que la page lit. Régénérer la vide.
func TestAConnectionListsWhoUsesIt(t *testing.T) {
	server, _ := tokenServer(t)
	created := newConnection(t, server, 2, "Gamebox", "1w")
	open := func(from, member, kind, address string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		// Le nom affiché de la personne (chantier 100, S5) : celui du membre, ou celui qu'on donne sur le client.
		name := map[string]string{"marc": "Marc D.", "": "Léa"}[member]
		request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(
			`{"token":"`+created.Token+`","from":"`+from+`","member":"`+member+`","member_name":"`+name+`","kind":"`+kind+`","address":"`+address+`","access":"`+testAccess+`"}`))
		request.Header.Set("X-Internal-Secret", testInternalSecret)
		server.handleFederationSession(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("session de %s : %d %s", from, recorder.Code, recorder.Body.String())
		}
	}
	open("Gamebox", "marc", "server", "192.168.1.20")
	open("Gamebox", "marc", "server", "192.168.1.20")
	time.Sleep(5 * time.Millisecond)
	open("  Téléphone de Marc  ", "marc", "inventé", "198.51.100.7")
	time.Sleep(5 * time.Millisecond)
	// Le client de la fédération (chantier 100) : une TV qui ne fait que rejoindre, sa sorte retenue.
	open("TV du salon", "", "client", "192.168.1.30")

	state, err := server.accountToken(2, created.ID, true)
	if err != nil {
		t.Fatal(err)
	}
	if len(state.Connections) != 3 {
		t.Fatalf("connexions : %+v, attendu 3 lignes", state.Connections)
	}
	tv, latest, gamebox := state.Connections[0], state.Connections[1], state.Connections[2]
	if tv.Name != "TV du salon" || tv.Kind != "client" || tv.Member != "" || tv.MemberName != "Léa" {
		t.Fatalf("la TV : %+v", tv)
	}
	if latest.Name != "Téléphone de Marc" || latest.Address != "198.51.100.7" || latest.UseCount != 1 || latest.Kind != "" {
		t.Fatalf("le téléphone, sorte inventée : %+v", latest)
	}
	if gamebox.Name != "Gamebox" || gamebox.Member != "marc" || gamebox.MemberName != "Marc D." || gamebox.Kind != "server" || gamebox.UseCount != 2 ||
		gamebox.FirstUsedAt == nil || gamebox.LastUsedAt == nil {
		t.Fatalf("Gamebox : %+v", gamebox)
	}

	// « Depuis votre réseau actuel » (#787) : la page lue depuis l'adresse d'une connexion la marque, et elle seule.
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/", nil)
	request.Header.Set("X-Forwarded-For", "192.168.1.20")
	request.SetPathValue("id", strconv.FormatInt(created.ID, 10))
	server.handleMyAccountToken(recorder, request, auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser})
	var mine struct {
		Item accountTokenResponse `json:"item"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &mine); err != nil || len(mine.Item.Connections) != 3 {
		t.Fatalf("ma connexion : %s (%v)", recorder.Body.String(), err)
	}
	for _, row := range mine.Item.Connections {
		if row.Here != (row.Address == "192.168.1.20") {
			t.Fatalf("« ici » mal posé : %+v", row)
		}
	}

	// QUI ET OÙ, DANS LA LISTE (chantier 100, S5) : la dernière ligne seule, sans le jeton ni les autres.
	listed, err := server.accountToken(2, created.ID, false)
	if err != nil || listed.Token != "" || listed.Connections != nil || listed.LastConnection == nil ||
		listed.LastConnection.Name != "TV du salon" || listed.LastConnection.MemberName != "Léa" {
		t.Fatalf("dans la liste : %+v (%v)", listed, err)
	}

	connectionCall(server, server.handleRegenerateMyAccountToken, 2, created.ID, "")
	if state, err := server.accountToken(2, created.ID, true); err != nil || len(state.Connections) != 0 {
		t.Fatalf("après régénération : %+v (%v), attendu aucune", state.Connections, err)
	}
}

// JUSQU'À DÉCONNEXION (chantier 100) : une connexion sans échéance. Elle ouvre des sessions, qui durent ce que dure une
// session et que la porte des comptes laisse passer ; elle compte parmi celles qui valent ; une connexion datée passe à
// « jusqu'à déconnexion » et revient.
func TestAConnectionUntilSignOutHasNoEnd(t *testing.T) {
	server, db := tokenServer(t)
	open := newConnection(t, server, 2, "TV du salon", untilSignOut)
	if open.ExpiresAt != nil {
		t.Fatalf("échéance : %v, attendu aucune", open.ExpiresAt)
	}
	session := sessionOf(t, server, open.Token)
	if session == "" {
		t.Fatal("aucune session pour une connexion sans échéance")
	}
	// LA PORTE LA LAISSE PASSER (/auth/me, et toute route derrière elle) : l'échéance vide de sa connexion n'est pas
	// une connexion échue — la session était refusée, et le client de la fédération redemandait sans fin.
	request := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	request.Header.Set("Authorization", "Bearer "+session)
	if _, err := auth.LoadUser(db, server.config.JWTSecret, request); err != nil {
		t.Fatalf("la session d'une connexion jusqu'à déconnexion : %v, attendu valable", err)
	}
	claims, err := auth.ParseToken("le-secret-des-jetons", session)
	if err != nil {
		t.Fatal(err)
	}
	if left := time.Until(claims.ExpiresAt.Time); left < auth.TokenLifetime-time.Minute || left > auth.TokenLifetime {
		t.Fatalf("la session dure %s, attendu %s", left, auth.TokenLifetime)
	}
	if live := server.liveAccountTokens(2); live != 1 {
		t.Fatalf("connexions qui valent : %d, attendu 1", live)
	}

	dated := newConnection(t, server, 2, "Gamebox", "2h")
	if dated.ExpiresAt == nil {
		t.Fatal("une connexion de 2 h sans échéance")
	}
	answer := connectionCall(server, server.handleExtendMyAccountToken, 2, dated.ID, `{"duration":"signout"}`)
	if answer.Code != http.StatusOK || !strings.Contains(answer.Body.String(), `"expires_at":null`) {
		t.Fatalf("passer à jusqu'à déconnexion : %d %s", answer.Code, answer.Body.String())
	}
	answer = connectionCall(server, server.handleExtendMyAccountToken, 2, dated.ID, `{"duration":"72h"}`)
	if answer.Code != http.StatusOK || strings.Contains(answer.Body.String(), `"expires_at":null`) {
		t.Fatalf("revenir à 72 h : %d %s", answer.Code, answer.Body.String())
	}
	for _, gone := range []string{"1d", "2y"} {
		if answer := connectionCall(server, server.handleExtendMyAccountToken, 2, dated.ID, `{"duration":"`+gone+`"}`); answer.Code != http.StatusBadRequest {
			t.Fatalf("la durée partie %q : %d, attendu 400", gone, answer.Code)
		}
	}
}

// L'APPAREIL QUI SE DÉCONNECTE RÉVOQUE SA CONNEXION avec le jeton même : elle ne vaut plus, l'autre connexion du compte
// vaut encore ; un jeton inconnu, ou un appel qui n'est pas du kernel, est refusé.
func TestADeviceRevokesItsOwnConnection(t *testing.T) {
	server, _ := tokenServer(t)
	tv := newConnection(t, server, 2, "TV du salon", untilSignOut)
	phone := newConnection(t, server, 2, "Téléphone", "1w")

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"token":"`+tv.Token+`"}`))
	server.handleRevokeFederationSession(recorder, request)
	if recorder.Code == http.StatusNoContent {
		t.Fatal("révoquée sans le secret interne")
	}
	if answer := internalCall(server, server.handleRevokeFederationSession, tv.Token); answer.Code != http.StatusNoContent {
		t.Fatalf("révoquer : %d %s", answer.Code, answer.Body.String())
	}
	if answer := sessionCall(server, tv.Token); answer.Code != http.StatusUnauthorized {
		t.Fatalf("après révocation : %d, attendu 401", answer.Code)
	}
	if answer := sessionCall(server, phone.Token); answer.Code != http.StatusOK {
		t.Fatalf("l'autre connexion : %d, attendu 200", answer.Code)
	}
	if answer := internalCall(server, server.handleRevokeFederationSession, tv.Token); answer.Code != http.StatusUnauthorized {
		t.Fatalf("révoquer deux fois : %d, attendu 401", answer.Code)
	}
}
