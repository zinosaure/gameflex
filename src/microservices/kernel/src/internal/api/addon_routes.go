package api

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"gameflex/kernel/internal/auth"
)

func (registry *addonRegistry) ids() []string {
	ids := make([]string, 0, len(registry.origins))
	for id := range registry.origins {
		ids = append(ids, id)
	}
	if registry.managed != nil {
		for id := range registry.managed.snapshot().Installed {
			if registry.origins[id] == "" {
				ids = append(ids, id)
			}
		}
	}
	slices.Sort(ids)
	return ids
}

func (registry *addonRegistry) origin(id string) string {
	if origin := registry.origins[id]; origin != "" {
		return origin
	}
	if registry.managed != nil {
		if _, ok := registry.managed.installed(id); ok {
			return registry.managed.runtime.Origin(id)
		}
	}
	return ""
}

func (registry *addonRegistry) status(id string) addonStatus {
	if registry.origins[id] == "" && registry.managed != nil {
		if item, ok := registry.managed.installed(id); ok {
			return addonStatus{
				ID: id, Enabled: item.Enabled, Managed: true, Name: item.Name, Version: item.Version,
			}
		}
	}
	return addonStatus{ID: id, Enabled: registry.isEnabled(id)}
}

// Docker can start the process before it serves HTTP. Wait for its readiness
// event before reading the manifest so the interface can refresh its pages once.
func (registry *addonRegistry) awaitAddon(requestContext context.Context, identifier string) bool {
	readinessContext, cancelReadiness := context.WithTimeout(requestContext, 15*time.Second)
	defer cancelReadiness()

	if !registry.isEnabled(identifier) || registry.managed.runtime.WaitReady(readinessContext, identifier) != nil {
		return false
	}
	_, manifestError := registry.manifest(requestContext, identifier)

	return manifestError == nil && registry.isEnabled(identifier)
}

type addonPage struct {
	ID      string   `json:"id"`
	Label   string   `json:"label"`
	Area    string   `json:"area"`
	Access  string   `json:"access"`
	Actions []string `json:"actions"`
}

func (manifest addonManifest) validPages() bool {
	if len(manifest.Pages) > 8 {
		return false
	}
	seen := map[string]bool{}
	for _, page := range manifest.Pages {
		if !addonID.MatchString(page.ID) || seen[page.ID] || !addonText(page.Label, 96) ||
			(page.Area != "settings" && page.Area != "navigation") ||
			(page.Access != "member" && page.Access != "admin") ||
			len(page.Actions) == 0 || len(page.Actions) > 12 {
			return false
		}
		seen[page.ID] = true
		actions := map[string]bool{}
		for _, id := range page.Actions {
			action, found := manifest.action(id)
			if !found || actions[id] || action.ResultOnly {
				return false
			}
			actions[id] = true
		}
	}
	return true
}

func (manifest *addonManifest) forRole(admin bool) {
	if admin {
		return
	}
	manifest.Actions = slices.DeleteFunc(manifest.Actions, func(action addonAction) bool {
		return action.Access == "admin"
	})
	for i := range manifest.Pages {
		page := &manifest.Pages[i]
		page.Actions = slices.DeleteFunc(page.Actions, func(id string) bool {
			_, ok := manifest.action(id)
			return !ok
		})
	}
	manifest.Pages = slices.DeleteFunc(manifest.Pages, func(page addonPage) bool {
		return page.Access == "admin" || len(page.Actions) == 0
	})
}

type addonEntry struct {
	ID      string `json:"id"`
	AddonID string `json:"addonId"`
	Label   string `json:"label"`
	Area    string `json:"area"`
}

func (server *Server) handleAddonEntries(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	entries := []addonEntry{}
	registry := server.addons
	if registry == nil {
		writeJSON(w, http.StatusOK, entries)
		return
	}
	ids := registry.ids()
	admin := auth.IsAdmin(r.Context())
	replies := make(chan []addonEntry, len(ids))
	for _, id := range ids {
		go func(id string) {
			if registry.isEnabled(id) {
				if manifest, err := registry.manifest(r.Context(), id); err == nil && registry.isEnabled(id) {
					manifest.forRole(admin)
					pages := make([]addonEntry, 0, len(manifest.Pages))
					for _, page := range manifest.Pages {
						pages = append(pages, addonEntry{page.ID, id, page.Label, page.Area})
					}
					replies <- pages
					return
				}
			}
			replies <- nil
		}(id)
	}
	for range ids {
		entries = append(entries, (<-replies)...)
	}
	slices.SortFunc(entries, func(a, b addonEntry) int {
		if a.AddonID == b.AddonID {
			return cmp.Compare(a.ID, b.ID)
		}
		return cmp.Compare(a.AddonID, b.AddonID)
	})
	writeJSON(w, http.StatusOK, entries)
}

