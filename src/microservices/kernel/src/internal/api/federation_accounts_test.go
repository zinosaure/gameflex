package api

// LA FÉDÉRATION DU CHANTIER 20, des deux côtés (le porteur, 2026-10-21 : « le
// lien entre 2 serveurs reste comme avant […] pour y jouer, au lieu d'avoir un
// formulaire de login, je passe mon token user ») :
//
//   - le LIEN est un jeton de catalogue : il fait lister et télécharger, selon
//     ses portées, et n'ouvre aucune session ;
//   - JOUER passe par le jeton d'un COMPTE de chez l'ami, qu'un membre d'ici
//     colle une fois : son serveur l'échange contre une session à son nom.
//
// Depuis le chantier 107, ce jeton met le serveur dans la LISTE FE du membre :
// il l'ajoute lui-même, et le lien des administrateurs est le jumelage (EX).

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"gameflex/federation"
	"gameflex/federation/conformance"
	"gameflex/kernel/internal/accounts"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

const federationTestInternal = "secret-interne"

// identityAccount — un compte de chez nous, tel que le service d'identité le
// rend avec la session qu'il ouvre.
type identityAccount struct {
	Username, DisplayName string
	Consoles              []string
	// PinRequired — la connexion exige « Mon code PIN de fédération » avant chaque lancement (chantier 107).
	PinRequired bool
}

// fakeIdentityService — le service d'identité, réduit à ce que le kernel lui
// demande : ce qu'ouvre un jeton de catalogue, une session pour le jeton d'un
// compte, et les jetons que nos membres ont collés pour leurs amis. `down` le
// fait répondre 500, comme en panne.
type fakeIdentityService struct {
	*httptest.Server

	mu       sync.Mutex
	catalog  map[string]string
	accounts map[string]identityAccount
	members  map[string]string
	// registered — le registre des serveurs (chantier 107) : servi avec les comptes de `members` qui les ont dans leur
	// liste FE ; un serveur ajouté par un membre y entre sans jumelage.
	registered []federation.Entry
	down       bool
	sessions   int
	// caller — qui la dernière session a présenté au service (#781) : le nom déclaré et l'adresse vue.
	caller [5]string
	// pin — « Mon code PIN de fédération » des comptes (chantier 107) ; pinBlocked : l'attente après cinq codes faux ;
	// pinChecks : les codes jugés.
	pin        string
	pinBlocked bool
	pinChecks  int
}

func newFakeIdentity(t *testing.T, catalog map[string]string, known map[string]identityAccount) *fakeIdentityService {
	t.Helper()
	identity := &fakeIdentityService{catalog: catalog, accounts: known, members: map[string]string{}}
	identity.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Secret") != federationTestInternal {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		identity.mu.Lock()
		defer identity.mu.Unlock()
		if identity.down {
			w.WriteHeader(http.StatusInternalServerError)

			return
		}
		if r.URL.Path == "/internal/federation/accounts" {
			identity.serveMembers(w, r)

			return
		}
		if r.URL.Path == "/internal/federation/servers" {
			identity.serveRegistry(w)

			return
		}
		if r.URL.Path == "/internal/federation/pin" {
			identity.servePin(w, r)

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
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch r.URL.Path {
		case "/internal/federation/verify":
			scopes, found := identity.catalog[body.Token]
			// LE JETON D'UNE CONNEXION À UN COMPTE (chantier 107, FE) : le catalogue de ce compte, comme le rend le
			// service des comptes.
			if account, isAccount := identity.accounts[body.Token]; !found && isAccount {
				_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"label": account.Username, "scopes": "catalog",
					"kind": "account", "account": account.Username, "consoles": account.Consoles}})

				return
			}
			if !found {
				w.WriteHeader(http.StatusUnauthorized)

				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"label": "Téléphone de Marc", "scopes": scopes}})
		case "/internal/federation/session":
			account, found := identity.accounts[body.Token]
			if !found {
				w.WriteHeader(http.StatusUnauthorized)

				return
			}
			identity.sessions++
			identity.caller = [5]string{body.From, body.Member, body.MemberName, body.Kind, body.Address}
			signed := testToken(t, auth.Claims{
				Username: account.Username, RoleLevel: accounts.RoleUser, Fed: body.Token[:8],
				RegisteredClaims: jwt.RegisteredClaims{ExpiresAt: jwt.NewNumericDate(time.Now().Add(7 * 24 * time.Hour))},
			})
			_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"access_token": signed, "pin_required": account.PinRequired, "user": map[string]any{
				"username": account.Username, "display_name": account.DisplayName, "consoles": account.Consoles,
			}}})
		case "/internal/federation/session/revoke":
			if _, found := identity.accounts[body.Token]; !found {
				w.WriteHeader(http.StatusUnauthorized)

				return
			}
			delete(identity.accounts, body.Token)
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(identity.Close)

	return identity
}

