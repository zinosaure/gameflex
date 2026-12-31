package retrogaming

import (
	"crypto/ed25519"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"gameflex/auth"
	"gameflex/session"
)

// tokenFor — un jeton comme le service des comptes en signe (EdDSA), avec cette clé.
func tokenFor(private ed25519.PrivateKey, username string) string {
	encode := base64.RawURLEncoding.EncodeToString
	signed := encode([]byte(`{"alg":"EdDSA","typ":"JWT"}`)) + "." +
		encode(fmt.Appendf(nil, `{"username":%q,"role_level":1,"exp":%d}`, username, time.Now().Add(time.Hour).Unix()))

	return signed + "." + encode(ed25519.Sign(private, []byte(signed)))
}

// LA CONNEXION DU PROPRIÉTAIRE N'EST QU'À LUI : elle sauvegarde, charge et finit la partie, et le relais du kernel la laisse demander à tout
// compte (retroDoor). C'est la partie qui juge, sur le jeton : sans lui, avec celui d'un autre serveur ou d'un autre compte, elle reste
// fermée. Le contrat qu'éprouvait `tools/facade-ws/s16.js`, sans lanceur depuis le départ de la webapp (`#785`).
func TestOnlyTheOwnerOpensTheOwnersDoor(t *testing.T) {
	previous := v4
	t.Cleanup(func() { v4 = previous })
	private, public, err := auth.KeyPair("ce serveur")
	if err != nil {
		t.Fatal(err)
	}
	stranger, _, _ := auth.KeyPair("un autre serveur")
	v4 = session.NewHTTPHost(session.Config{SessionID: "partie", PlatformID: "retrogaming", Owner: "alex", MaxPlayers: 2, JWTPublicKey: public})

	for name, test := range map[string]struct {
		token  string
		status int
	}{
		"sans jeton":               {"", http.StatusUnauthorized},
		"un jeton d'ailleurs":      {tokenFor(stranger, "alex"), http.StatusUnauthorized},
		"un autre compte":          {tokenFor(private, "sam"), http.StatusForbidden},
		"le propriétaire, sans WS": {tokenFor(private, "alex"), http.StatusBadRequest},
	} {
		recorder := httptest.NewRecorder()
		(&Handler{}).serveEmulationSession(recorder, httptest.NewRequest(http.MethodGet, "/session?token="+test.token, nil))
		if recorder.Code != test.status {
			t.Errorf("%s : %d, attendu %d", name, recorder.Code, test.status)
		}
	}
}
