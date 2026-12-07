package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"gameflex/kernel/internal/auth"
)

const (
	addonAPIVersion = 1
	addonMaxInput   = 8 << 10
	addonMaxValue   = 256
)

var addonID = regexp.MustCompile(`^[a-z][a-z0-9-]{0,47}$`)

func validAddonID(id string) bool {
	return id != "entries" && id != "manager" && addonID.MatchString(id)
}

type addonRegistry struct {
	origins map[string]string // Defined by the operator, never by HTTP clients or manifests.
	path    string
	client  *http.Client
	mu      sync.RWMutex
	enabled map[string]string // An activation is valid only for the configured ID and origin.
	managed *addonManager
}

func loadAddons(raw, root string) *addonRegistry {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var origins map[string]string
	if err := json.Unmarshal([]byte(raw), &origins); err != nil || len(origins) > 16 {
		slog.Warn("GAMEFLEX_ADDONS must be a JSON object with up to 16 add-on origins")
		return nil
	}
	for id, origin := range origins {
		target, err := url.Parse(origin)
		if !validAddonID(id) || err != nil || target.Hostname() == "" ||
			(target.Scheme != "http" && target.Scheme != "https") || target.User != nil ||
			target.Opaque != "" || target.ForceQuery || target.RawQuery != "" ||
			target.Fragment != "" || strings.Contains(origin, "#") ||
			(target.EscapedPath() != "" && target.EscapedPath() != "/") {
			slog.Warn("GAMEFLEX_ADDONS contains an invalid ID or HTTP origin")
			return nil
		}
		origins[id] = target.Scheme + "://" + target.Host
	}
	if len(origins) == 0 {
		return nil
	}
	return newAddonRegistry(origins, root)
}

func newAddonRegistry(origins map[string]string, root string) *addonRegistry {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.MaxConnsPerHost = 8
	registry := &addonRegistry{
		origins: origins,
		path:    filepath.Join(root, "databases", "addons.json"),
		client: &http.Client{
			Transport: transport,
			Timeout:   4 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		enabled: map[string]string{},
	}
	rawState, err := os.ReadFile(registry.path)
	if err == nil {
		var enabled map[string]string
		err = json.Unmarshal(rawState, &enabled)
		if err == nil && enabled != nil {
			registry.enabled = enabled
		}
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		slog.Warn("add-on settings unreadable: add-ons are disabled")
	}
	return registry
}

func (registry *addonRegistry) isEnabled(id string) bool {
	if registry.origins[id] == "" && registry.managed != nil {
		item, found := registry.managed.installed(id)
		return found && item.Enabled
	}
	registry.mu.RLock()
	defer registry.mu.RUnlock()
	return registry.origins[id] != "" && registry.enabled[id] == registry.origins[id]
}

func (registry *addonRegistry) setEnabled(id string, enabled bool) error {
	registry.mu.Lock()
	defer registry.mu.Unlock()

	next := maps.Clone(registry.enabled)
	if enabled {
		next[id] = registry.origins[id]
	} else {
		delete(next, id)
	}
	if maps.Equal(next, registry.enabled) {
		return nil
	}
	if err := writeAddonSettings(registry.path, next); err != nil {
		return err
	}
	registry.enabled = next
	return nil
}

type addonField struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Required bool   `json:"required,omitempty"`
}

type addonAction struct {
	ID         string       `json:"id"`
	Label      string       `json:"label"`
	Access     string       `json:"access"`
	ResultOnly bool         `json:"resultOnly,omitempty"`
	Fields     []addonField `json:"fields,omitempty"`
}

type addonManifest struct {
	APIVersion  int           `json:"apiVersion"`
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Version     string        `json:"version"`
	Description string        `json:"description,omitempty"`
	Actions     []addonAction `json:"actions"`
	Pages       []addonPage   `json:"pages,omitempty"`
}

type addonActionLink struct {
	ID     string            `json:"id"`
	Values map[string]string `json:"values,omitempty"`
}

type addonResultItem struct {
	Title       string           `json:"title"`
	Description string           `json:"description,omitempty"`
	Action      *addonActionLink `json:"action,omitempty"`
}

type addonResult struct {
	Message string            `json:"message,omitempty"`
	Items   []addonResultItem `json:"items,omitempty"`
}