// serveRegistry — `/internal/federation/servers` : le registre, chaque serveur avec les membres qui l'ont dans leur
// liste FE (`members`, « membre|serveur »).
func (identity *fakeIdentityService) serveRegistry(w http.ResponseWriter) {
	items := []federation.Entry{}
	for _, entry := range identity.registered {
		entry.Accounts = nil
		for key, token := range identity.members {
			member, server, _ := strings.Cut(key, "|")
			if server == jsonNumber(entry.ID) {
				entry.Accounts = append(entry.Accounts, federation.EntryAccount{Username: member, Account: entry.Account, Token: token})
			}
		}
		items = append(items, entry)
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
}

// serveMembers — `/internal/federation/accounts` : les jetons de nos membres
// pour leurs amis, par « membre|serveur ».
func (identity *fakeIdentityService) serveMembers(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		// UNE ENTRÉE PAR COMPTE FÉDÉRÉ (chantier 107) : l'adresse ET le compte de là-bas.
		var body struct {
			Username, Link, Hostname, Token, Account string
			AccountName                              string `json:"account_name"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		var added *federation.Entry
		for index := range identity.registered {
			if entry := identity.registered[index]; entry.Link == body.Link && entry.Account != "" && strings.EqualFold(entry.Account, body.Account) {
				added = &identity.registered[index]
			}
		}
		if added == nil {
			identity.registered = append(identity.registered, federation.Entry{ID: int64(len(identity.registered) + 10), Link: body.Link,
				Account: body.Account, Code: "nouveau", Hostname: body.Hostname})
			added = &identity.registered[len(identity.registered)-1]
		}
		if body.AccountName != "" {
			added.AccountName = body.AccountName
		}
		identity.members[body.Username+"|"+jsonNumber(added.ID)] = body.Token
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"id": added.ID, "link": added.Link, "account": added.Account,
			"account_name": added.AccountName, "code": added.Code, "hostname": added.Hostname}})
	case http.MethodPut:
		var body struct {
			Username string `json:"username"`
			Server   int64  `json:"server"`
			Token    string `json:"token"`
			Account  string `json:"account"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		for _, entry := range identity.registered {
			if entry.ID == body.Server && (entry.Account == "" || !strings.EqualFold(entry.Account, body.Account)) {
				w.WriteHeader(map[bool]int{true: http.StatusNotFound, false: http.StatusConflict}[entry.Account == ""])

				return
			}
		}
		identity.members[body.Username+"|"+jsonNumber(body.Server)] = body.Token
		w.WriteHeader(http.StatusNoContent)
	case http.MethodGet, http.MethodDelete:
		key := r.URL.Query().Get("username") + "|" + r.URL.Query().Get("server")
		token, found := identity.members[key]
		if !found {
			w.WriteHeader(http.StatusNotFound)

			return
		}
		if r.Method == http.MethodDelete {
			delete(identity.members, key)
			w.WriteHeader(http.StatusNoContent)

			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"token": token}})
	}
}

// servePin — `/internal/federation/pin` : le verdict du service des comptes sur « Mon code PIN de fédération ».
func (identity *fakeIdentityService) servePin(w http.ResponseWriter, r *http.Request) {
	var body struct{ Username, Generation, Pin string }
	_ = json.NewDecoder(r.Body).Decode(&body)
	identity.pinChecks++
	refuse := func(status int, code string) {
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]any{"exception": map[string]string{"code": code}})
	}
	switch {
	case identity.pinBlocked:
		w.Header().Set("Retry-After", "900")
		refuse(http.StatusTooManyRequests, "pinBlocked")
	case body.Pin == "":
		refuse(http.StatusForbidden, "pinRequired")
	case body.Pin != identity.pin:
		refuse(http.StatusForbidden, "pinRefused")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func jsonNumber(value int64) string {
	encoded, _ := json.Marshal(value)

	return string(encoded)
}

func (identity *fakeIdentityService) sessionCount() int {
	identity.mu.Lock()
	defer identity.mu.Unlock()

	return identity.sessions
}

func (identity *fakeIdentityService) member(key string) string {
	identity.mu.Lock()
	defer identity.mu.Unlock()

	return identity.members[key]
}

func (identity *fakeIdentityService) memberCount() int {
	identity.mu.Lock()
	defer identity.mu.Unlock()

	return len(identity.members)
}

const (
	catalogOnly  = "catalogue-seul"
	catalogPlus  = "catalogue-et-consoles"
	marcAccount  = "marc0001-jeton-de-compte"
	leaAccount   = "lea00002-jeton-de-compte"
	ninaAccount  = "nina0003-jeton-de-compte"
	friendsToken = "jeton-de-marc-chez-l-ami"
	// marcCode — le code d'appairage du compte de Marc chez l'ami (chantier 60) : servi une fois.
	marcCode = "246810"
)

// federationSurface — CE serveur, vu d'un ami : sa surface fédérée, son service
// d'identité (deux jetons de catalogue ; Marc joue à la PS3, Léa n'a aucune
// console), et deux consoles à distance, une PS4 et une PS5.
func federationSurface(t *testing.T) (*httptest.Server, *fakeIdentityService) {
	t.Helper()
	server, identity := federationKernel(t)
	surface := httptest.NewServer(http.StripPrefix("/api/v1/federation", server.federationRouter()))
	t.Cleanup(surface.Close)

	return surface, identity
}

// federationKernel — le kernel de federationSurface, entier : pour l'éprouver par son routeur (Routes).
func federationKernel(t *testing.T) (*Server, *fakeIdentityService) {
	t.Helper()
	server, _ := listingServer(t, "roms/nes/Metroid.nes")
	identity := newFakeIdentity(t,
		map[string]string{catalogOnly: "catalog", catalogPlus: "catalog,devices"},
		map[string]identityAccount{
			marcAccount: {Username: "marc", DisplayName: "Marc", Consoles: []string{"ps3"}, PinRequired: true},
			leaAccount:  {Username: "lea", DisplayName: "Léa", Consoles: []string{}},
			ninaAccount: {Username: "nina", DisplayName: "Nina", Consoles: []string{"nes", "rp-ps5"}},
		})
	remoteplay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"data": []map[string]any{
			{"id": "1", "hostName": "PS4 du salon", "hostType": "PS4", "rp_key": "secret"},
			{"id": "2", "hostName": "PS5 du salon", "hostType": "PS5", "rp_key": "secret"},
		}})
	}))
	t.Cleanup(remoteplay.Close)
	server.config = config.Config{
		CredentialURL: identity.URL, InternalSecret: federationTestInternal, JWTSecret: facadeTestSecret,
		RemoteplayControlURL: remoteplay.URL,
	}

	return server, identity
}

