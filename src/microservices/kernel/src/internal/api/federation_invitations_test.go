package api

// LES ÉCHANGES DE CODES, des deux côtés : chez celui qui délivre, la route publique relaie l'échange au service
// d'identité ; chez celui qui tape, le code d'un compte devient son jeton. ET LE JUMELAGE (chantier 107) : le code tapé
// avec notre moitié, rangé des deux côtés ; retiré, des deux côtés.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/storage/remote"
)

// codeDAppairage — le code d'appairage, sans jumelage, que le serveur qui délivre connaît.
const codeDAppairage = "135246"

// codeDeJumelage — le code d'appairage que montre le serveur qui invite (chantier 107).
const codeDeJumelage = "482913"

// invitedTwin — ce que le service d'identité de celui qui invite a reçu : la moitié du jumelage apportée, notre nom, et
// les jetons qu'on lui a dit d'oublier.
type invitedTwin struct {
	Link, Token, Self string
	forgotten         []string
}

// invitingServer — le serveur qui invite : sa surface fédérée, et un service
// d'identité qui sert UNE fois son code d'appairage (portées catalogue et
// consoles), puis accepte le jeton né de l'échange.
func invitingServer(t *testing.T) (*httptest.Server, *[]string) {
	t.Helper()
	surface, addresses, _ := twinningServer(t)

	return surface, addresses
}

// twinningServer — invitingServer, qui sert aussi UNE fois son code de jumelage à un serveur apportant sa moitié
// (chantier 107), et oublie un jumelage présenté avec le jeton qu'il a délivré.
func twinningServer(t *testing.T) (*httptest.Server, *[]string, *invitedTwin) {
	t.Helper()
	var (
		mu        sync.Mutex
		served    bool
		paired    bool
		addresses []string
		twin      invitedTwin
	)
	identity := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Secret") != federationTestInternal {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		mu.Lock()
		defer mu.Unlock()
		var body struct{ Code, Kind, Address, Token, Link, Self, Username string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch r.URL.Path {
		case "/internal/federation/redeem":
			addresses = append(addresses, body.Address)
			switch {
			case body.Code == codeDeJumelage && body.Token == "":
				w.WriteHeader(http.StatusBadRequest)
			case body.Code == codeDeJumelage && paired:
				w.WriteHeader(http.StatusUnauthorized)
			case body.Code == codeDeJumelage:
				paired = true
				twin.Link, twin.Token, twin.Self = body.Link, body.Token, body.Self
				_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{
					"kind": "federation", "token": "jeton-ne-de-l-echange", "identity": "Gamebox", "scopes": "catalog",
				}})
			case body.Code == "trop-d-essais":
				w.Header().Set("Retry-After", "61")
				w.WriteHeader(http.StatusTooManyRequests)
			case body.Code != codeDAppairage || served:
				w.WriteHeader(http.StatusUnauthorized)
			case body.Kind != "federation":
				w.WriteHeader(http.StatusConflict)
			default:
				served = true
				_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{
					"kind": "federation", "token": "jeton-ne-de-l-echange", "identity": "Marc", "scopes": "catalog,devices",
				}})
			}
		case "/internal/federation/verify":
			if body.Token != "jeton-ne-de-l-echange" {
				w.WriteHeader(http.StatusUnauthorized)

				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"label": "Marc", "scopes": "catalog,devices"}})
		case "/internal/federation/twins/forget":
			twin.forgotten = append(twin.forgotten, body.Token)
			if body.Token != "jeton-ne-de-l-echange" {
				w.WriteHeader(http.StatusNotFound)

				return
			}
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(identity.Close)

	server := &Server{config: config.Config{CredentialURL: identity.URL, InternalSecret: federationTestInternal}}
	surface := httptest.NewServer(http.StripPrefix("/api/v1/federation", server.federationRouter()))
	t.Cleanup(surface.Close)

	return surface, &addresses, &twin
}

func redeemAt(t *testing.T, surface *httptest.Server, body, forwarded string) (*http.Response, map[string]any) {
	t.Helper()

	return postAt(t, surface, "/api/v1/federation/redeem", body, forwarded)
}

