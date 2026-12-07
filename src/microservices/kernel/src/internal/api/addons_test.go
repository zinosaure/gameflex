package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
)

func testAddonService(t *testing.T, id string) *httptest.Server {
	t.Helper()
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, header := range []string{"Authorization", "Cookie", "X-Forwarded-For"} {
			if r.Header.Get(header) != "" {
				t.Errorf("add-on received request header %s", header)
			}
		}
		switch r.Method + " " + r.URL.Path {
		case "GET /addon.json":
			_ = json.NewEncoder(w).Encode(addonManifest{
				APIVersion: 1, ID: id, Name: "Test " + id, Version: "1.0.0",
				Actions: []addonAction{
					{ID: "search", Label: "Search", Access: "member", Fields: []addonField{{ID: "query", Label: "Query", Required: true}}},
					{ID: "details", Label: "Details", Access: "member", ResultOnly: true, Fields: []addonField{{ID: "item", Label: "Item", Required: true}}},
					{ID: "refresh", Label: "Refresh", Access: "admin"},
				},
				Pages: []addonPage{
					{ID: "browse", Label: "Browse", Area: "navigation", Access: "member", Actions: []string{"search"}},
					{ID: "manage", Label: "Manage", Area: "settings", Access: "admin", Actions: []string{"refresh"}},
				},
			})
		case "POST /actions/search":
			var values map[string]string
			if err := json.NewDecoder(r.Body).Decode(&values); err != nil {
				t.Errorf("action payload: %v", err)
			}
			_ = json.NewEncoder(w).Encode(addonResult{Items: []addonResultItem{
				{Title: id + ": " + values["query"], Action: &addonActionLink{ID: "details", Values: map[string]string{"item": "demo"}}},
				{Title: "Admin action", Action: &addonActionLink{ID: "refresh"}},
			}})
		case "POST /actions/details", "POST /actions/refresh":
			_ = json.NewEncoder(w).Encode(addonResult{Message: id + ": done"})
		default:
			t.Errorf("unexpected request to add-on: %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(service.Close)
	return service
}

func TestExternalAddons(t *testing.T) {
	example := testAddonService(t, "example")
	extra := testAddonService(t, "extra")
	raw, err := json.Marshal(map[string]string{"example": example.URL, "extra": extra.URL})
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	server := &Server{config: config.Config{JWTSecret: facadeTestSecret}, addons: loadAddons(string(raw), root)}
	mux := http.NewServeMux()
	server.registerAddonRoutes(mux)
	member := testToken(t, auth.Claims{Username: "member", RoleLevel: auth.RoleAdmin + 1})
	admin := testToken(t, auth.Claims{Username: "admin", RoleLevel: auth.RoleAdmin})
	request := func(token, method, path, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1/addons"+path, strings.NewReader(body))
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		r.Header.Set("Cookie", "session=not-for-addons")
		r.Header.Set("X-Forwarded-For", "192.0.2.1")
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, status, w.Body)
		}
		return w.Body.String()
	}

	request("", "GET", "", "", 401)
	if got := request(member, "GET", "", "", 200); !strings.Contains(got, `"data":[]`) {
		t.Fatalf("member can see disabled add-ons: %s", got)
	}
	if got := request(admin, "GET", "", "", 200); !strings.Contains(got, `"id":"extra","enabled":false`) {
		t.Fatalf("admin cannot see configured add-on: %s", got)
	}
	request(member, "GET", "/example", "", 404)
	request(admin, "POST", "/example/actions/search", `{"query":"demo"}`, 404)
	request(member, "PUT", "/example/enabled", `{"enabled":true}`, 403)
	request(admin, "PUT", "/example/enabled", `{"enabled":true}`, 200)
	request(admin, "PUT", "/extra/enabled", `{"enabled":true}`, 200)

	server.addons = loadAddons(string(raw), root)
	if got := request(member, "GET", "/example", "", 200); !strings.Contains(got, `"version":"1.0.0"`) || strings.Contains(got, `"id":"refresh"`) {
		t.Fatalf("wrong actions in member view: %s", got)
	}
	if got := request(member, "GET", "/entries", "", 200); !strings.Contains(got, `"id":"browse"`) || strings.Contains(got, `"id":"manage"`) {
		t.Fatalf("unexpected member pages: %s", got)
	}
	if got := request(admin, "GET", "/entries", "", 200); !strings.Contains(got, `"id":"manage"`) {
		t.Fatalf("admin page unavailable: %s", got)
	}
	if got := request(member, "POST", "/example/actions/search", `{"query":"demo"}`, 200); !strings.Contains(got, "example: demo") || strings.Contains(got, `"id":"refresh"`) {
		t.Fatalf("wrong result data or permissions: %s", got)
	}
	if got := request(member, "POST", "/extra/actions/details", `{"item":"demo"}`, 200); !strings.Contains(got, "extra: done") {
		t.Fatalf("request did not reach the second add-on: %s", got)
	}
	request(member, "POST", "/example/actions/search", `{"query":"demo","unknown":"x"}`, 400)
	request(member, "POST", "/example/actions/refresh", `{}`, 403)
	request(admin, "POST", "/example/actions/refresh", `{}`, 200)
	request(admin, "POST", "/example/actions/not-declared", `{}`, 404)
	example.Close()
	if got := request(admin, "GET", "/example", "", 200); !strings.Contains(got, `"enabled":true`) || strings.Contains(got, `"manifest"`) {
		t.Fatalf("offline add-on is not manageable: %s", got)
	}
	request(admin, "PUT", "/example/enabled", `{"enabled":false}`, 200)
	request(member, "POST", "/example/actions/search", `{"query":"demo"}`, 404)
	request(admin, "PUT", "/example/enabled", `{"enabled":true}`, 502)
}

func TestAddonManifestRejectsRedirect(t *testing.T) {
	target := testAddonService(t, "example")
	redirect := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+"/addon.json", http.StatusFound)
	}))
	t.Cleanup(redirect.Close)
	registry := loadAddons(`{"example":"`+redirect.URL+`"}`, t.TempDir())
	if _, err := registry.manifest(context.Background(), "example"); err == nil {
		t.Fatal("an add-on manifest must come from the configured origin")
	}
}