// LA FÉDÉRATION DU SERVEUR EST CELLE DU TÉLÉPHONE (chantier 107) : la suite du module, contre ce kernel entier — son
// routeur, son CORS de tête, son service des comptes. Les gestes du serveur principal aussi : Léa, qui n'administre rien ;
// l'administrateur ; Léa encore, sous une session ouverte ici depuis un autre serveur.
func TestTheServerSpeaksTheSameFederationAsThePhone(t *testing.T) {
	server, _ := federationKernel(t)
	conformance.Run(t, conformance.Kernel{Handler: server.Routes(), Twin: catalogOnly, Account: leaAccount,
		Member:    testToken(t, auth.Claims{Username: "lea", RoleLevel: accounts.RoleUser}),
		Admin:     testToken(t, auth.Claims{Username: "gino"}),
		Federated: testToken(t, auth.Claims{Username: "lea", RoleLevel: accounts.RoleUser, Fed: leaAccount[:8]}),
	})
}

func federationCall(t *testing.T, surface *httptest.Server, method, path, token string) (int, map[string]any) {
	t.Helper()
	request, _ := http.NewRequest(method, surface.URL+"/api/v1/federation"+path, nil)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var decoded map[string]any
	_ = json.NewDecoder(response.Body).Decode(&decoded)

	return response.StatusCode, decoded
}

// LE LIEN FAIT LISTER, UN COMPTE FAIT JOUER : le jeton de catalogue ouvre le
// catalogue et, avec la portée « devices », la liste des consoles à distance
// (sans clé) ; il n'ouvre aucune session. Le jeton d'un compte ouvre une
// session à son nom — même sans console : la page dira qu'il n'y lance rien —
// et, depuis le chantier 107, ce que son compte voit du catalogue (la liste FE
// du serveur qui le présente). Un jeton inconnu, ou absent, n'ouvre rien.
func TestLeLienFaitListerEtUnCompteFaitJouer(t *testing.T) {
	surface, identity := federationSurface(t)

	status, body := federationCall(t, surface, http.MethodGet, "/identity", catalogOnly)
	data, _ := body["data"].(map[string]any)
	if status != http.StatusOK || data["identity"] != "Téléphone de Marc" || len(data["scopes"].([]any)) != 1 {
		t.Fatalf("identité du lien = %d %v", status, body)
	}
	if status, _ := federationCall(t, surface, http.MethodGet, "/listing/updated", catalogOnly); status != http.StatusOK {
		t.Fatalf("le catalogue, avec le jeton du lien = %d, attendu 200", status)
	}
	// LES CONSOLES À DISTANCE SE VOIENT AVEC LE CATALOGUE (chantier 66) : y jouer suit les consoles de l'accès.
	_, body = federationCall(t, surface, http.MethodGet, "/remoteplay/devices", catalogOnly)
	lent, _ := body["data"].([]any)
	if len(lent) != 2 || lent[0].(map[string]any)["rp_key"] != nil {
		t.Fatalf("les consoles à distance, avec la portée = %v, attendu les deux, sans clé", body)
	}
	if status, _ := federationCall(t, surface, http.MethodPost, "/session", catalogPlus); status != http.StatusUnauthorized || identity.sessionCount() != 0 {
		t.Fatalf("une session pour le jeton du lien = %d, attendu 401", status)
	}

	if status, _ := federationCall(t, surface, http.MethodGet, "/listing/updated", marcAccount); status != http.StatusOK {
		t.Fatalf("le catalogue, avec le jeton d'un compte = %d, attendu 200", status)
	}
	status, body = federationCall(t, surface, http.MethodPost, "/session", marcAccount)
	session, _ := body["data"].(map[string]any)
	if status != http.StatusOK || session["username"] != "marc" || identity.sessionCount() != 1 {
		t.Fatalf("la session de Marc = %d %v", status, body)
	}
	claims, err := auth.ParseToken(facadeTestSecret, session["token"].(string))
	if err != nil || claims.Fed != marcAccount[:8] || claims.RoleLevel != accounts.RoleUser {
		t.Fatalf("la session rendue = %+v (%v)", claims, err)
	}
	status, body = federationCall(t, surface, http.MethodPost, "/session", leaAccount)
	if session, _ := body["data"].(map[string]any); status != http.StatusOK || session["username"] != "lea" ||
		len(session["consoles"].([]any)) != 0 {
		t.Fatalf("la session de Léa, sans console = %d %v", status, body)
	}

	for _, token := range []string{"inconnu-de-ce-serveur", ""} {
		if status, _ := federationCall(t, surface, http.MethodGet, "/listing/updated", token); status != http.StatusUnauthorized {
			t.Errorf("jeton %q = %d, attendu 401", token, status)
		}
		if status, _ := federationCall(t, surface, http.MethodPost, "/session", token); status != http.StatusUnauthorized {
			t.Errorf("session pour %q = %d, attendu 401", token, status)
		}
	}
}