func addonText(value string, limit int) bool {
	return strings.TrimSpace(value) != "" && utf8.RuneCountInString(value) <= limit
}

func (manifest addonManifest) valid(id string) bool {
	if manifest.APIVersion != addonAPIVersion || manifest.ID != id ||
		!addonText(manifest.Name, 96) || !addonText(manifest.Version, 40) ||
		utf8.RuneCountInString(manifest.Description) > 500 || len(manifest.Actions) > 12 {
		return false
	}
	seen := map[string]bool{}
	for _, action := range manifest.Actions {
		if !addonID.MatchString(action.ID) || seen[action.ID] || !addonText(action.Label, 96) ||
			(action.Access != "member" && action.Access != "admin") || len(action.Fields) > 8 {
			return false
		}
		seen[action.ID] = true
		fields := map[string]bool{}
		for _, field := range action.Fields {
			if !addonID.MatchString(field.ID) || fields[field.ID] || !addonText(field.Label, 96) {
				return false
			}
			fields[field.ID] = true
		}
	}
	return manifest.validPages()
}

func (action addonAction) accepts(values map[string]string) bool {
	known := 0
	for _, field := range action.Fields {
		value, present := values[field.ID]
		if field.Required && strings.TrimSpace(value) == "" || utf8.RuneCountInString(value) > addonMaxValue {
			return false
		}
		if present {
			known++
		}
	}
	return known == len(values)
}

func (manifest addonManifest) action(id string) (addonAction, bool) {
	index := slices.IndexFunc(manifest.Actions, func(action addonAction) bool { return action.ID == id })
	if index < 0 {
		return addonAction{}, false
	}
	return manifest.Actions[index], true
}

func (registry *addonRegistry) request(ctx context.Context, id, method, path string, body []byte, limit int64, into any) error {
	origin := registry.origin(id)
	if origin == "" {
		return errAddonMissing
	}
	req, err := http.NewRequestWithContext(ctx, method, origin+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := registry.client.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("add-on returned HTTP %d", response.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return err
	}
	if int64(len(raw)) > limit {
		return errors.New("add-on response too large")
	}
	return json.Unmarshal(raw, into)
}

func (registry *addonRegistry) manifest(ctx context.Context, id string) (addonManifest, error) {
	var manifest addonManifest
	err := registry.request(ctx, id, http.MethodGet, "/addon.json", nil, 32<<10, &manifest)
	if err == nil && !manifest.valid(id) {
		err = errors.New("invalid or incompatible add-on manifest")
	}
	return manifest, err
}

type addonStatus struct {
	ID      string `json:"id"`
	Enabled bool   `json:"enabled"`
	Managed bool   `json:"managed,omitempty"`
	Name    string `json:"name,omitempty"`
	Version string `json:"version,omitempty"`
}

func (server *Server) registerAddonRoutes(mux *http.ServeMux) {
	server.registerAddonManagerRoutes(mux)
	mux.HandleFunc("GET /api/v1/addons/entries", auth.Middleware(server.config.JWTSecret, server.handleAddonEntries))
	mux.HandleFunc("GET /api/v1/addons", auth.Middleware(server.config.JWTSecret, server.handleAddons))
	mux.HandleFunc("GET /api/v1/addons/{id}", auth.Middleware(server.config.JWTSecret, server.handleAddon))
	mux.HandleFunc("PUT /api/v1/addons/{id}/enabled", auth.Middleware(server.config.JWTSecret, adminOnly(server.handleEnableAddon)))
	mux.HandleFunc("POST /api/v1/addons/{id}/actions/{action}", auth.Middleware(server.config.JWTSecret, server.handleAddonAction))
}

func (server *Server) handleAddons(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	list := []addonStatus{}
	if registry := server.addons; registry != nil {
		admin := auth.IsAdmin(r.Context())
		for _, id := range registry.ids() {
			status := registry.status(id)
			if status.Enabled || admin {
				list = append(list, status)
			}
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (server *Server) addon(w http.ResponseWriter, r *http.Request, requireEnabled bool) (*addonRegistry, string) {
	registry, id := server.addons, r.PathValue("id")
	if registry == nil || registry.origin(id) == "" || requireEnabled && !registry.isEnabled(id) {
		writeErrorCode(w, http.StatusNotFound, "addon_not_found", "add-on not available")
		return nil, ""
	}
	return registry, id
}

func (server *Server) handleAddon(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	admin := auth.IsAdmin(r.Context())
	registry, id := server.addon(w, r, !admin)
	if registry == nil {
		return
	}
	view := struct {
		addonStatus
		Manifest *addonManifest `json:"manifest,omitempty"`
		Runtime  string         `json:"runtime,omitempty"`
	}{addonStatus: registry.status(id)}
	if view.Managed && admin {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		view.Runtime = registry.managed.runtime.Status(ctx, id)
		cancel()
		if !view.Enabled {
			writeJSON(w, http.StatusOK, view)
			return
		}
	}
	manifest, err := registry.manifest(r.Context(), id)
	if err == nil {
		manifest.forRole(admin)
		view.Manifest = &manifest
	}
	writeJSON(w, http.StatusOK, view)
}

func (server *Server) handleEnableAddon(w http.ResponseWriter, r *http.Request) {
	registry, id := server.addon(w, r, false)
	if registry == nil {
		return
	}
	var change struct {
		Enabled *bool `json:"enabled"`
	}
	if !readAddonInput(w, r, &change) {
		return
	}
	if change.Enabled == nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "enabled must be a boolean")
		return
	}
	if registry.status(id).Managed {
		operation := "disable"
		if *change.Enabled {
			operation = "enable"
		}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		if err := registry.managed.change(ctx, id, operation); err != nil {
			respondAddonManagerError(w, err)
			return
		}
		if *change.Enabled && !registry.awaitAddon(ctx, id) {
			writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "add-on started but its manifest is unavailable or incompatible")
			return
		}
		writeJSON(w, http.StatusOK, registry.status(id))
		return
	}
	if *change.Enabled {
		if _, err := registry.manifest(r.Context(), id); err != nil {
			writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "add-on unavailable or incompatible")
			return
		}
	}
	if err := registry.setEnabled(id, *change.Enabled); err != nil {
		slog.Warn("could not save add-on settings", "id", id, "error", err)
		writeErrorCode(w, http.StatusInternalServerError, "addon_save_failed", "could not save add-on settings")
		return
	}
	writeJSON(w, http.StatusOK, registry.status(id))
}

