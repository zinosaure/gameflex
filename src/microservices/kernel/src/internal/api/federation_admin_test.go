package api

import (
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"gameflex/kernel/internal/accounts"
	"gameflex/kernel/internal/auth"
)

// LA SESSION D'ADMINISTRATION D'UNE CONNEXION SUIT SON INTERRUPTEUR (le porteur, 2026-12-25 : « Ce serveur peut
// m'administrer » dans Fédérer mon compte) : elle administre tant que sa connexion le permet dans la copie des comptes,
// et reste une session d'ailleurs (localOnly la refuse) ; la session qui joue, de la même connexion, reste au rang de
// joueur. Coupé, elle ne passe plus la porte et son canal se ferme ; la session d'ici du même compte garde le sien.
func TestLaSessionDAdministrationSuitSonInterrupteur(t *testing.T) {
	server, httpServer := facadeTestServer(t)
	admin := accounts.Account{ID: 1, Username: "admin", RoleLevel: accounts.RoleAdmin, Consoles: []string{"*"},
		Tokens: []accounts.TokenState{{Generation: "aaaa1111", RemoteAdmin: true}, {Generation: "bbbb2222"}}}
	store := accountsTestStore(t, server, admin)
	signed := func(fed string, administers bool) string {
		return testToken(t, auth.Claims{Username: "admin", RoleLevel: accounts.RoleAdmin, Fed: fed, Adm: administers,
			RegisteredClaims: jwt.RegisteredClaims{Subject: "1", ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}})
	}
	remote, playing, other, here := signed("aaaa1111", true), signed("aaaa1111", false), signed("bbbb2222", true), signed("", false)
	call := func(guard func(http.HandlerFunc) http.HandlerFunc, token string) int {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		request.Header.Set("Authorization", "Bearer "+token)
		auth.Middleware(facadeTestSecret, guard(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }))(recorder, request)

		return recorder.Code
	}

	if code := call(adminOnly, remote); code != http.StatusNoContent {
		t.Fatalf("allumé, la session d'administration n'administre pas : %d", code)
	}
	if code := call(localOnly, remote); code != http.StatusForbidden {
		t.Fatalf("la session d'administration passe une route d'ici seulement : %d", code)
	}
	if code := call(adminOnly, playing); code != http.StatusForbidden {
		t.Fatalf("la session qui joue administre : %d, attendu 403", code)
	}
	if code := call(adminOnly, other); code != http.StatusUnauthorized {
		t.Fatalf("une connexion qui ne le permet pas : %d, attendu 401", code)
	}

	fromAfar, _, err := facadeTestDial(t, httpServer, remote)
	if err != nil {
		t.Fatalf("le canal d'en face : %v", err)
	}
	defer fromAfar.Close()
	fromHere, _, err := facadeTestDial(t, httpServer, here)
	if err != nil {
		t.Fatalf("le canal d'ici : %v", err)
	}
	defer fromHere.Close()
	time.Sleep(100 * time.Millisecond)

	admin.Tokens = []accounts.TokenState{{Generation: "aaaa1111"}, {Generation: "bbbb2222"}}
	if change := store.Replace([]accounts.Account{admin}); len(change.AdminRetired) != 1 || len(change.TokenRetired) != 0 {
		t.Fatalf("coupé : %+v", change)
	}
	if code := call(adminOnly, remote); code != http.StatusUnauthorized {
		t.Fatalf("coupé, la session d'administration passe : %d", code)
	}
	if code := call(adminOnly, here); code != http.StatusNoContent {
		t.Fatalf("coupé, la session d'ici ne passe plus : %d", code)
	}
	if !closedSoon(fromAfar, 3*time.Second) {
		t.Fatal("coupé, le canal d'en face reste ouvert")
	}
	if closedSoon(fromHere, 300*time.Millisecond) {
		t.Fatal("coupé, le canal d'ici s'est fermé aussi")
	}
}

// closedSoon — ce canal se ferme-t-il avant `wait` ?
func closedSoon(connection interface {
	SetReadDeadline(time.Time) error
	ReadMessage() (int, []byte, error)
}, wait time.Duration) bool {
	_ = connection.SetReadDeadline(time.Now().Add(wait))
	for {
		if _, _, err := connection.ReadMessage(); err != nil {
			var timeout net.Error

			return !(errors.As(err, &timeout) && timeout.Timeout())
		}
	}
}