// UNE PANNE DU SERVICE D'IDENTITÉ N'EST PAS UN REFUS : 503, et pas 401 — l'ami
// lisait sinon un refus de son jeton, et effaçait sa copie de notre catalogue.
func TestUnePanneDuServiceDIdentiteNEstPasUnRefus(t *testing.T) {
	surface, identity := federationSurface(t)
	identity.mu.Lock()
	identity.down = true
	identity.mu.Unlock()

	if status, _ := federationCall(t, surface, http.MethodGet, "/listing/updated", catalogOnly); status != http.StatusServiceUnavailable {
		t.Fatalf("service d'identité en panne = %d, attendu 503", status)
	}
	if status, _ := federationCall(t, surface, http.MethodPost, "/session", marcAccount); status != http.StatusServiceUnavailable {
		t.Fatalf("une session, service d'identité en panne = %d, attendu 503", status)
	}
}

// fakeLender — l'ami chez qui on joue : il échange le jeton du compte de Marc
// chez lui contre une session, et juge ensuite les sessions qu'il a données
// (`/api/v1/auth/me`). Le jeton du lien, lui, n'en ouvre pas.
type fakeLender struct {
	*httptest.Server

	mu        sync.Mutex
	exchanges int
	alive     string
	refusing  bool
	// invited — le code d'appairage du compte de Marc, servi une fois.
	invited bool
	// consoles — ce que le compte de Marc lance chez lui, À L'INSTANT : ce que
	// `/api/v1/auth/me` en dit.
	consoles []string
	// revoked — les révocations reçues pour le jeton de Marc (chantier 100) : se déconnecter révoque chez lui.
	revoked int
}

func newFakeLender(t *testing.T) *fakeLender {
	t.Helper()
	lender := &fakeLender{consoles: []string{"ps3"}}
	mux := http.NewServeMux()
	redeemed := func(w http.ResponseWriter) {
		_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{
			"kind": "account", "token": friendsToken, "identity": "marc", "hostname": "ami",
		}})
	}
	// Sans jeton, son `/identity` refuse — et dit sa version, que l'on lit avant de lui confier un code.
	mux.HandleFunc("GET /api/v1/federation/identity", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	})
	mux.HandleFunc("POST /api/v1/federation/redeem", func(w http.ResponseWriter, r *http.Request) {
		lender.mu.Lock()
		defer lender.mu.Unlock()
		var body struct{ Code, Kind, Username string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.Username != "marc" || body.Code != marcCode || lender.invited {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		lender.invited = true
		if body.Kind != "account" {
			w.WriteHeader(http.StatusConflict)

			return
		}
		redeemed(w)
	})
	mux.HandleFunc("POST /api/v1/federation/session", func(w http.ResponseWriter, r *http.Request) {
		lender.mu.Lock()
		defer lender.mu.Unlock()
		if lender.refusing || r.Header.Get("Authorization") != "Bearer "+friendsToken {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		lender.exchanges++
		lender.alive = "session-" + strings.Repeat("x", lender.exchanges)
		_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{
			"token": lender.alive, "username": "marc", "displayName": "Marc", "consoles": []string{"ps3"},
			"expiresAt": time.Now().Add(7 * 24 * time.Hour),
		}})
	})
	mux.HandleFunc("POST /api/v1/federation/session/revoke", func(w http.ResponseWriter, r *http.Request) {
		lender.mu.Lock()
		defer lender.mu.Unlock()
		if lender.refusing || r.Header.Get("Authorization") != "Bearer "+friendsToken {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		lender.revoked++
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /api/v1/auth/me", func(w http.ResponseWriter, r *http.Request) {
		lender.mu.Lock()
		defer lender.mu.Unlock()
		if lender.alive == "" || r.Header.Get("Authorization") != "Bearer "+lender.alive {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"username": "marc", "consoles": lender.consoles}})
	})
	// UN PAIR DE NOTRE VERSION (chantier 107) : comme le module, il l'annonce sur chaque réponse ; sinon l'échange d'un
	// code s'arrête à `peerOutdated`.
	lender.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		remote.Announce(w.Header())
		mux.ServeHTTP(w, r)
	}))
	t.Cleanup(lender.Close)

	return lender
}

func (lender *fakeLender) count() int {
	lender.mu.Lock()
	defer lender.mu.Unlock()

	return lender.exchanges
}

