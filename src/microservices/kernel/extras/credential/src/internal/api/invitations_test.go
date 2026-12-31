package api

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
)

// invitationServer — tokenServer, avec le frein des échecs.
func invitationServer(t *testing.T) *Server {
	t.Helper()
	server, _ := tokenServer(t)
	server.logins = newLoginLimiter()

	return server
}

var (
	inviter = auth.Principal{ID: 1, Username: "admin", DisplayName: "admin", RoleLevel: auth.RoleAdmin}
	invitee = auth.Principal{ID: 2, Username: "marc", DisplayName: "Marc", RoleLevel: auth.RoleUser}
)

// SIX CHIFFRES, ET RIEN D'AUTRE (chantier 107 ; le porteur, 2026-12-17 : « Seul par code appairage ou par otp sera
// proposé ») : le code d'une ancienne invitation en lien est refusé, sans être cherché ; une sorte inconnue aussi ; la
// route interne dit le refus.
func TestOnlyAPairingCodeIsRedeemed(t *testing.T) {
	server := invitationServer(t)
	for _, code := range []string{"AbCdEfGhIjKlMnOpQrStUv", "pas-un-code", "12345", "1234567"} {
		if _, err := server.RedeemInvitation(code, InvitationAccount, "marc", "Gamebox", "10.0.0.9", "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
			t.Fatalf("%q : %v, attendu un refus", code, err)
		}
	}
	if _, err := server.RedeemInvitation("123456", "join", "marc", "", "10.0.0.9", "", "", Twin{}); !errors.Is(err, ErrInvitationKind) {
		t.Fatalf("une autre sorte : %v", err)
	}
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"code":"AbCdEfGhIjKlMnOpQrStUv","kind":"account","address":"10.0.0.9"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	server.handleRedeemInvitation(recorder, request)
	if recorder.Code != http.StatusUnauthorized || !strings.Contains(recorder.Body.String(), "invitationRefused") {
		t.Fatalf("route interne : %d %s", recorder.Code, recorder.Body.String())
	}
}
