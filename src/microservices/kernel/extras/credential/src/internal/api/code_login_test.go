package api

import (
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"gameflex/credential/internal/auth"
)

// LA CONNEXION PAR LE NOM ET LE CODE (`#914`, code_login.go), par sa route.

// codeLogin — POST /api/v1/auth/login/code, depuis `address` (une adresse par essai évite l'attente par adresse).
func codeLogin(t *testing.T, server *Server, username, code, address string) *httptest.ResponseRecorder {
	t.Helper()
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login/code",
		strings.NewReader(`{"username":"`+username+`","code":"`+code+`"}`))
	request.RemoteAddr = address
	server.handleLoginCode(response, request)

	return response
}

// wrongTotp — un code qui n'est juste ni maintenant ni au pas suivant.
func wrongTotp(t *testing.T, secret string) string {
	t.Helper()
	for _, candidate := range []string{"000000", "111111", "222222"} {
		if candidate != codeFor(t, secret, time.Now()) && candidate != codeFor(t, secret, time.Now().Add(30*time.Second)) &&
			candidate != codeFor(t, secret, time.Now().Add(-30*time.Second)) {
			return candidate
		}
	}
	t.Fatal("no wrong code")

	return ""
}

func codeOnlyFailures(t *testing.T, db *sql.DB, username string) int {
	t.Helper()
	var failures int
	if err := db.QueryRow(`SELECT code_only_failures FROM users WHERE username = ?`, username).Scan(&failures); err != nil {
		t.Fatal(err)
	}

	return failures
}

// LE CODE JUSTE OUVRE LA SESSION, UNE FOIS ; le même code ne sert pas deux fois, un code de secours ne vaut pas ici.
func TestTheNameAndTheCodeSignIn(t *testing.T) {
	server, db := mfaServer(t)
	marc := auth.Principal{ID: userIDOf(t, db, "marc"), Username: "marc", RoleLevel: auth.RoleUser}
	secret, recovery := enableFor(t, server, marc)

	// Le pas de l'activation est pris : le code suivant.
	next := codeFor(t, secret, time.Now().Add(30*time.Second))
	granted := codeLogin(t, server, "marc", next, "203.0.113.7:51000")
	if granted.Code != http.StatusOK || mfaAnswer(t, granted)["access_token"] == nil {
		t.Fatalf("the right code: %d %s", granted.Code, granted.Body.String())
	}
	if again := codeLogin(t, server, "marc", next, "203.0.113.7:51000"); again.Code != http.StatusUnauthorized {
		t.Fatalf("a code used twice: %d", again.Code)
	}
	if viaRecovery := codeLogin(t, server, "marc", recovery[0], "203.0.113.7:51000"); viaRecovery.Code != http.StatusUnauthorized {
		t.Fatalf("a recovery code without the password: %d", viaRecovery.Code)
	}
}

// LE MÊME REFUS POUR TOUT : un nom inconnu, un compte sans double authentification, un code faux. Rien ne dit quels
// comptes existent ni lesquels ont un code. Seul le code faux d'un compte qui en a un compte pour le blocage.
func TestEveryRefusalLooksTheSame(t *testing.T) {
	server, db := mfaServer(t)
	marc := auth.Principal{ID: userIDOf(t, db, "marc"), Username: "marc", RoleLevel: auth.RoleUser}
	secret, _ := enableFor(t, server, marc)
	wrong := wrongTotp(t, secret)

	unknown := codeLogin(t, server, "personne", wrong, "203.0.113.1:51000")
	withoutIt := codeLogin(t, server, "admin", wrong, "203.0.113.2:51000")
	wrongOne := codeLogin(t, server, "marc", wrong, "203.0.113.3:51000")
	for name, response := range map[string]*httptest.ResponseRecorder{"unknown": unknown, "without it": withoutIt, "wrong code": wrongOne} {
		if response.Code != http.StatusUnauthorized || response.Body.String() != unknown.Body.String() {
			t.Fatalf("%s: %d %s (unknown: %s)", name, response.Code, response.Body.String(), unknown.Body.String())
		}
	}
	if failures := codeOnlyFailures(t, db, "marc"); failures != 1 {
		t.Fatalf("marc: %d code-only failures, want 1", failures)
	}
	if failures := codeOnlyFailures(t, db, "admin"); failures != 0 {
		t.Fatalf("admin, without it: %d code-only failures, want 0", failures)
	}
}