// borrowing — NOTRE serveur, qui a l'ami au registre deux fois (chantier 107, une entrée par compte fédéré) : n° 2,
// jumelé ; n° 3, le compte « marc » de là-bas, que nos membres mettent dans leur liste FE ; et un service d'identité qui
// garde ces listes.
func borrowing(t *testing.T, lender *fakeLender) (*fakeIdentityService, func(method, path, caller, body string) (int, map[string]any)) {
	t.Helper()
	identity := newFakeIdentity(t, nil, nil)
	identity.registered = []federation.Entry{{ID: 2, Link: lender.URL, Token: "jeton-du-lien", Hostname: "ami"},
		{ID: 3, Link: lender.URL, Account: "marc", Code: "ami-marc", Hostname: "ami"}}
	server := &Server{config: config.Config{
		JWTSecret: facadeTestSecret, CredentialURL: identity.URL, InternalSecret: federationTestInternal,
	}}
	mux := http.NewServeMux()
	// Les mêmes gardes qu'api.go : localOnly ferme ces routes à une session
	// ouverte depuis un autre serveur.
	mux.HandleFunc("GET /servers", auth.Middleware(facadeTestSecret, localOnly(server.gestures().Servers)))
	mux.HandleFunc("POST /servers", auth.Middleware(facadeTestSecret, localOnly(server.gestures().AddAccount)))
	mux.HandleFunc("GET /servers/{id}/session", auth.Middleware(facadeTestSecret, localOnly(server.gestures().Session)))
	mux.HandleFunc("PUT /servers/{id}/account", auth.Middleware(facadeTestSecret, localOnly(server.gestures().SetAccount)))
	mux.HandleFunc("DELETE /servers/{id}/account", auth.Middleware(facadeTestSecret, localOnly(server.gestures().ForgetAccount)))
	mux.HandleFunc("GET /exchange/servers", auth.Middleware(facadeTestSecret, adminOnly(server.gestures().Twins)))

	return identity, func(method, path, caller, body string) (int, map[string]any) {
		t.Helper()
		request := httptest.NewRequest(method, path, bytes.NewReader([]byte(body)))
		request.Header.Set("Authorization", "Bearer "+caller)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		var decoded map[string]any
		_ = json.Unmarshal(response.Body.Bytes(), &decoded)

		return response.Code, decoded
	}
}