func readAddonInput(w http.ResponseWriter, r *http.Request, value any) bool {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, addonMaxInput))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		writeErrorCode(w, http.StatusRequestEntityTooLarge, "bad_request", "add-on request too large")
		return false
	}
	if err != nil || json.Unmarshal(raw, value) != nil || string(bytes.TrimSpace(raw)) == "null" {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid add-on request")
		return false
	}
	return true
}

func (server *Server) handleAddonAction(w http.ResponseWriter, r *http.Request) {
	registry, id := server.addon(w, r, true)
	if registry == nil {
		return
	}
	var values map[string]string
	if !readAddonInput(w, r, &values) {
		return
	}
	manifest, err := registry.manifest(r.Context(), id)
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "add-on unavailable or incompatible")
		return
	}
	action, found := manifest.action(r.PathValue("action"))
	if !found {
		writeErrorCode(w, http.StatusNotFound, "addon_not_found", "add-on action not found")
		return
	}
	admin := auth.IsAdmin(r.Context())
	if action.Access == "admin" && !admin {
		writeErrorCode(w, http.StatusForbidden, "admin_only", "admin access required")
		return
	}
	if !action.accepts(values) {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid add-on action values")
		return
	}
	if !registry.isEnabled(id) {
		writeErrorCode(w, http.StatusNotFound, "addon_not_found", "add-on not available")
		return
	}
	body, _ := json.Marshal(values)
	var result addonResult
	err = registry.request(r.Context(), id, http.MethodPost, "/actions/"+action.ID, body, 256<<10, &result)
	if err != nil || len(result.Items) > 50 || utf8.RuneCountInString(result.Message) > 1000 {
		writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "add-on action unavailable")
		return
	}
	for i, item := range result.Items {
		if !addonText(item.Title, 160) || utf8.RuneCountInString(item.Description) > 2000 {
			writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "invalid add-on result")
			return
		}
		if link := item.Action; link != nil {
			target, ok := manifest.action(link.ID)
			if !ok || (target.Access == "admin" && !admin) || !target.accepts(link.Values) {
				result.Items[i].Action = nil
			}
		}
	}
	writeJSON(w, http.StatusOK, result)
}
