package api

// LA LISTE FE D'UN COMPTE (chantiers 20 et 107) : le jeton qu'un membre d'ici a reçu d'un serveur ne se lit, ne
// s'écrit et ne s'oublie que par le plan interne — le kernel, avec le secret partagé. Il ouvre un compte chez
// quelqu'un d'autre : aucun navigateur ne doit pouvoir le relire.

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
)

func federatedCall(server *Server, handler http.HandlerFunc, method, query, body, secret string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, "/internal/federation/accounts"+query, strings.NewReader(body))
	if secret != "" {
		request.Header.Set("X-Internal-Secret", secret)
	}
	handler(recorder, request)

	return recorder
}

func TestAMembersTokenForAFriendStaysOnTheInternalPlane(t *testing.T) {
	server, db := tokenServer(t)
	if _, err := db.Exec(`INSERT INTO federation_servers (link, account, token, hostname) VALUES ('https://ami.example', 'marc-la-bas', '', 'Chez l''ami')`); err != nil {
		t.Fatal(err)
	}

	// Sans le secret, rien : ni lire, ni écrire.
	if answer := federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
		`{"username":"marc","server":1,"token":"jeton-de-marc","account":"marc-la-bas"}`, ""); answer.Code != http.StatusUnauthorized {
		t.Fatalf("écrire sans le secret : %d, attendu 401", answer.Code)
	}
	if answer := federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
		`{"username":"marc","server":1,"token":"jeton-de-marc","account":"marc-la-bas"}`, "un-autre-secret"); answer.Code != http.StatusUnauthorized {
		t.Fatalf("écrire avec un mauvais secret : %d, attendu 401", answer.Code)
	}

	if answer := federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
		`{"username":"marc","server":1,"token":"jeton-de-marc","account":"marc-la-bas"}`, testInternalSecret); answer.Code != http.StatusNoContent {
		t.Fatalf("écrire : %d %s", answer.Code, answer.Body.String())
	}
	if answer := federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
		`{"username":"marc","server":7,"token":"jeton-de-marc","account":"marc-la-bas"}`, testInternalSecret); answer.Code != http.StatusNotFound {
		t.Fatalf("un serveur inconnu : %d, attendu 404", answer.Code)
	}

	if answer := federatedCall(server, server.handleInternalFederatedAccount, http.MethodGet, "?username=marc&server=1", "", ""); answer.Code != http.StatusUnauthorized ||
		strings.Contains(answer.Body.String(), "jeton-de-marc") {
		t.Fatalf("lire sans le secret : %d %s", answer.Code, answer.Body.String())
	}
	if answer := federatedCall(server, server.handleInternalFederatedAccount, http.MethodGet, "?username=marc&server=1", "", testInternalSecret); answer.Code != http.StatusOK ||
		!strings.Contains(answer.Body.String(), `"token":"jeton-de-marc"`) {
		t.Fatalf("lire : %d %s", answer.Code, answer.Body.String())
	}
	// Celui de Marc n'est pas celui de l'administrateur.
	if answer := federatedCall(server, server.handleInternalFederatedAccount, http.MethodGet, "?username=admin&server=1", "", testInternalSecret); answer.Code != http.StatusNotFound {
		t.Fatalf("un autre membre : %d, attendu 404", answer.Code)
	}

	if answer := federatedCall(server, server.handleInternalForgetFederatedAccount, http.MethodDelete, "?username=marc&server=1", "", testInternalSecret); answer.Code != http.StatusNoContent {
		t.Fatalf("oublier : %d %s", answer.Code, answer.Body.String())
	}
	if answer := federatedCall(server, server.handleInternalFederatedAccount, http.MethodGet, "?username=marc&server=1", "", testInternalSecret); answer.Code != http.StatusNotFound {
		t.Fatalf("après l'oubli : %d, attendu 404", answer.Code)
	}
}

