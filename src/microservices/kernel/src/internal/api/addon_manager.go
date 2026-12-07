package api

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/distribution/reference"

	"gameflex/storage"
)

type addonRuntime interface {
	Origin(id string) string
	Resolve(ctx context.Context, image string) (string, error)
	Start(ctx context.Context, id, imageID string) error
	Stop(ctx context.Context, id string) error
	Restart(ctx context.Context, id, imageID string) error
	WaitReady(ctx context.Context, id string) error
	Remove(ctx context.Context, id string) error
	Status(ctx context.Context, id string) string
}

type addonRelease struct {
	Version    string `json:"version"`
	Image      string `json:"image"`
	APIVersion int    `json:"apiVersion"`
}

type addonPackage struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Description string         `json:"description,omitempty"`
	Versions    []addonRelease `json:"versions"`
}

type addonRepository struct {
	ID       string         `json:"id"`
	Name     string         `json:"name"`
	URL      string         `json:"url"`
	Packages []addonPackage `json:"packages"`
}

type addonInstallation struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Version string `json:"version"`
	Image   string `json:"image"`
	ImageID string `json:"imageId"`
	Enabled bool   `json:"enabled"`
}

type addonManagerState struct {
	Repositories map[string]addonRepository   `json:"repositories"`
	Installed    map[string]addonInstallation `json:"installed"`
}

type addonManager struct {
	path    string
	runtime addonRuntime
	client  *http.Client
	// Serialize mutations and recovery without holding the snapshot lock during Docker calls.
	actions sync.Mutex
	mu      sync.RWMutex
	state   addonManagerState
}

var (
	errAddonMissing   = errors.New("add-on, repository or release not found")
	errAddonConflict  = errors.New("add-on already installed or registered")
	errAddonDisabled  = errors.New("enable this add-on before restarting it")
	errAddonInput     = errors.New("invalid or incompatible add-on package or repository")
	errAddonLimit     = errors.New("too many add-ons or repositories")
	errAddonRepoFetch = errors.New("could not load the add-on repository")
)