// UN MEMBRE AJOUTE UN SERVEUR À SA LISTE FE ET Y JOUE SOUS SON COMPTE (chantiers 20 et 107) : un serveur qui n'est
// pas dans sa liste n'existe pas pour lui, même jumelé ; un accès que l'ami refuse ne se garde pas ; son code d'appairage
// met son compte de là-bas dans sa liste — à lui seul, sur l'entrée de ce compte —, et sa première session sert sans
// nouvel échange ; il s'y reconnecte avec un nouveau code, jamais avec un autre compte de là-bas (une autre entrée) ;
// l'ami le désactive, la page le lit ; il le retire, l'entrée quitte sa liste. Une session ouverte par jeton, venue
// d'ailleurs, n'ajoute rien ici.
func TestUnMembreAjouteUnServeurASaListeEtYJoue(t *testing.T) {
	lender := newFakeLender(t)
	identity, ask := borrowing(t, lender)
	marc, lea := facadeTestToken(t, "marc"), facadeTestToken(t, "lea")
	listed := func(caller string) []any {
		t.Helper()
		_, body := ask(http.MethodGet, "/servers", caller, "")
		list, _ := body["data"].([]any)

		return list
	}

	if status, body := ask(http.MethodGet, "/servers/2/session", marc, ""); status != http.StatusNotFound || body["errorCode"] != "not_found" {
		t.Fatalf("un serveur jumelé, hors de sa liste = %d %v", status, body)
	}
	if list := listed(marc); len(list) != 0 {
		t.Fatalf("sa liste avant tout ajout = %v", list)
	}
	lender.mu.Lock()
	lender.refusing = true
	lender.mu.Unlock()
	if status, body := ask(http.MethodPost, "/servers", marc, `{"link":"`+lender.URL+`","username":"marc","code":"`+marcCode+`"}`); status != http.StatusForbidden ||
		body["errorCode"] != "accountRefused" || identity.memberCount() != 0 {
		t.Fatalf("un accès que l'ami refuse = %d %v (%d gardé)", status, body, identity.memberCount())
	}
	lender.mu.Lock()
	lender.refusing, lender.invited = false, false
	lender.mu.Unlock()

	status, body := ask(http.MethodPost, "/servers", marc, `{"link":"`+lender.URL+`","username":" marc ","code":"246 810"}`)
	// L'ENTRÉE SE MONTRE SOUS LE NOM AFFICHÉ DE SON COMPTE (le porteur, 2026-12-23) : celui que sa session a dit.
	if added, _ := body["data"].(map[string]any); status != http.StatusCreated || added["id"] != float64(3) || added["account"] != "marc" ||
		added["accountName"] != "Marc" || identity.member("marc|3") != friendsToken || lender.count() != 1 {
		t.Fatalf("son code d'appairage = %d %v (gardé %q, %d échange)", status, body, identity.member("marc|3"), lender.count())
	}
	if list := listed(marc); len(list) != 1 || list[0].(map[string]any)["account"] != "marc" || list[0].(map[string]any)["accountName"] != "Marc" {
		t.Fatalf("sa liste après l'ajout = %v", list)
	}
	// LES JUMELAGES SONT À PART (GameFlex EX) : à l'administrateur seul, sans les listes FE ni leurs comptes.
	if status, _ := ask(http.MethodGet, "/exchange/servers", testToken(t, auth.Claims{Username: "lea", RoleLevel: 2}), ""); status != http.StatusForbidden {
		t.Fatalf("les jumelages, pour un joueur = %d, attendu 403", status)
	}
	_, body = ask(http.MethodGet, "/exchange/servers", marc, "")
	if twins, _ := body["data"].([]any); len(twins) != 1 || twins[0].(map[string]any)["id"] != float64(2) || twins[0].(map[string]any)["account"] != nil {
		t.Fatalf("les jumelages, pour l'administrateur = %v", body)
	}
	status, body = ask(http.MethodGet, "/servers/3/session", marc, "")
	if session, _ := body["data"].(map[string]any); status != http.StatusOK || session["token"] != "session-x" || lender.count() != 1 {
		t.Fatalf("la première partie = %d %v (%d échange(s))", status, body, lender.count())
	}
	if status, body := ask(http.MethodGet, "/servers/3/session", lea, ""); status != http.StatusNotFound || body["errorCode"] != "not_found" {
		t.Fatalf("Léa, sans ce serveur dans sa liste = %d %v", status, body)
	}
	if list := listed(lea); len(list) != 0 {
		t.Fatalf("la liste de Léa = %v", list)
	}

	// SE RECONNECTER (PUT) : le même accès, à l'adresse de l'entrée — un nouveau code ; un autre compte de là-bas est une
	// autre entrée, refusée sans rien échanger.
	if status, body := ask(http.MethodPut, "/servers/3/account", marc, `{"username":"lea","code":"`+marcCode+`"}`); status != http.StatusConflict ||
		body["errorCode"] != "otherAccount" || lender.count() != 1 {
		t.Fatalf("se reconnecter avec un autre compte = %d %v (%d échange(s))", status, body, lender.count())
	}
	lender.mu.Lock()
	lender.invited = false
	lender.mu.Unlock()
	if status, body := ask(http.MethodPut, "/servers/3/account", marc, `{"username":"marc","code":"`+marcCode+`"}`); status != http.StatusOK || lender.count() != 2 {
		t.Fatalf("se reconnecter = %d %v (%d échange(s))", status, body, lender.count())
	}

	lender.mu.Lock()
	lender.alive, lender.refusing = "", true
	lender.mu.Unlock()
	if status, body := ask(http.MethodGet, "/servers/3/session", marc, ""); status != http.StatusForbidden || body["errorCode"] != "accountRefused" {
		t.Fatalf("son jeton désactivé chez l'ami = %d %v, attendu 403 accountRefused", status, body)
	}

	// Il ne connaît plus le jeton (désactivé) : la connexion ne vaut plus là-bas, c'est révoqué.
	if status, body := ask(http.MethodDelete, "/servers/3/account", marc, ""); status != http.StatusOK || body["data"].(map[string]any)["revoked"] != true {
		t.Fatalf("le retirer de sa liste = %d %v, attendu 200 révoqué", status, body)
	}
	if status, body := ask(http.MethodGet, "/servers/3/session", marc, ""); status != http.StatusNotFound || body["errorCode"] != "not_found" {
		t.Fatalf("après le retrait = %d %v", status, body)
	}

	visitor := testToken(t, auth.Claims{Username: "marc", Fed: "abcd1234"})
	lender.mu.Lock()
	lender.refusing = false
	lender.mu.Unlock()
	if status, _ := ask(http.MethodPost, "/servers", visitor, `{"link":"`+lender.URL+`","username":"marc","code":"`+marcCode+`"}`); status != http.StatusForbidden || identity.memberCount() != 0 {
		t.Fatalf("une session ouverte par jeton ajoute un serveur = %d (%d gardé)", status, identity.memberCount())
	}
	// Ni ne demande une session chez un troisième avec les jetons rangés ici
	// (revue de sécurité, 2026-10-28) : elle joue ici, et rien d'autre.
	if status, _ := ask(http.MethodGet, "/servers/3/session", visitor, ""); status != http.StatusForbidden {
		t.Fatalf("une session ouverte par jeton demande une session chez un tiers = %d, attendu 403", status)
	}
}