// CHAQUE COMPTE A SA LISTE FE, UNE ENTRÉE PAR COMPTE FÉDÉRÉ (chantier 107 ; le porteur, 2026-12-23 : « un seul serveur
// peut servir plusieurs comptes en FE ») : ajouter un compte fédéré le met au registre sans jumelage, sur sa ligne et avec
// son code, et à la liste de ce seul compte d'ici. Un autre compte du même serveur est une autre entrée, un autre code ;
// le même compte, ajouté par un autre membre, retrouve la même entrée. Le registre des administrateurs (GameFlex EX) n'en
// montre aucune. Se reconnecter avec un autre compte de là-bas est refusé : c'est « Rajouter un compte fédéré ». Le dernier
// membre qui retire une entrée l'emporte ; retirer un jumelage laisse les comptes FE du même serveur.
func TestEachAccountHasItsOwnFEList(t *testing.T) {
	server, db := tokenServer(t)
	add := func(username, account string) FederationServer {
		t.Helper()
		answer := federatedCall(server, server.handleInternalAddFederatedAccount, http.MethodPost, "",
			`{"username":"`+username+`","link":"https://ami.example/","hostname":"Chez l'ami","identity":"`+username+`",
			  "token":"jeton-de-`+username+`-pour-`+account+`","account":"`+account+`"}`, testInternalSecret)
		if answer.Code != http.StatusCreated {
			t.Fatalf("ajouter %s pour %s : %d %s", account, username, answer.Code, answer.Body.String())
		}
		var body struct {
			Item FederationServer `json:"item"`
		}
		if err := json.Unmarshal(answer.Body.Bytes(), &body); err != nil || body.Item.ID == 0 || body.Item.Code == "" {
			t.Fatalf("l'entrée ajoutée : %s (%v)", answer.Body.String(), err)
		}

		return body.Item
	}
	known := func() []FederationServer {
		t.Helper()
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/internal/federation/servers", nil)
		request.Header.Set("X-Internal-Secret", testInternalSecret)
		server.handleInternalFederationServers(recorder, request)
		var body struct {
			Items []FederationServer `json:"items"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}

		return body.Items
	}
	twins := func() string {
		recorder := httptest.NewRecorder()
		server.handleListFederationServers(recorder, httptest.NewRequest(http.MethodGet, "/", nil), auth.Principal{ID: 1, RoleLevel: auth.RoleAdmin})

		return recorder.Body.String()
	}
	forget := func(username string, id int64) int {
		return federatedCall(server, server.handleInternalForgetFederatedAccount, http.MethodDelete,
			"?username="+username+"&server="+strconv.FormatInt(id, 10), "", testInternalSecret).Code
	}

	if answer := federatedCall(server, server.handleInternalAddFederatedAccount, http.MethodPost, "",
		`{"username":"marc","link":"https://ami.example","token":"x","account":"gino"}`, ""); answer.Code != http.StatusUnauthorized {
		t.Fatalf("ajouter sans le secret : %d, attendu 401", answer.Code)
	}
	if answer := federatedCall(server, server.handleInternalAddFederatedAccount, http.MethodPost, "",
		`{"username":"marc","link":"https://ami.example","token":"x"}`, testInternalSecret); answer.Code == http.StatusCreated {
		t.Fatalf("ajouter sans le compte de là-bas : %d", answer.Code)
	}
	gino := add("marc", "gino")
	if gino.Account != "gino" || gino.Link != "https://ami.example" {
		t.Fatalf("l'entrée de gino : %+v", gino)
	}
	if items := known(); len(items) != 1 || items[0].Token != "" || items[0].Account != "gino" || len(items[0].Accounts) != 1 ||
		items[0].Accounts[0].Username != "marc" || items[0].Accounts[0].Account != "gino" || items[0].Accounts[0].Token != "jeton-de-marc-pour-gino" {
		t.Fatalf("le registre après l'ajout de gino : %+v", items)
	}
	if strings.Contains(twins(), "ami.example") {
		t.Fatalf("une entrée FE dans le registre EX : %s", twins())
	}
	lea := add("marc", "lea")
	if lea.ID == gino.ID || lea.Code == gino.Code {
		t.Fatalf("deux comptes du même serveur, une seule entrée : %+v puis %+v", gino, lea)
	}
	if shared := add("admin", "Gino"); shared.ID != gino.ID || shared.Code != gino.Code {
		t.Fatalf("le même compte, ajouté par un autre membre : %+v puis %+v", gino, shared)
	}
	if items := known(); len(items) != 2 {
		t.Fatalf("deux comptes fédérés, deux entrées : %+v", items)
	}

	// Se reconnecter : le même compte, oui ; un autre compte de là-bas, non (409) ; un jumelage n'est l'entrée d'aucun.
	reconnect := func(id int64, account string) int {
		return federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
			`{"username":"marc","server":`+strconv.FormatInt(id, 10)+`,"token":"nouveau-jeton","account":"`+account+`"}`, testInternalSecret).Code
	}
	if code := reconnect(gino.ID, "GINO"); code != http.StatusNoContent {
		t.Fatalf("se reconnecter au même compte : %d", code)
	}
	if code := reconnect(gino.ID, "lea"); code != http.StatusConflict {
		t.Fatalf("se reconnecter avec un autre compte : %d, attendu 409", code)
	}
	if token, err := server.FederatedAccountToken("marc", gino.ID); err != nil || token != "nouveau-jeton" {
		t.Fatalf("le jeton de gino après le refus : %q (%v)", token, err)
	}

	// Marc retire gino : l'administrateur l'a encore. L'administrateur le retire : l'entrée part, celle de léa reste.
	if code := forget("marc", gino.ID); code != http.StatusNoContent {
		t.Fatalf("Marc retire gino : %d", code)
	}
	if items := known(); len(items) != 2 {
		t.Fatalf("après le retrait de Marc : %+v", items)
	}
	if code := forget("admin", gino.ID); code != http.StatusNoContent {
		t.Fatalf("l'administrateur retire gino : %d", code)
	}
	if items := known(); len(items) != 1 || items[0].ID != lea.ID {
		t.Fatalf("une entrée sans liste ni jumelage reste : %+v", items)
	}

	// Jumelé, le même serveur garde ses comptes FE à part : retirer le jumelage laisse léa.
	if _, err := db.Exec(`INSERT INTO federation_servers (link, code, token, hostname) VALUES ('https://ami.example', 'jumeau', 'jeton-du-jumelage', 'Chez l''ami')`); err != nil {
		t.Fatal(err)
	}
	var twin int64
	if err := db.QueryRow(`SELECT id FROM federation_servers WHERE link = 'https://ami.example' AND account = ''`).Scan(&twin); err != nil {
		t.Fatal(err)
	}
	if code := reconnect(twin, "marc"); code != http.StatusNotFound {
		t.Fatalf("un compte FE rangé sur le jumelage : %d, attendu 404", code)
	}
	remove := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/", nil)
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	request.SetPathValue("id", strconv.FormatInt(twin, 10))
	server.handleRemoveTwin(remove, request)
	if remove.Code != http.StatusNoContent {
		t.Fatalf("retirer le jumelage : %d %s", remove.Code, remove.Body.String())
	}
	if items := known(); len(items) != 1 || items[0].ID != lea.ID || strings.Contains(twins(), "ami.example") {
		t.Fatalf("après le retrait du jumelage : %+v %s", items, twins())
	}
	if err := server.ForgetFederatedAccountToken("marc", lea.ID); err != nil {
		t.Fatal(err)
	}
	if items := known(); len(items) != 0 {
		t.Fatalf("après le retrait de léa : %+v", items)
	}
}

// LE JETON D'UNE CONNEXION À UN COMPTE LIT LE CATALOGUE (chantier 107, FE) : la vérification du kernel le reconnaît
// comme un compte — son nom, ses consoles, la seule portée du catalogue, rien du relais — tant que la connexion vaut et
// que le compte n'est pas suspendu. Un jeton inconnu reste refusé.
func TestAnAccountConnectionReadsTheCatalog(t *testing.T) {
	server, db := tokenServer(t)
	connection := newConnection(t, server, 2, "Mon autre serveur")
	recorder := internalCall(server, server.handleVerifyFederationToken, connection.Token)
	var body struct {
		Item federationTokenResponse `json:"item"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); recorder.Code != http.StatusOK || err != nil {
		t.Fatalf("vérifier la connexion : %d %s", recorder.Code, recorder.Body.String())
	}
	if body.Item.Kind != accountKind || body.Item.Account != "marc" || body.Item.Scopes != ScopeCatalog || body.Item.RelayAllowed {
		t.Fatalf("la connexion vérifiée : %+v", body.Item)
	}
	// Le téléphone (VerifyFederationToken, embarqué) le lit par la même règle.
	verified, err := server.VerifyFederationToken(connection.Token)
	if err != nil || verified.Account != "marc" || verified.Scopes != ScopeCatalog || verified.RelayAllowed ||
		!slices.Equal(verified.Consoles, body.Item.Consoles) {
		t.Fatalf("la connexion vérifiée au téléphone : %+v %v", verified, err)
	}
	if recorder := internalCall(server, server.handleVerifyFederationToken, "un-jeton-que-personne-n-a-0123456789"); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("un jeton inconnu : %d, attendu 401", recorder.Code)
	}
	if _, err := db.Exec(`UPDATE users SET suspended_at = '2026-12-16' WHERE username = 'marc'`); err != nil {
		t.Fatal(err)
	}
	if recorder := internalCall(server, server.handleVerifyFederationToken, connection.Token); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("un compte suspendu : %d, attendu 401", recorder.Code)
	}
	if _, err := server.VerifyFederationToken(connection.Token); !errors.Is(err, ErrCatalogTokenRefused) {
		t.Fatalf("un compte suspendu, au téléphone : %v", err)
	}
}

