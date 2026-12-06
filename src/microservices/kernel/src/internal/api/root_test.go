package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"gameflex/kernel/internal/auth"
)

// TestTheKernelOpensNothingToRoot — root ne fait que créer l'admin, au service des comptes (chantier 94) : le kernel lui
// refuse ses routes et son canal (lancer une partie), par un 403 qui ne ferme pas sa session ; un admin passe.
func TestTheKernelOpensNothingToRoot(t *testing.T) {
	guarded := auth.Middleware(facadeTestSecret, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
	for _, test := range []struct {
		name  string
		token string
		code  int
	}{
		{"root", rootTestToken(t, "root"), http.StatusForbidden},
		{"un admin", testToken(t, auth.Claims{Username: "gino", RoleLevel: auth.RoleAdmin}), http.StatusNoContent},
	} {
		request := httptest.NewRequest(http.MethodGet, "/api/v1/sessions", nil)
		request.Header.Set("Authorization", "Bearer "+test.token)
		recorder := httptest.NewRecorder()
		guarded(recorder, request)
		if recorder.Code != test.code {
			t.Errorf("%s : route protégée = %d, attendu %d", test.name, recorder.Code, test.code)
		}
	}

	_, httpServer := facadeTestServer(t)
	if _, response, err := facadeTestDial(t, httpServer, rootTestToken(t, "root")); err == nil || response == nil || response.StatusCode != http.StatusForbidden {
		t.Fatalf("le canal pour root : %v, attendu un refus 403", response)
	}
}