// UNE SESSION CHEZ UN AMI SE GARDE TANT QU'IL L'ACCEPTE : une seule ouverture
// pour deux demandes (chacune compte « une connexion » chez lui) ; une console
// qu'il retire au compte se voit à la demande suivante, sans nouvel échange ;
// il la refuse (secret changé, jeton désactivé puis réactivé), elle se
// ré-échange ; éteint, il ne répond pas.
func TestUneSessionChezUnAmiSeGardeTantQuIlLAccepte(t *testing.T) {
	lender := newFakeLender(t)
	identity, ask := borrowing(t, lender)
	identity.mu.Lock()
	identity.members["marc|3"] = friendsToken
	identity.mu.Unlock()
	marc := facadeTestToken(t, "marc")

	first, body := ask(http.MethodGet, "/servers/3/session", marc, "")
	again, _ := ask(http.MethodGet, "/servers/3/session", marc, "")
	if first != http.StatusOK || again != http.StatusOK || lender.count() != 1 ||
		body["data"].(map[string]any)["token"] != "session-x" {
		t.Fatalf("deux demandes = %d, %d, %d échange(s) : %v", first, again, lender.count(), body)
	}

	lender.mu.Lock()
	lender.consoles = []string{}
	lender.mu.Unlock()
	if status, body := ask(http.MethodGet, "/servers/3/session", marc, ""); status != http.StatusOK ||
		len(body["data"].(map[string]any)["consoles"].([]any)) != 0 || lender.count() != 1 {
		t.Fatalf("la PS3 retirée au compte chez lui : %d %v (%d échange(s))", status, body, lender.count())
	}

	lender.mu.Lock()
	lender.alive = ""
	lender.mu.Unlock()
	if status, body := ask(http.MethodGet, "/servers/3/session", marc, ""); status != http.StatusOK || body["data"].(map[string]any)["token"] != "session-xx" {
		t.Fatalf("une session refusée chez lui ne se ré-échange pas : %d %v", status, body)
	}

	lender.Close()
	if status, body := ask(http.MethodGet, "/servers/3/session", marc, ""); status != http.StatusBadGateway || body["errorCode"] != "serverUnreachable" {
		t.Fatalf("un ami éteint = %d %v, attendu 502 serverUnreachable", status, body)
	}
}

// QUI PRÉSENTE UN JETON DE COMPTE (#781) : le kernel passe au service d'identité le nom que l'appelant se donne
// (`X-GameFlex-From`) et l'adresse vue (celle du proxy, `X-Forwarded-For`) — la liste des connexions de ce jeton.
func TestUneSessionDitQuiLaDemande(t *testing.T) {
	surface, identity := federationSurface(t)
	request, _ := http.NewRequest(http.MethodPost, surface.URL+"/api/v1/federation/session", nil)
	request.Header.Set("Authorization", "Bearer "+marcAccount)
	request.Header.Set("X-GameFlex-From", "Gamebox")
	request.Header.Set("X-GameFlex-Member", "gino")
	// Son nom affiché (chantier 100, S5), encodé : un en-tête n'est pas toujours en ASCII.
	request.Header.Set("X-GameFlex-Member-Name", "Gino%20D%C3%A9")
	request.Header.Set("X-GameFlex-Kind", "server")
	request.Header.Set("X-Forwarded-For", "203.0.113.7, 10.0.0.1")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	identity.mu.Lock()
	caller := identity.caller
	identity.mu.Unlock()
	if response.StatusCode != http.StatusOK || caller != [5]string{"Gamebox", "gino", "Gino Dé", "server", "203.0.113.7"} {
		t.Fatalf("session = %d, appelant transmis %q, attendu gino sur Gamebox, un serveur, depuis 203.0.113.7", response.StatusCode, caller)
	}
}

// L'EXIGENCE DU CODE PIN DE LA CONNEXION, ET SA RÉVOCATION PAR LE JETON MÊME (chantiers 100 et 107) : la session dit si
// la connexion exige « Mon code PIN de fédération » ; l'appareil qui se déconnecte la révoque, et elle n'ouvre plus rien.
// Un jeton inconnu ou absent est refusé.
func TestUneConnexionDitSonCodePINEtSeRevoque(t *testing.T) {
	surface, _ := federationSurface(t)
	call := func(path, token string) (int, map[string]any) {
		request, _ := http.NewRequest(http.MethodPost, surface.URL+path, nil)
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		var body struct {
			Data map[string]any `json:"data"`
		}
		_ = json.NewDecoder(response.Body).Decode(&body)

		return response.StatusCode, body.Data
	}

	if status, body := call("/api/v1/federation/session", marcAccount); status != http.StatusOK || body["pinRequired"] != true || body["connectionExpiresAt"] != nil {
		t.Fatalf("la connexion de Marc = %d, code PIN %v, attendu exigé", status, body["pinRequired"])
	}
	if status, body := call("/api/v1/federation/session", leaAccount); status != http.StatusOK || body["pinRequired"] != false {
		t.Fatalf("la connexion de Léa = %d, code PIN %v, attendu libre", status, body["pinRequired"])
	}
	if status, _ := call("/api/v1/federation/session/revoke", ""); status != http.StatusUnauthorized {
		t.Fatalf("révoquer sans jeton = %d, attendu 401", status)
	}
	if status, _ := call("/api/v1/federation/session/revoke", marcAccount); status != http.StatusNoContent {
		t.Fatalf("révoquer = %d, attendu 204", status)
	}
	if status, _ := call("/api/v1/federation/session", marcAccount); status != http.StatusUnauthorized {
		t.Fatalf("après révocation = %d, attendu 401", status)
	}
	if status, _ := call("/api/v1/federation/session/revoke", marcAccount); status != http.StatusUnauthorized {
		t.Fatalf("révoquer deux fois = %d, attendu 401", status)
	}
}