func postAt(t *testing.T, surface *httptest.Server, path, body, forwarded string) (*http.Response, map[string]any) {
	t.Helper()
	request, _ := http.NewRequest(http.MethodPost, surface.URL+path, bytes.NewReader([]byte(body)))
	// UN GAMEFLEX DE NOTRE VERSION (chantier 107) : sans elle, l'échange s'arrête à `protocolMismatch`.
	remote.Announce(request.Header)
	if forwarded != "" {
		request.Header.Set("X-Forwarded-For", forwarded)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var decoded map[string]any
	_ = json.NewDecoder(response.Body).Decode(&decoded)

	return response, decoded
}

// LA ROUTE PUBLIQUE RELAIE, SANS JETON : le code en tient lieu. Le jeton et
// ses portées reviennent avec notre nom ; l'adresse annoncée part au service
// d'identité (le frein, le journal) ; ses refus passent tels quels.
func TestLaRoutePubliqueRelaieLEchange(t *testing.T) {
	surface, addresses := invitingServer(t)

	response, body := redeemAt(t, surface, `{"code":"`+codeDAppairage+`","kind":"account"}`, "")
	if response.StatusCode != http.StatusConflict {
		t.Fatalf("l'autre sorte = %d %v, attendu 409", response.StatusCode, body)
	}
	response, body = redeemAt(t, surface, `{"code":"`+codeDAppairage+`","kind":"federation"}`, "203.0.113.7, 10.0.0.1")
	data, _ := body["data"].(map[string]any)
	if response.StatusCode != http.StatusOK || data["token"] != "jeton-ne-de-l-echange" || data["identity"] != "Marc" ||
		len(data["scopes"].([]any)) != 2 || data["hostname"] == "" {
		t.Fatalf("l'échange = %d %v", response.StatusCode, body)
	}
	if got := (*addresses)[1]; got != "203.0.113.7" {
		t.Fatalf("adresse relayée %q, attendu celle du proxy", got)
	}
	if response, _ := redeemAt(t, surface, `{"code":"`+codeDAppairage+`","kind":"federation"}`, ""); response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("le second échange = %d, attendu 401", response.StatusCode)
	}
	response, _ = redeemAt(t, surface, `{"code":"trop-d-essais","kind":"federation"}`, "")
	if response.StatusCode != http.StatusTooManyRequests || response.Header.Get("Retry-After") != "61" {
		t.Fatalf("freiné = %d, Retry-After %q", response.StatusCode, response.Header.Get("Retry-After"))
	}
	if response, _ := redeemAt(t, surface, `{}`, ""); response.StatusCode != http.StatusBadRequest {
		t.Fatalf("sans code = %d", response.StatusCode)
	}
}

// joiningIdentity — le service d'identité du serveur qui tape le code : ce qu'il a créé, rangé, retiré.
type joiningIdentity struct {
	mu                        sync.Mutex
	pending, dropped, removed []string
	completed                 map[string]any
}

// joiningServer — le serveur qui tape le code (chantier 107) : `registered` est sa liste ; son service d'identité crée
// la moitié en attente n°7, range le jumelage sous le n°4, retire. Rend ce serveur, l'appel d'une de ses routes
// d'administrateur, et ce que son service d'identité a vu.
func joiningServer(t *testing.T, registered []federation.Entry) (*Server, func(handler http.HandlerFunc, id, body string) (int, map[string]any), *joiningIdentity) {
	t.Helper()
	seen := &joiningIdentity{}
	identity := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Secret") != federationTestInternal {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		seen.mu.Lock()
		defer seen.mu.Unlock()
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/internal/federation/twins/pending":
			link, _ := body["link"].(string)
			seen.pending = append(seen.pending, link)
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"id": 7, "token": "notre-moitie-pour-lui"}})
		case r.Method == http.MethodPost && r.URL.Path == "/internal/federation/twins":
			seen.completed = body
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"item": map[string]any{"id": 4, "link": body["link"], "hostname": body["hostname"]}})
		case r.Method == http.MethodDelete && strings.HasPrefix(r.URL.Path, "/internal/federation/twins/pending/"):
			seen.dropped = append(seen.dropped, strings.TrimPrefix(r.URL.Path, "/internal/federation/twins/pending/"))
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodDelete && strings.HasPrefix(r.URL.Path, "/internal/federation/twins/"):
			seen.removed = append(seen.removed, strings.TrimPrefix(r.URL.Path, "/internal/federation/twins/"))
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(identity.Close)

	server := &Server{config: config.Config{JWTSecret: facadeTestSecret, CredentialURL: identity.URL, InternalSecret: federationTestInternal}}
	caller := facadeTestToken(t, "admin")

	return server, func(handler http.HandlerFunc, id, body string) (int, map[string]any) {
		t.Helper()
		// La liste du serveur, telle que le test la pose (relue après chaque jumelage fait ou retiré).
		server.serverRegistry.items = registered
		server.serverRegistry.fetchedAt = time.Now()
		request := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader([]byte(body)))
		request.Header.Set("Authorization", "Bearer "+caller)
		request.SetPathValue("id", id)
		recorder := httptest.NewRecorder()
		auth.Middleware(facadeTestSecret, handler)(recorder, request)
		var decoded map[string]any
		_ = json.Unmarshal(recorder.Body.Bytes(), &decoded)

		return recorder.Code, decoded
	}, seen
}