// LES ÉCHECS COMPTENT DANS LA LIMITE D'AUJOURD'HUI : 5 depuis une adresse, puis une attente.
func TestCodeFailuresCountInTheLimit(t *testing.T) {
	server, db := mfaServer(t)
	marc := auth.Principal{ID: userIDOf(t, db, "marc"), Username: "marc", RoleLevel: auth.RoleUser}
	secret, _ := enableFor(t, server, marc)
	wrong := wrongTotp(t, secret)
	for i := 0; i < loginFreeTries; i++ {
		codeLogin(t, server, "marc", wrong, "203.0.113.7:51000")
	}
	if waiting := codeLogin(t, server, "marc", codeFor(t, secret, time.Now().Add(30*time.Second)), "203.0.113.7:51000"); waiting.Code != http.StatusTooManyRequests {
		t.Fatalf("after five wrong codes from one address: %d", waiting.Code)
	}
}

// VINGT CODES FAUX FERMENT LE CODE SEUL ; le mot de passe, puis le code, le rouvrent et remettent le compteur à zéro. Une
// connexion par code seul réussie ne le remet pas à zéro. Le compteur est en base : un redémarrage (un nouveau limiteur)
// ne l'efface pas.
func TestTwentyWrongCodesCloseItUntilThePassword(t *testing.T) {
	server, db := mfaServer(t)
	marc := auth.Principal{ID: userIDOf(t, db, "marc"), Username: "marc", RoleLevel: auth.RoleUser}
	secret, _ := enableFor(t, server, marc)
	wrong := wrongTotp(t, secret)
	// fresh — un code juste et pas encore employé : chaque code ne sert qu'une fois, et la fenêtre n'en tient que trois.
	fresh := func() string {
		if _, err := db.Exec(`UPDATE user_mfa SET last_step = 0`); err != nil {
			t.Fatal(err)
		}

		return codeFor(t, secret, time.Now())
	}

	// Trois codes faux, puis le bon : la session, et le compteur reste à trois.
	for i := 0; i < 3; i++ {
		codeLogin(t, server, "marc", wrong, fmt.Sprintf("198.51.100.%d:51000", i))
	}
	if granted := codeLogin(t, server, "marc", fresh(), "198.51.100.200:51000"); granted.Code != http.StatusOK {
		t.Fatalf("the right code after three wrong ones: %d %s", granted.Code, granted.Body.String())
	}
	if failures := codeOnlyFailures(t, db, "marc"); failures != 3 {
		t.Fatalf("a code-only sign-in reset the counter: %d", failures)
	}

	// Jusqu'au vingtième, d'adresses différentes ; un redémarrage efface la limite en mémoire, pas le compteur.
	for i := 3; i < codeOnlyMaxFailures; i++ {
		server.logins = newLoginLimiter()
		codeLogin(t, server, "marc", wrong, fmt.Sprintf("198.51.100.%d:51000", i))
	}
	server.logins = newLoginLimiter()
	if failures := codeOnlyFailures(t, db, "marc"); failures != codeOnlyMaxFailures {
		t.Fatalf("%d code-only failures, want %d", failures, codeOnlyMaxFailures)
	}
	closed := codeLogin(t, server, "marc", fresh(), "198.51.100.201:51000")
	if closed.Code != http.StatusUnauthorized {
		t.Fatalf("the right code once it is closed: %d %s", closed.Code, closed.Body.String())
	}
	if failures := codeOnlyFailures(t, db, "marc"); failures != codeOnlyMaxFailures {
		t.Fatalf("a refusal once closed still counts: %d", failures)
	}

	// La connexion habituelle : le mot de passe, puis le code. Elle rouvre.
	token := mfaAnswer(t, mfaLogin(t, server, "marc"))["mfa_token"].(string)
	if granted := mfaSecondStep(t, server, token, fresh()); granted.Code != http.StatusOK {
		t.Fatalf("the password then the code: %d %s", granted.Code, granted.Body.String())
	}
	if failures := codeOnlyFailures(t, db, "marc"); failures != 0 {
		t.Fatalf("the password did not reopen it: %d", failures)
	}
	if reopened := codeLogin(t, server, "marc", fresh(), "198.51.100.202:51000"); reopened.Code != http.StatusOK {
		t.Fatalf("the code alone after the password: %d %s", reopened.Code, reopened.Body.String())
	}
}
