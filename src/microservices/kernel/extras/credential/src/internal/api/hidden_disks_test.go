package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
)

// CHAQUE COMPTE CHOISIT LES DISQUES INTERNES DONT IL VOIT LES JEUX (chantier 88) : par les vraies routes,
// /api/v1/auth/me/hidden-disks — tous montrés au départ ; en cacher un ne touche que ce compte ; le cacher deux fois
// n'en fait pas deux ; un nom qui n'en est pas un, refusé ; le montrer, même déjà montré ; un compte supprimé emporte
// ses lignes.
func TestHiddenDisksFollowTheAccount(t *testing.T) {
	server, db := tokenServer(t)
	server.mux = http.NewServeMux()
	server.routes()
	marc, err := auth.CreateToken(server.config.JWTSecret, 2, "marc", auth.RoleUser, 0)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := auth.CreateToken(server.config.JWTSecret, 1, "admin", auth.RoleAdmin, 0)
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, bearer string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, path, strings.NewReader(""))
		request.Header.Set("Authorization", "Bearer "+bearer)
		recorder := httptest.NewRecorder()
		server.mux.ServeHTTP(recorder, request)

		return recorder
	}
	hidden := func(bearer string) []string {
		t.Helper()
		answer := call(http.MethodGet, "/api/v1/auth/me/hidden-disks", bearer)
		var body struct {
			Items []hiddenDiskResponse `json:"items"`
		}
		if answer.Code != http.StatusOK || json.Unmarshal(answer.Body.Bytes(), &body) != nil {
			t.Fatalf("la liste des disques cachés = %d %s", answer.Code, answer.Body.String())
		}
		names := []string{}
		for _, item := range body.Items {
			names = append(names, item.Name)
		}

		return names
	}
	path := "/api/v1/auth/me/hidden-disks/Gamebox"

	if got := hidden(marc); len(got) != 0 {
		t.Fatalf("un compte neuf a déjà des disques cachés : %v", got)
	}
	if answer := call(http.MethodGet, "/api/v1/auth/me/hidden-disks", ""); answer.Code != http.StatusUnauthorized {
		t.Fatalf("la liste sans jeton = %d, attendu 401", answer.Code)
	}

	for range 2 {
		if answer := call(http.MethodPut, path, marc); answer.Code != http.StatusNoContent {
			t.Fatalf("cacher un disque = %d %s", answer.Code, answer.Body.String())
		}
	}
	if got := hidden(marc); len(got) != 1 || got[0] != "Gamebox" {
		t.Fatalf("les disques cachés de marc : %v", got)
	}
	if got := hidden(admin); len(got) != 0 {
		t.Fatalf("le choix de marc chez un autre compte : %v", got)
	}
	for _, refused := range []string{"/api/v1/auth/me/hidden-disks/.cache", "/api/v1/auth/me/hidden-disks/a%20b"} {
		if answer := call(http.MethodPut, refused, marc); answer.Code != http.StatusBadRequest {
			t.Fatalf("PUT %s = %d %s, attendu 400", refused, answer.Code, answer.Body.String())
		}
	}

	// LE MONTRER : il repart de la liste ; déjà montré, 204 aussi.
	for range 2 {
		if answer := call(http.MethodDelete, path, marc); answer.Code != http.StatusNoContent {
			t.Fatalf("montrer un disque = %d %s", answer.Code, answer.Body.String())
		}
	}
	if got := hidden(marc); len(got) != 0 {
		t.Fatalf("après l'avoir montré : %v", got)
	}

	// UN COMPTE SUPPRIMÉ EMPORTE LES SIENNES.
	call(http.MethodPut, "/api/v1/auth/me/hidden-disks/Nuxbox", marc)
	if answer := adminCall(server, server.handleDeleteUser, http.MethodDelete, "2", ""); answer.Code != http.StatusNoContent {
		t.Fatalf("supprimer marc = %d %s", answer.Code, answer.Body.String())
	}
	var left int
	if err := db.QueryRow(`SELECT COUNT(*) FROM hidden_disks`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("les disques cachés d'un compte supprimé : %d %v", left, err)
	}
}