func openAddonManager(root string, runtime addonRuntime) *addonManager {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.DialContext = dialAddonRepository
	managed := &addonManager{
		path:    filepath.Join(root, "databases", "addon-manager.json"),
		runtime: runtime,
		client: &http.Client{
			Transport: transport,
			Timeout:   10 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		state: addonManagerState{Repositories: map[string]addonRepository{}, Installed: map[string]addonInstallation{}},
	}
	var persisted addonManagerState
	raw, err := os.ReadFile(managed.path)
	if errors.Is(err, os.ErrNotExist) {
		return managed
	}
	if err != nil || json.Unmarshal(raw, &persisted) != nil {
		slog.Error("add-on manager settings unreadable", "path", managed.path)
		return nil
	}
	if persisted.Repositories != nil {
		managed.state.Repositories = persisted.Repositories
	}
	if persisted.Installed != nil {
		managed.state.Installed = persisted.Installed
	}
	return managed
}

func (manager *addonManager) snapshot() addonManagerState {
	manager.mu.RLock()
	defer manager.mu.RUnlock()
	return addonManagerState{maps.Clone(manager.state.Repositories), maps.Clone(manager.state.Installed)}
}

func (manager *addonManager) installed(id string) (addonInstallation, bool) {
	manager.mu.RLock()
	defer manager.mu.RUnlock()
	item, ok := manager.state.Installed[id]
	return item, ok
}

func (manager *addonManager) save(next addonManagerState) error {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	if err := writeAddonSettings(manager.path, next); err != nil {
		return err
	}
	manager.state = next
	return nil
}

func writeAddonSettings(path string, value any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(path), ".addons-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	err = json.NewEncoder(file).Encode(value)
	if err := errors.Join(err, file.Close()); err != nil {
		return err
	}
	if err := os.Rename(file.Name(), path); err != nil {
		return err
	}
	storage.AdoptParentOwner(path)
	return nil
}

func publicAddonAddress(address netip.Addr) bool {
	address = address.Unmap()
	return address.IsGlobalUnicast() && !address.IsPrivate() &&
		!netip.MustParsePrefix("100.64.0.0/10").Contains(address) &&
		!netip.MustParsePrefix("198.18.0.0/15").Contains(address) &&
		!netip.MustParsePrefix("192.0.0.0/24").Contains(address) &&
		!netip.MustParsePrefix("2002::/16").Contains(address) &&
		!netip.MustParsePrefix("64:ff9b::/96").Contains(address)
}

func dialAddonRepository(ctx context.Context, network, destination string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(destination)
	if err != nil {
		return nil, err
	}
	addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	dialer := net.Dialer{Timeout: 4 * time.Second}
	for _, address := range addresses {
		if !publicAddonAddress(address) {
			continue
		}
		connection, err := dialer.DialContext(ctx, network, net.JoinHostPort(address.String(), port))
		if err == nil {
			return connection, nil
		}
	}
	return nil, errAddonRepoFetch
}

func addonRepositoryURL(value string) (*url.URL, error) {
	target, err := url.Parse(strings.TrimSpace(value))
	if err != nil || target.Scheme != "https" || target.Hostname() == "" || target.User != nil ||
		target.Fragment != "" || target.Opaque != "" || target.Port() != "" && target.Port() != "443" ||
		target.RawQuery != "" || target.ForceQuery || len(value) > 1024 {
		return nil, errAddonInput
	}
	return target, nil
}

func addonImage(value string) (string, error) {
	if len(value) > 255 {
		return "", errAddonInput
	}
	named, err := reference.ParseNormalizedNamed(strings.TrimSpace(value))
	if err != nil || (reference.Domain(named) != "docker.io" && reference.Domain(named) != "ghcr.io") {
		return "", errAddonInput
	}
	tag, tagged := named.(reference.Tagged)
	_, pinned := named.(reference.Digested)
	if !pinned && (!tagged || tag.Tag() == "latest") {
		return "", errAddonInput
	}
	return named.String(), nil
}

func (manager *addonManager) readRepository(ctx context.Context, name, address string) (addonRepository, error) {
	target, err := addonRepositoryURL(address)
	if err != nil || !addonText(name, 96) {
		return addonRepository{}, errAddonInput
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return addonRepository{}, errAddonInput
	}
	request.Header.Set("Accept", "application/json")
	response, err := manager.client.Do(request)
	if err != nil {
		return addonRepository{}, errAddonRepoFetch
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return addonRepository{}, errAddonRepoFetch
	}
	const limit = 256 << 10
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || len(raw) > limit {
		return addonRepository{}, errAddonRepoFetch
	}
	var document struct {
		APIVersion int            `json:"apiVersion"`
		Addons     []addonPackage `json:"addons"`
	}
	if json.Unmarshal(raw, &document) != nil || document.APIVersion != addonAPIVersion || len(document.Addons) > 50 {
		return addonRepository{}, errAddonInput
	}
	seen := map[string]bool{}
	for _, entry := range document.Addons {
		if !validAddonID(entry.ID) || seen[entry.ID] || !addonText(entry.Name, 96) ||
			len(entry.Description) > 2000 || len(entry.Versions) == 0 || len(entry.Versions) > 8 {
			return addonRepository{}, errAddonInput
		}
		seen[entry.ID] = true
		versions := map[string]bool{}
		for _, release := range entry.Versions {
			if _, err := addonImage(release.Image); err != nil || release.APIVersion < 1 ||
				!addonText(release.Version, 40) || versions[release.Version] {
				return addonRepository{}, errAddonInput
			}
			versions[release.Version] = true
		}
	}
	sum := sha256.Sum256([]byte(target.String()))
	return addonRepository{
		ID: fmt.Sprintf("repo-%x", sum[:8]), Name: name, URL: target.String(), Packages: document.Addons,
	}, nil
}

func (manager *addonManager) putRepository(repo addonRepository) error {
	manager.actions.Lock()
	defer manager.actions.Unlock()
	next := manager.snapshot()
	if _, exists := next.Repositories[repo.ID]; !exists && len(next.Repositories) >= 16 {
		return errAddonLimit
	}
	next.Repositories[repo.ID] = repo
	return manager.save(next)
}

func (manager *addonManager) removeRepository(id string) error {
	manager.actions.Lock()
	defer manager.actions.Unlock()
	next := manager.snapshot()
	if _, ok := next.Repositories[id]; !ok {
		return errAddonMissing
	}
	delete(next.Repositories, id)
	return manager.save(next)
}

type addonInstallRequest struct {
	ID         string `json:"id"`
	Repository string `json:"repository"`
	Version    string `json:"version"`
	Image      string `json:"image"`
}

func (state addonManagerState) release(request addonInstallRequest) (addonPackage, addonRelease, error) {
	if request.Repository == "" {
		if request.Version != "" {
			return addonPackage{}, addonRelease{}, errAddonInput
		}
		return addonPackage{ID: request.ID, Name: request.ID}, addonRelease{Image: request.Image, APIVersion: addonAPIVersion}, nil
	}
	if request.Image != "" {
		return addonPackage{}, addonRelease{}, errAddonInput
	}
	for _, entry := range state.Repositories[request.Repository].Packages {
		if entry.ID != request.ID {
			continue
		}
		for _, release := range entry.Versions {
			if release.Version == request.Version {
				return entry, release, nil
			}
		}
	}
	return addonPackage{}, addonRelease{}, errAddonMissing
}

func (manager *addonManager) install(ctx context.Context, request addonInstallRequest) error {
	manager.actions.Lock()
	defer manager.actions.Unlock()
	next := manager.snapshot()
	if _, exists := next.Installed[request.ID]; exists {
		return errAddonConflict
	}
	if len(next.Installed) >= 16 {
		return errAddonLimit
	}
	entry, release, err := next.release(request)
	if err != nil {
		return err
	}
	normalized, err := addonImage(release.Image)
	if err != nil || release.APIVersion != addonAPIVersion {
		return errAddonInput
	}
	imageID, err := manager.runtime.Resolve(ctx, normalized)
	if err != nil {
		return err
	}
	item := addonInstallation{
		ID: entry.ID, Name: entry.Name, Version: release.Version, Image: normalized, ImageID: imageID, Enabled: true,
	}
	next.Installed[item.ID] = item
	if err := manager.save(next); err != nil {
		return err
	}
	return manager.runtime.Start(ctx, item.ID, item.ImageID)
}

func (manager *addonManager) change(ctx context.Context, id, operation string) error {
	manager.actions.Lock()
	defer manager.actions.Unlock()
	next := manager.snapshot()
	item, ok := next.Installed[id]
	if !ok {
		return errAddonMissing
	}
	if operation == "restart" {
		if !item.Enabled {
			return errAddonDisabled
		}
		return manager.runtime.Restart(ctx, id, item.ImageID)
	}
	enabled := operation == "enable"
	if item.Enabled != enabled {
		item.Enabled = enabled
		next.Installed[id] = item
		if err := manager.save(next); err != nil {
			return err
		}
	}
	switch operation {
	case "enable":
		return manager.runtime.Start(ctx, id, item.ImageID)
	case "disable":
		return manager.runtime.Stop(ctx, id)
	case "remove":
		if err := manager.runtime.Remove(ctx, id); err != nil {
			return err
		}
		// save takes ownership of next. Clone before modifying it again.
		next.Installed = maps.Clone(next.Installed)
		delete(next.Installed, id)
		return manager.save(next)
	}
	return errAddonInput
}

func (manager *addonManager) reconcile() {
	manager.actions.Lock()
	defer manager.actions.Unlock()
	installed := manager.snapshot().Installed
	for _, id := range slices.Sorted(maps.Keys(installed)) {
		item := installed[id]
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		var err error
		if item.Enabled {
			err = manager.runtime.Start(ctx, id, item.ImageID)
		} else {
			err = manager.runtime.Stop(ctx, id)
		}
		cancel()
		if err != nil {
			slog.Warn("add-on could not be reconciled", "id", id, "error", err)
		}
	}
}