// L'ENTRÉE MONTRE LE NOM AFFICHÉ DE SON COMPTE (chantier 107 ; le porteur, 2026-12-23 : « c'est le display name qu'il faut
// afficher, pas le username ») : celui que la connexion a dit à l'ajout, repris à chaque reconnexion ; une reconnexion qui
// n'en dit pas garde le précédent.
func TestAnEntryShowsItsAccountsDisplayName(t *testing.T) {
	server, _ := tokenServer(t)
	nameOf := func() string {
		t.Helper()
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/internal/federation/servers", nil)
		request.Header.Set("X-Internal-Secret", testInternalSecret)
		server.handleInternalFederationServers(recorder, request)
		var body struct {
			Items []FederationServer `json:"items"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil || len(body.Items) != 1 {
			t.Fatalf("le registre : %s (%v)", recorder.Body.String(), err)
		}

		return body.Items[0].AccountName
	}

	added := federatedCall(server, server.handleInternalAddFederatedAccount, http.MethodPost, "",
		`{"username":"marc","link":"https://ami.example","hostname":"Chez l'ami","token":"jeton","account":"gino","account_name":"Gino"}`, testInternalSecret)
	if added.Code != http.StatusCreated || !strings.Contains(added.Body.String(), `"account_name":"Gino"`) {
		t.Fatalf("ajouter : %d %s", added.Code, added.Body.String())
	}
	if name := nameOf(); name != "Gino" {
		t.Fatalf("le nom à l'ajout : %q", name)
	}
	if answer := federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
		`{"username":"marc","server":1,"token":"jeton-2","account":"gino","account_name":"Gino D."}`, testInternalSecret); answer.Code != http.StatusNoContent {
		t.Fatalf("se reconnecter : %d %s", answer.Code, answer.Body.String())
	}
	if name := nameOf(); name != "Gino D." {
		t.Fatalf("le nom après la reconnexion : %q", name)
	}
	if answer := federatedCall(server, server.handleInternalSetFederatedAccount, http.MethodPut, "",
		`{"username":"marc","server":1,"token":"jeton-3","account":"gino"}`, testInternalSecret); answer.Code != http.StatusNoContent {
		t.Fatalf("se reconnecter sans nom : %d %s", answer.Code, answer.Body.String())
	}
	if name := nameOf(); name != "Gino D." {
		t.Fatalf("une reconnexion sans nom a changé le sien : %q", name)
	}
}
