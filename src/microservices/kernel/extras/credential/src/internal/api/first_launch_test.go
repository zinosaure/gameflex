package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
)

// TestLocalRequest — la machine ou son réseau privé, et aucun proxy qui nomme une adresse publique : derrière un proxy
// ou un tunnel, c'est l'adresse qu'il ajoute qui compte ; une adresse privée écrite par un visiteur n'efface pas la
// sienne.
func TestLocalRequest(t *testing.T) {
	cases := []struct {
		name    string
		remote  string
		headers map[string]string
		local   bool
	}{
		{"la machine", "127.0.0.1:41000", nil, true},
		{"le réseau de la maison", "192.168.1.20:41000", nil, true},
		{"edge devant, le client de la maison", "172.18.0.5:41000", map[string]string{"X-Forwarded-For": "192.168.1.20"}, true},
		{"IPv6 du lien", "[fe80::1]:41000", nil, true},
		{"Internet, sans proxy", "203.0.113.7:41000", nil, false},
		{"un proxy, puis edge", "172.18.0.5:41000", map[string]string{"X-Forwarded-For": "203.0.113.7, 172.18.0.1"}, false},
		{"une adresse privée inventée par le visiteur", "172.18.0.5:41000", map[string]string{"X-Forwarded-For": "192.168.1.20, 203.0.113.7"}, false},
		{"un tunnel", "127.0.0.1:41000", map[string]string{"CF-Connecting-IP": "203.0.113.7"}, false},
		{"X-Real-IP", "127.0.0.1:41000", map[string]string{"X-Real-IP": "198.51.100.4"}, false},
		{"Forwarded", "127.0.0.1:41000", map[string]string{"Forwarded": `for="[2001:db8::1]:4711";proto=https`}, false},
		{"Forwarded local", "127.0.0.1:41000", map[string]string{"Forwarded": "for=192.168.1.20;proto=http"}, true},
		{"une valeur illisible", "127.0.0.1:41000", map[string]string{"X-Forwarded-For": "unknown"}, false},
	}
	for _, test := range cases {
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		request.RemoteAddr = test.remote
		for name, value := range test.headers {
			request.Header.Set(name, value)
		}
		if got := localRequest(request); got != test.local {
			t.Errorf("%s : localRequest = %v, want %v", test.name, got, test.local)
		}
	}
}