// LE CODE TAPÉ JUMELLE DANS LES DEUX SENS (chantier 107, GameFlex EX) : notre moitié en attente part avec le code et
// notre adresse ; l'autre la range et rend la sienne, que nous rangeons sous le nom que sa sonde donne. Un code mal
// formé, un serveur déjà jumelé sont refusés avant tout échange ; un code refusé là-bas retire notre moitié en attente.
func TestLeCodeTapeJumelleDansLesDeuxSens(t *testing.T) {
	surface, _, invited := twinningServer(t)
	twin := func(code string) string {
		return `{"link":"` + surface.URL + `/","code":"` + code + `","self":"https://gamebox.example/"}`
	}

	server, call, seen := joiningServer(t, []federation.Entry{{ID: 4, Link: surface.URL, Token: "jeton-ne-de-l-echange"}})
	if status, body := call(server.gestures().Twin, "", twin(codeDeJumelage)); status != http.StatusConflict ||
		body["errorCode"] != "alreadyRegistered" || len(seen.pending) != 0 {
		t.Fatalf("déjà jumelé = %d %v (en attente %v)", status, body, seen.pending)
	}

	server, call, seen = joiningServer(t, nil)
	if status, body := call(server.gestures().Twin, "", twin("12 34")); status != http.StatusBadRequest ||
		body["errorCode"] != "notPairingCode" || len(seen.pending) != 0 {
		t.Fatalf("code mal formé = %d %v (en attente %v)", status, body, seen.pending)
	}
	if status, body := call(server.gestures().Twin, "", twin("111 111")); status != http.StatusBadRequest ||
		body["errorCode"] != "invitationRefused" || len(seen.dropped) != 1 || seen.dropped[0] != "7" {
		t.Fatalf("code refusé là-bas = %d %v (retirées %v)", status, body, seen.dropped)
	}

	status, body := call(server.gestures().Twin, "", twin("482 913"))
	ranged, _ := body["data"].(map[string]any)
	if status != http.StatusCreated || ranged["id"] != float64(4) {
		t.Fatalf("le jumelage = %d %v", status, body)
	}
	if invited.Link != "https://gamebox.example" || invited.Token != "notre-moitie-pour-lui" || invited.Self == "" {
		t.Fatalf("l'autre a reçu %+v, attendu notre adresse et notre moitié", *invited)
	}
	if seen.completed["link"] != surface.URL || seen.completed["token"] != "jeton-ne-de-l-echange" ||
		seen.completed["pending"] != float64(7) || seen.completed["identity"] != "Marc" || seen.completed["hostname"] == "" {
		t.Fatalf("rangé %v, attendu sa moitié rattachée à la nôtre", seen.completed)
	}
	if len(seen.dropped) != 1 {
		t.Fatalf("une moitié retirée après un jumelage réussi : %v", seen.dropped)
	}
}

// LE JUMELAGE SE RETIRE DES DEUX CÔTÉS : l'autre oublie le jeton qu'il nous a délivré (et notre moitié avec), puis
// nous l'oublions. Un jumelage inconnu ici est 404 ; un jeton que l'autre ne connaît pas comme jumelage, 404 là-bas.
func TestLeJumelageSeRetireDesDeuxCotes(t *testing.T) {
	surface, _, invited := twinningServer(t)
	server, call, seen := joiningServer(t, []federation.Entry{
		{ID: 4, Link: surface.URL, Token: "jeton-ne-de-l-echange", Hostname: "Gamebox"},
		{ID: 9, Link: "https://relaye.example", Token: "jeton-relaye", RelayedBy: "Gamebox"},
	})

	if status, _ := call(server.gestures().Untwin, "9", ""); status != http.StatusNotFound || len(seen.removed) != 0 {
		t.Fatalf("un serveur relayé = %d (retirés %v), attendu 404", status, seen.removed)
	}
	if status, body := call(server.gestures().Untwin, "4", ""); status != http.StatusNoContent {
		t.Fatalf("le retrait = %d %v", status, body)
	}
	if len(invited.forgotten) != 1 || invited.forgotten[0] != "jeton-ne-de-l-echange" || len(seen.removed) != 1 || seen.removed[0] != "4" {
		t.Fatalf("oublié là-bas %v, retiré ici %v", invited.forgotten, seen.removed)
	}

	request, _ := http.NewRequest(http.MethodDelete, surface.URL+"/api/v1/federation/twin", nil)
	request.Header.Set("Authorization", "Bearer jeton-inconnu")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("un jeton qui n'est pas un jumelage = %d, attendu 404", response.StatusCode)
	}
}