func (server *Server) registerAddonManagerRoutes(mux *http.ServeMux) {
	admin := func(handler http.HandlerFunc) http.HandlerFunc {
		return auth.Middleware(server.config.JWTSecret, adminOnly(handler))
	}
	mux.HandleFunc("GET /api/v1/addons/manager", admin(server.handleAddonManager))
	mux.HandleFunc("POST /api/v1/addons/repositories", admin(server.handlePutAddonRepository))
	mux.HandleFunc("DELETE /api/v1/addons/repositories/{repo}", admin(server.handleRemoveAddonRepository))
	mux.HandleFunc("POST /api/v1/addons/install", admin(server.handleInstallAddon))
	mux.HandleFunc("POST /api/v1/addons/{id}/restart", admin(server.handleRestartAddon))
	mux.HandleFunc("DELETE /api/v1/addons/{id}", admin(server.handleRemoveAddon))
}

func (server *Server) addonManager(w http.ResponseWriter) *addonManager {
	if server.addons == nil || server.addons.managed == nil {
		writeErrorCode(w, http.StatusNotFound, "addon_not_found", "Docker add-on management is unavailable")
		return nil
	}
	return server.addons.managed
}

func respondAddonManagerError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errAddonMissing):
		writeErrorCode(w, http.StatusNotFound, "addon_not_found", err.Error())
	case errors.Is(err, errAddonConflict), errors.Is(err, errAddonDisabled), errors.Is(err, errAddonLimit):
		writeErrorCode(w, http.StatusConflict, "addon_conflict", err.Error())
	case errors.Is(err, errAddonInput):
		writeErrorCode(w, http.StatusBadRequest, "addon_invalid", err.Error())
	case errors.Is(err, errAddonRepoFetch):
		writeErrorCode(w, http.StatusBadGateway, "addon_repo_unavailable", err.Error())
	default:
		slog.Warn("add-on management action failed", "error", err)
		writeErrorCode(w, http.StatusServiceUnavailable, "addon_operation_failed", "the add-on operation failed")
	}
}

func (server *Server) handleAddonManager(w http.ResponseWriter, r *http.Request) {
	manager := server.addonManager(w)
	if manager == nil {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, manager.snapshot())
}

func (server *Server) handlePutAddonRepository(w http.ResponseWriter, r *http.Request) {
	manager := server.addonManager(w)
	if manager == nil {
		return
	}
	var body struct {
		Name string `json:"name"`
		URL  string `json:"url"`
	}
	if !readAddonInput(w, r, &body) {
		return
	}
	repository, err := manager.readRepository(r.Context(), strings.TrimSpace(body.Name), body.URL)
	if err == nil {
		err = manager.putRepository(repository)
	}
	if err != nil {
		respondAddonManagerError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, repository)
}

func (server *Server) handleRemoveAddonRepository(w http.ResponseWriter, r *http.Request) {
	manager := server.addonManager(w)
	if manager == nil {
		return
	}
	if err := manager.removeRepository(r.PathValue("repo")); err != nil {
		respondAddonManagerError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, nil)
}

func (server *Server) handleInstallAddon(w http.ResponseWriter, r *http.Request) {
	manager := server.addonManager(w)
	if manager == nil {
		return
	}
	var request addonInstallRequest
	if !readAddonInput(w, r, &request) {
		return
	}
	if !validAddonID(request.ID) {
		respondAddonManagerError(w, errAddonInput)
		return
	}
	if server.addons.origins[request.ID] != "" {
		respondAddonManagerError(w, errAddonConflict)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	if err := manager.install(ctx, request); err != nil {
		respondAddonManagerError(w, err)
		return
	}
	if !server.addons.awaitAddon(ctx, request.ID) {
		writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "add-on is installed but its manifest is unavailable or incompatible")
		return
	}
	writeJSON(w, http.StatusCreated, server.addons.status(request.ID))
}

func (server *Server) handleRestartAddon(w http.ResponseWriter, r *http.Request) {
	server.changeManagedAddon(w, r, "restart")
}

func (server *Server) handleRemoveAddon(w http.ResponseWriter, r *http.Request) {
	server.changeManagedAddon(w, r, "remove")
}

func (server *Server) changeManagedAddon(w http.ResponseWriter, r *http.Request, action string) {
	manager := server.addonManager(w)
	if manager == nil {
		return
	}
	id := r.PathValue("id")
	if server.addons.origins[id] != "" {
		respondAddonManagerError(w, errAddonMissing)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	if err := manager.change(ctx, id, action); err != nil {
		respondAddonManagerError(w, err)
		return
	}
	if action == "restart" && !server.addons.awaitAddon(ctx, id) {
		writeErrorCode(w, http.StatusBadGateway, "addon_unavailable", "add-on restarted but its manifest is unavailable or incompatible")
		return
	}
	writeJSON(w, http.StatusOK, nil)
}