// rootServer — un serveur à root seul (pas d'admin) : le premier lancement.
func rootServer(t *testing.T) *Server {
	t.Helper()
	server := memberServer(t)
	if _, err := server.db.Exec(`DELETE FROM users`); err != nil {
		t.Fatal(err)
	}
	hashed, err := auth.HashPassword(strongPassword)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := server.db.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('root', ?, 'Root', ?)`,
		hashed, auth.RoleRoot); err != nil {
		t.Fatal(err)
	}

	return server
}

func call(server *Server, method, path, remote, body, token string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.RemoteAddr = remote
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	server.mux.ServeHTTP(recorder, request)

	return recorder
}

// TestFirstLaunchOpensRootLocallyUntilAnAdminExists — sans admin, une page locale entre sur root ; d'Internet, non ; root
// n'y fait que créer un admin, et seulement un admin ; l'admin créé, l'entrée se ferme.
func TestFirstLaunchOpensRootLocallyUntilAnAdminExists(t *testing.T) {
	server := rootServer(t)
	server.mux = http.NewServeMux()
	server.routes()

	if state := decoded[map[string]bool](t, call(server, http.MethodGet, "/api/v1/auth/first", "203.0.113.7:41000", "", "")); state.Item["open"] {
		t.Fatal("the first launch is open to the Internet")
	}
	if answer := call(server, http.MethodPost, "/api/v1/auth/first", "203.0.113.7:41000", "", ""); answer.Code != http.StatusForbidden {
		t.Fatalf("first launch from the Internet = %d, want 403", answer.Code)
	}
	if state := decoded[map[string]bool](t, call(server, http.MethodGet, "/api/v1/auth/first", "192.168.1.20:41000", "", "")); !state.Item["open"] {
		t.Fatal("the first launch is closed to the local network")
	}
	session := decoded[struct {
		AccessToken string `json:"access_token"`
	}](t, call(server, http.MethodPost, "/api/v1/auth/first", "192.168.1.20:41000", "", ""))
	token := session.Item.AccessToken
	if token == "" {
		t.Fatal("no session for root")
	}

	if answer := call(server, http.MethodGet, "/api/v1/auth/me", "192.168.1.20:41000", "", token); answer.Code != http.StatusOK {
		t.Fatalf("root reads his account = %d", answer.Code)
	}
	if answer := call(server, http.MethodGet, "/api/v1/auth/me", "203.0.113.7:41000", "", token); answer.Code != http.StatusForbidden {
		t.Fatalf("root's session from the Internet = %d, want 403", answer.Code)
	}
	if answer := call(server, http.MethodGet, "/api/v1/history/usage", "192.168.1.20:41000", "", token); answer.Code != http.StatusForbidden {
		t.Fatalf("root reads a history = %d, want 403 (he only creates the admin)", answer.Code)
	}
	player := `{"username":"marc","password":"` + strongPassword + `","role_level":2}`
	if answer := call(server, http.MethodPost, "/api/v1/users", "192.168.1.20:41000", player, token); answer.Code != http.StatusForbidden {
		t.Fatalf("root creates a player = %d, want 403", answer.Code)
	}
	created := `{"username":"gino","password":"` + strongPassword + `","role_level":1}`
	if answer := call(server, http.MethodPost, "/api/v1/users", "192.168.1.20:41000", created, token); answer.Code != http.StatusCreated && answer.Code != http.StatusOK {
		t.Fatalf("root creates the admin = %d %s", answer.Code, answer.Body.String())
	}

	if state := decoded[map[string]bool](t, call(server, http.MethodGet, "/api/v1/auth/first", "192.168.1.20:41000", "", "")); state.Item["open"] {
		t.Fatal("the first launch stays open once an admin exists")
	}
	second := `{"username":"intrus","password":"` + strongPassword + `","role_level":1}`
	if answer := call(server, http.MethodPost, "/api/v1/users", "192.168.1.20:41000", second, token); answer.Code != http.StatusUnauthorized {
		t.Fatalf("a session of the first launch still creates admins = %d, want 401", answer.Code)
	}

	// ROOT AVEC SON MOT DE PASSE, POUR RÉCUPÉRER : il rentre, et créer un administrateur de plus ne ferme pas sa session.
	if _, err := server.db.Exec(`UPDATE users SET hashed_password = ? WHERE role_level = 0`, mustHash(t, strongPassword)); err != nil {
		t.Fatal(err)
	}
	recovery := decoded[struct {
		AccessToken string `json:"access_token"`
	}](t, call(server, http.MethodPost, "/api/v1/auth/login", "192.168.1.20:41000", `{"username":"root","password":"`+strongPassword+`"}`, "")).Item.AccessToken
	if answer := call(server, http.MethodPost, "/api/v1/users", "192.168.1.20:41000", second, recovery); answer.Code != http.StatusCreated {
		t.Fatalf("root creates another admin = %d %s", answer.Code, answer.Body.String())
	}
	if answer := call(server, http.MethodGet, "/api/v1/auth/me", "192.168.1.20:41000", "", recovery); answer.Code != http.StatusOK {
		t.Fatalf("root's own session after another admin = %d", answer.Code)
	}
}

// TestRootSignsInFromHereOnly — root, avec son mot de passe : de la machine ou du réseau local, oui ; d'Internet, refusé
// avant même son mot de passe.
func TestRootSignsInFromHereOnly(t *testing.T) {
	server := rootServer(t)
	server.mux = http.NewServeMux()
	server.routes()
	credentials := `{"username":"root","password":"` + strongPassword + `"}`

	if answer := call(server, http.MethodPost, "/api/v1/auth/login", "203.0.113.7:41000", credentials, ""); answer.Code != http.StatusForbidden {
		t.Fatalf("root from the Internet = %d, want 403", answer.Code)
	}
	if answer := call(server, http.MethodPost, "/api/v1/auth/login", "127.0.0.1:41000", credentials, ""); answer.Code != http.StatusOK {
		t.Fatalf("root from the machine = %d %s", answer.Code, answer.Body.String())
	}
}
