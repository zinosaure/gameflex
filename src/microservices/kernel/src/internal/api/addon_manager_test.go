package api

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"testing"

	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
)

type addonTestRuntime struct {
	calls []string
	base  string
}

func (runtime *addonTestRuntime) Origin(string) string { return runtime.base }
func (runtime *addonTestRuntime) Resolve(_ context.Context, image string) (string, error) {
	runtime.calls = append(runtime.calls, "resolve "+image)
	return "sha256:fixture", nil
}
func (runtime *addonTestRuntime) Start(_ context.Context, id, imageID string) error {
	runtime.calls = append(runtime.calls, "start "+id+" "+imageID)
	return nil
}
func (runtime *addonTestRuntime) Stop(_ context.Context, id string) error {
	runtime.calls = append(runtime.calls, "stop "+id)
	return nil
}
func (runtime *addonTestRuntime) Restart(_ context.Context, id, imageID string) error {
	runtime.calls = append(runtime.calls, "restart "+id+" "+imageID)
	return nil
}
func (runtime *addonTestRuntime) Remove(_ context.Context, id string) error {
	runtime.calls = append(runtime.calls, "remove "+id)
	return nil
}
func (runtime *addonTestRuntime) Status(context.Context, string) string { return "running" }

func (runtime *addonTestRuntime) WaitReady(context.Context, string) error { return nil }

type addonCatalogTransport func(*http.Request) (*http.Response, error)

func (transport addonCatalogTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport(request)
}

func TestAddonManagerCatalogueAndLifecycle(t *testing.T) {
	root := t.TempDir()
	service := testAddonService(t, "catalogue")
	runtime := &addonTestRuntime{base: service.URL}
	registry := newAddonRegistry(map[string]string{"external": "http://external"}, root)
	registry.managed = openAddonManager(root, runtime)
	registry.managed.client.Transport = addonCatalogTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.String() != "https://addons.example/manifest.json" {
			t.Errorf("unexpected repository: %s", r.URL)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(
			`{"apiVersion":1,"addons":[{"id":"catalogue","name":"Catalogue","versions":[{"version":"1.0.0","image":"ghcr.io/gameflex-fixture/catalogue:1.0.0","apiVersion":1}]}]}`,
		))}, nil
	})
	server := &Server{config: config.Config{JWTSecret: facadeTestSecret}, addons: registry}
	mux := http.NewServeMux()
	server.registerAddonRoutes(mux)
	admin := testToken(t, auth.Claims{Username: "admin", RoleLevel: auth.RoleAdmin})
	member := testToken(t, auth.Claims{Username: "member", RoleLevel: auth.RoleAdmin + 1})
	request := func(token, method, path, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1/addons"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, status, w.Body)
		}
		return w.Body.String()
	}

	request(member, "GET", "/manager", "", 403)
	request(member, "POST", "/install", `{"id":"catalogue","image":"alpine:3.20"}`, 403)
	request(admin, "POST", "/install", `{"id":"external","image":"alpine:3.20"}`, 409)
	request(admin, "POST", "/install", `{"id":"entries","image":"alpine:3.20"}`, 400)
	request(admin, "POST", "/repositories", `{"name":"Fixture","url":"https://addons.example/manifest.json"}`, 200)
	var repoID string
	for key := range registry.managed.snapshot().Repositories {
		repoID = key
	}
	if repoID == "" {
		t.Fatal("repository was not recorded")
	}
	request(admin, "POST", "/install", `{"id":"catalogue","repository":"`+repoID+`","version":"1.0.0"}`, 201)
	request(admin, "DELETE", "/repositories/"+repoID, "", 200)
	if !registry.isEnabled("catalogue") {
		t.Fatal("removing a repository disabled an installed add-on")
	}
	registry.managed = openAddonManager(root, runtime)
	registry.managed.reconcile()
	request(admin, "POST", "/catalogue/restart", "", 200)
	request(admin, "PUT", "/catalogue/enabled", `{"enabled":false}`, 200)
	request(member, "GET", "/catalogue", "", 404)
	registry.managed = openAddonManager(root, runtime)
	registry.managed.reconcile()
	request(admin, "POST", "/catalogue/restart", "", 409)
	request(admin, "PUT", "/catalogue/enabled", `{"enabled":true}`, 200)
	request(admin, "DELETE", "/catalogue", "", 200)
	request(admin, "GET", "/catalogue", "", 404)
	wanted := []string{
		"resolve ghcr.io/gameflex-fixture/catalogue:1.0.0", "start catalogue sha256:fixture",
		"start catalogue sha256:fixture", "restart catalogue sha256:fixture", "stop catalogue",
		"stop catalogue", "start catalogue sha256:fixture", "remove catalogue",
	}
	if !slices.Equal(runtime.calls, wanted) {
		t.Fatalf("Docker calls: %v, want %v", runtime.calls, wanted)
	}
	if _, ok := openAddonManager(root, runtime).installed("catalogue"); ok {
		t.Fatal("uninstalled add-on reappeared after a restart")
	}
}

func TestAddonEntryPermissions(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"apiVersion":1,"id":"example","name":"Example","version":"1.0",
		"actions":[{"id":"find","label":"Find","access":"member"},{"id":"edit","label":"Edit","access":"admin"}],
		"pages":[{"id":"browse","label":"Browse","area":"navigation","access":"member","actions":["find"]},
		{"id":"preferences","label":"Preferences","area":"settings","access":"admin","actions":["edit"]}]}`)
	}))
	defer service.Close()
	registry := newAddonRegistry(map[string]string{"example": service.URL}, t.TempDir())
	if err := registry.setEnabled("example", true); err != nil {
		t.Fatal(err)
	}
	server := &Server{config: config.Config{JWTSecret: facadeTestSecret}, addons: registry}
	mux := http.NewServeMux()
	server.registerAddonRoutes(mux)
	for _, entry := range []struct {
		path  string
		role  int
		admin bool
	}{{"entries", auth.RoleAdmin, true}, {"entries", auth.RoleAdmin + 1, false}, {"example", auth.RoleAdmin + 1, false}} {
		request := httptest.NewRequest(http.MethodGet, "/api/v1/addons/"+entry.path, nil)
		request.Header.Set("Authorization", "Bearer "+testToken(t, auth.Claims{Username: "member", RoleLevel: entry.role}))
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if data := response.Body.String(); response.Code != 200 || !strings.Contains(data, "Browse") || strings.Contains(data, "Preferences") != entry.admin {
			t.Fatalf("unexpected role %d response for %s: %s", entry.role, entry.path, data)
		}
	}
}

func TestAddonRepositoryAndImageRestrictions(t *testing.T) {
	for _, address := range []string{"127.0.0.1", "::1", "10.0.0.5", "169.254.169.254", "100.64.5.2", "::ffff:192.168.1.1"} {
		if publicAddonAddress(netip.MustParseAddr(address)) {
			t.Errorf("private address accepted: %s", address)
		}
	}
	for _, image := range []string{"alpine", "alpine:latest", "127.0.0.1:5000/example:1", "ghcr.io/example/image:latest"} {
		if _, err := addonImage(image); err == nil {
			t.Errorf("unversioned or unsupported image accepted: %s", image)
		}
	}
}
