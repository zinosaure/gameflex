package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/golang-jwt/jwt/v5"

	"gameflex/kernel/internal/accounts"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
)

// « MON CODE PIN DE FÉDÉRATION » À LA PORTE DES LANCEMENTS (chantier 107 ; le porteur, 2026-12-23 : « s'il est exigé,
// alors avant chaque lancement il faut le taper. Pas d'exception. »). Une session venue d'un kiosque par une connexion
// qui l'exige ne lance pas sans lui, ni avec un faux, et chaque lancement le fait juger — un bon code n'en dispense pas
// le suivant ; une connexion qui ne l'exige pas, ni une session d'ici, ne le demandent jamais. Le code ne passe pas la
// porte. (La plate-forme inconnue du corps montre seulement que le lancement a passé la porte.)
func TestEveryLaunchAsksForTheFederationPinWhenItsConnectionDoes(t *testing.T) {
	identity := newFakeIdentity(t, nil, nil)
	identity.pin = "4821"
	server := &Server{config: config.Config{JWTSecret: facadeTestSecret, CredentialURL: identity.URL, InternalSecret: federationTestInternal}}
	accountsTestStore(t, server, accounts.Account{ID: 2, Username: "marc", RoleLevel: accounts.RoleUser, Consoles: []string{"*"},
		Tokens: []accounts.TokenState{{Generation: "kiosque1", PinRequired: true}, {Generation: "salon002"}}})
	launch := auth.Middleware(facadeTestSecret, server.handleUnifiedLaunch)
	session := func(fed string) string {
		return testToken(t, auth.Claims{Username: "marc", RoleLevel: accounts.RoleUser, Fed: fed, RegisteredClaims: jwt.RegisteredClaims{Subject: "2"}})
	}
	try := func(token, pin string) (int, string) {
		t.Helper()
		body, _ := json.Marshal(map[string]string{"platform": "aucune", "pin": pin})
		request := httptest.NewRequest(http.MethodPost, "/api/v1/launch", bytes.NewReader(body))
		request.Header.Set("Authorization", "Bearer "+token)
		recorder := httptest.NewRecorder()
		launch(recorder, request)
		var answer struct {
			ErrorCode string `json:"errorCode"`
		}
		_ = json.Unmarshal(recorder.Body.Bytes(), &answer)

		return recorder.Code, answer.ErrorCode
	}
	checks := func() int {
		identity.mu.Lock()
		defer identity.mu.Unlock()

		return identity.pinChecks
	}

	kiosk := session("kiosque1")
	if status, code := try(kiosk, ""); status != http.StatusForbidden || code != "pinRequired" {
		t.Fatalf("sans le code = %d %s, attendu 403 pinRequired", status, code)
	}
	if status, code := try(kiosk, "0000"); status != http.StatusForbidden || code != "pinRefused" {
		t.Fatalf("un code faux = %d %s, attendu 403 pinRefused", status, code)
	}
	for round := range 2 {
		if status, code := try(kiosk, "4821"); status != http.StatusBadRequest || code != "bad_request" {
			t.Fatalf("le bon code (lancement %d) = %d %s, attendu la porte passée", round+1, status, code)
		}
	}
	if status, code := try(kiosk, ""); status != http.StatusForbidden || code != "pinRequired" {
		t.Fatalf("après un bon code, un lancement sans lui = %d %s, attendu 403 pinRequired", status, code)
	}
	if checks() != 5 {
		t.Fatalf("%d codes jugés, attendu un par lancement (5)", checks())
	}
	identity.mu.Lock()
	identity.pinBlocked = true
	identity.mu.Unlock()
	if status, code := try(kiosk, "4821"); status != http.StatusTooManyRequests || code != "pinBlocked" {
		t.Fatalf("pendant l'attente = %d %s, attendu 429 pinBlocked", status, code)
	}

	// Une connexion qui ne l'exige pas, et une session d'ici : jamais demandé, aucun appel.
	before := checks()
	if status, _ := try(session("salon002"), ""); status != http.StatusBadRequest {
		t.Fatalf("une connexion sans exigence = %d, attendu la porte passée", status)
	}
	if status, _ := try(testToken(t, auth.Claims{Username: "marc", RoleLevel: accounts.RoleUser, RegisteredClaims: jwt.RegisteredClaims{Subject: "2"}}), ""); status != http.StatusBadRequest {
		t.Fatalf("une session d'ici = %d, attendu la porte passée", status)
	}
	if checks() != before {
		t.Fatal("le code a été demandé à une connexion qui ne l'exige pas")
	}

	// Le service des comptes absent : une connexion qui l'exige ne lance pas.
	identity.Close()
	if status, code := try(kiosk, "4821"); status != http.StatusServiceUnavailable || code != "identity_unavailable" {
		t.Fatalf("sans service des comptes = %d %s, attendu 503", status, code)
	}
}

// LE CODE S'ARRÊTE À LA PORTE : le corps qui part au lancement ne le porte plus.
func TestThePinStopsAtTheDoor(t *testing.T) {
	stripped := withoutPin([]byte(`{"platform":"retrogaming","consoleId":"nes","pin":"4821"}`))
	var fields map[string]any
	if err := json.Unmarshal(stripped, &fields); err != nil || fields["pin"] != nil || fields["consoleId"] != "nes" || fields["platform"] != "retrogaming" {
		t.Fatalf("le corps après la porte : %s (%v)", stripped, err)
	}
	if kept := withoutPin([]byte(`{"platform":"retrogaming"}`)); string(kept) != `{"platform":"retrogaming"}` {
		t.Fatalf("un corps sans code a changé : %s", kept)
	}
}