// LE CODE D'APPAIRAGE D'UN COMPTE AJOUTE SON SERVEUR À LA LISTE FE, UNE FOIS (chantier 107) : six chiffres, l'adresse
// tapée avec ; une seconde fois, il est refusé. Le jeton, l'invitation en lien : plus rien de cela ne s'accepte (le
// porteur, 2026-12-17).
func TestLeCodeDUnCompteDevientSonJeton(t *testing.T) {
	lender := newFakeLender(t)
	identity, ask := borrowing(t, lender)
	marc := facadeTestToken(t, "marc")

	for body, code := range map[string]string{
		`{"username":"marc","code":"` + marcCode + `"}`:                               "bad_request",
		`{"link":"` + lender.URL + `","username":"marc","code":"12345"}`:              "notPairingCode",
		`{"link":"` + lender.URL + `","token":"` + friendsToken + `"}`:                "bad_request",
		`{"invitation":"` + lender.URL + `/invite/AbCdEfGhIjKlMnOpQrSt_-"}`:           "bad_request",
		`{"link":"` + lender.URL + `","invitation":"` + lender.URL + `/invite/AbCd"}`: "bad_request",
	} {
		if status, answer := ask(http.MethodPost, "/servers", marc, body); status != http.StatusBadRequest || answer["errorCode"] != code {
			t.Fatalf("%s = %d %v, attendu %s", body, status, answer, code)
		}
	}
	if identity.memberCount() != 0 || lender.count() != 0 {
		t.Fatalf("un refus a gardé %d accès, ouvert %d session(s)", identity.memberCount(), lender.count())
	}
	status, body := ask(http.MethodPost, "/servers", marc, `{"link":"`+lender.URL+`","username":"marc","code":"`+marcCode+`"}`)
	if added, _ := body["data"].(map[string]any); status != http.StatusCreated || added["account"] != "marc" ||
		identity.member("marc|3") != friendsToken || lender.count() != 1 {
		t.Fatalf("le code de son compte = %d %v (gardé %q)", status, body, identity.member("marc|3"))
	}
	if status, body := ask(http.MethodPost, "/servers", marc, `{"link":"`+lender.URL+`","username":"marc","code":"`+marcCode+`"}`); status != http.StatusBadRequest ||
		body["errorCode"] != "invitationRefused" {
		t.Fatalf("le même code, encore = %d %v", status, body)
	}
}

// LE QR DU LIEN D'UN COMPTE (chantier 55), ET LUI SEUL : un PNG ; le lien d'une ancienne invitation de serveur, ou
// autre chose, n'est pas dessiné (`notInvitation`). Le relire dans une image est parti avec les invitations.
func TestLeQRDuLienDUnCompteSeDessine(t *testing.T) {
	server := &Server{config: config.Config{JWTSecret: facadeTestSecret}}
	caller := facadeTestToken(t, "marc")
	call := func(body string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		request.Header.Set("Authorization", "Bearer "+caller)
		recorder := httptest.NewRecorder()
		auth.Middleware(facadeTestSecret, server.handleInvitationQR)(recorder, request)

		return recorder
	}

	drawn := call(`{"text":"https://gameflex.example.com/join/AbCdEfGhIjKlMnOpQrSt_-","size":300}`)
	if drawn.Code != http.StatusOK || drawn.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("dessin = %d %s", drawn.Code, drawn.Header().Get("Content-Type"))
	}
	for _, text := range []string{"https://gameflex.example.com/invite/AbCdEfGhIjKlMnOpQrSt_-", "https://example.com/autre-chose"} {
		if refused := call(`{"text":"` + text + `"}`); refused.Code != http.StatusBadRequest || !strings.Contains(refused.Body.String(), `"notInvitation"`) {
			t.Fatalf("%s = %d %s", text, refused.Code, refused.Body.String())
		}
	}
}