// SE DÉCONNECTER RÉVOQUE LA CONNEXION CHEZ L'AMI (chantier 100 ; le porteur, 2026-12-07 : « Par sécurité je dirais que
// oui, c'est mieux de révoquer la connexion »), puis oublie le jeton ici. Éteint, l'ami ne révoque rien : on est
// déconnecté quand même, et la réponse le dit.
func TestSeDeconnecterRevoqueLaConnexionChezLAmi(t *testing.T) {
	lender := newFakeLender(t)
	identity, ask := borrowing(t, lender)
	marc := facadeTestToken(t, "marc")
	identity.mu.Lock()
	identity.members["marc|3"] = friendsToken
	identity.mu.Unlock()

	if status, body := ask(http.MethodDelete, "/servers/3/account", marc, ""); status != http.StatusOK || body["data"].(map[string]any)["revoked"] != true {
		t.Fatalf("se déconnecter = %d %v, attendu 200 révoqué", status, body)
	}
	lender.mu.Lock()
	revoked := lender.revoked
	lender.mu.Unlock()
	if revoked != 1 || identity.member("marc|3") != "" {
		t.Fatalf("%d révocation(s) chez l'ami, jeton gardé %q : attendu 1 et oublié", revoked, identity.member("marc|3"))
	}
	// Retiré, le serveur n'est plus dans sa liste : le registre se relit.
	if status, _ := ask(http.MethodDelete, "/servers/3/account", marc, ""); status != http.StatusNotFound {
		t.Fatalf("le retirer deux fois = %d, attendu 404", status)
	}

	identity.mu.Lock()
	identity.members["marc|3"] = friendsToken
	identity.mu.Unlock()
	lender.Close()
	if status, body := ask(http.MethodDelete, "/servers/3/account", marc, ""); status != http.StatusOK || body["data"].(map[string]any)["revoked"] != false {
		t.Fatalf("l'ami éteint = %d %v, attendu 200 non révoqué", status, body)
	}
	if identity.member("marc|3") != "" {
		t.Fatal("l'ami éteint : le jeton reste gardé ici")
	}
}

// LE JETON D'UN COMPTE LIT CE QUE SON COMPTE VOIT (chantier 107, FE) : le listing des seules consoles qu'il peut
// lancer, sans BIOS, émulateurs, correctifs ni paramètres ; ses consoles Remote Play suivent ses consoles ; les routes
// de l'échange (GameFlex EX) lui sont fermées. Le jeton du jumelage voit tout.
func TestLeJetonDUnCompteLitCeQueSonCompteVoit(t *testing.T) {
	surface, _ := federationSurface(t)
	read := func(token string) listing.Listing {
		t.Helper()
		request, _ := http.NewRequest(http.MethodGet, surface.URL+"/api/v1/federation/listing", nil)
		request.Header.Set("Authorization", "Bearer "+token)
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		var body struct {
			Data listing.Listing `json:"data"`
		}
		if err := json.NewDecoder(response.Body).Decode(&body); err != nil || response.StatusCode != http.StatusOK {
			t.Fatalf("le listing pour %s = %d (%v)", token[:4], response.StatusCode, err)
		}

		return body.Data
	}

	if twin := read(catalogOnly); len(twin.Roms["nes"]) != 1 {
		t.Fatalf("le jumelage ne voit pas tout : %+v", twin.Roms)
	}
	nina := read(ninaAccount)
	if len(nina.Roms["nes"]) != 1 || nina.Header.Sections[listing.Roms].Consoles["nes"] != 1 || len(nina.Bios) != 0 || len(nina.Cores) != 0 {
		t.Fatalf("Nina (nes) : jeux %+v, en-tête %+v, BIOS %d, émulateurs %d", nina.Roms, nina.Header.Sections[listing.Roms], len(nina.Bios), len(nina.Cores))
	}
	if marc := read(marcAccount); len(marc.Roms) != 0 || len(marc.Header.Sections[listing.Roms].Consoles) != 0 {
		t.Fatalf("Marc (ps3 seulement) voit : %+v %+v", marc.Roms, marc.Header.Sections[listing.Roms])
	}

	for _, path := range []string{"/roms/nes/Metroid", "/bios/ps1/scph5501.bin", "/cores/nes/x.so", "/bundles/ps5/x.zip", "/params/nes/x",
		"/patches/nes/x", "/metadata/nes/x/archive", "/metadata/nes/search?q=metroid", "/cheats/nes/x", "/relay/1/listing"} {
		if status, body := federationCall(t, surface, http.MethodGet, path, ninaAccount); status != http.StatusForbidden || body["errorCode"] != "exchange_only" {
			t.Errorf("%s avec le jeton d'un compte = %d %v, attendu 403 exchange_only", path, status, body)
		}
	}
	if status, _ := federationCall(t, surface, http.MethodGet, "/identity", ninaAccount); status != http.StatusOK {
		t.Fatalf("l'identité avec le jeton d'un compte = %d", status)
	}

	devices := func(token string) int {
		t.Helper()
		status, body := federationCall(t, surface, http.MethodGet, "/remoteplay/devices", token)
		list, _ := body["data"].([]any)
		if status != http.StatusOK {
			t.Fatalf("les consoles Remote Play = %d %v", status, body)
		}

		return len(list)
	}
	if twin, nina, marc := devices(catalogOnly), devices(ninaAccount), devices(marcAccount); twin != 2 || nina != 1 || marc != 0 {
		t.Fatalf("consoles Remote Play : jumelage %d, Nina (rp-ps5) %d, Marc %d ; attendu 2, 1, 0", twin, nina, marc)
	}
}
