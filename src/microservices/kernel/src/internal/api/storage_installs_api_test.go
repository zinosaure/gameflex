package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/docker"
	"gameflex/storage"
	"gameflex/storage/installs"
	"github.com/go-chi/chi/v5"
)

// installsRouter — les routes des installations, montées comme le kernel les monte.
func installsRouter(server *Server) http.Handler {
	router := chi.NewRouter()
	router.Get("/storage/installs/{consoleId}", server.handleStorageInstalls)
	router.Delete("/storage/installs/{consoleId}", server.handleStorageInstallsDelete)
	router.Get("/storage/installs/pc/pending", server.handleStoragePendingInstalls)
	router.Get("/storage/installs/pc/places", server.handleStorageInstallsPlaces)
	router.Get("/storage/installs/pc/programs", server.handlePCPrograms)
	router.Post("/storage/installs/pc/portable", server.handlePCPortable)
	router.Post("/storage/installs/pc/confirm", server.handlePCConfirmInstall)
	router.Post("/storage/installs/pc/move", server.handlePCMove)

	return router
}

type installsAnswer struct {
	ConsoleID string         `json:"consoleId"`
	SizeBytes int64          `json:"sizeBytes"`
	Entries   []installEntry `json:"entries"`
}

func listInstalls(t *testing.T, router http.Handler, consoleID string) installsAnswer {
	t.Helper()
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/storage/installs/"+consoleID, nil))
	var envelope struct {
		Data installsAnswer `json:"data"`
	}
	if recorder.Code != http.StatusOK || json.Unmarshal(recorder.Body.Bytes(), &envelope) != nil {
		t.Fatalf("liste %s : %d %s", consoleID, recorder.Code, recorder.Body.String())
	}

	return envelope.Data
}

func deleteInstall(router http.Handler, consoleID, name string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodDelete, "/storage/installs/"+consoleID+"?name="+name, nil))

	return recorder
}

func writeSized(t *testing.T, path string, size int) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, make([]byte, size), 0o644); err != nil {
		t.Fatal(err)
	}
}

// LES INSTALLATIONS PC (chantier 99) : un préfixe par jeu, « installé » quand son installateur a fini, à la référence
// de sa source ; une installation se désinstalle par son nom, et un nom hors de la liste est refusé. Une console sans
// installations n'a pas de route.
func TestThePCInstallationsAreListedAndUninstalled(t *testing.T) {
	root := t.TempDir()
	router := installsRouter(&Server{storageRoot: root})
	writeSized(t, installs.InstalledDir(root, "pc", "Final Fantasy XVI", "drive_c", "ffxvi.exe"), 40)
	writeSized(t, installs.InstalledDir(root, "pc", "Final Fantasy XVI", docker.PCInstalledFile), 0)
	if err := os.WriteFile(installs.InstalledDir(root, "pc", "Final Fantasy XVI", docker.PCSourceFile), []byte("Final Fantasy XVI\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	writeSized(t, installs.InstalledDir(root, "pc", "Godot", "system.reg"), 2)

	answer := listInstalls(t, router, "pc")
	if answer.SizeBytes != 60 || len(answer.Entries) != 2 {
		t.Fatalf("pc : %+v", answer)
	}
	ffxvi, godot := answer.Entries[0], answer.Entries[1]
	if ffxvi.Kind != installKindGame || ffxvi.Reference != storage.RomID("pc", "Final Fantasy XVI") || ffxvi.SizeBytes != 58 {
		t.Fatalf("FF XVI : %+v", ffxvi)
	}
	if godot.Kind != installKindPrefix || godot.Reference != "" {
		t.Fatalf("un préfixe sans installateur ni source : %+v", godot)
	}

	if recorder := deleteInstall(router, "pc", "../cache"); recorder.Code != http.StatusNotFound {
		t.Fatalf("un nom hors des installations : %d, attendu 404", recorder.Code)
	}
	if recorder := deleteInstall(router, "pc", "Godot"); recorder.Code != http.StatusOK {
		t.Fatalf("désinstaller Godot : %d %s", recorder.Code, recorder.Body.String())
	}
	if _, err := os.Stat(installs.InstalledDir(root, "pc", "Godot")); !os.IsNotExist(err) {
		t.Fatal("Godot est resté installé")
	}
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/storage/installs/ps3", nil))
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("la PS3 n'a pas d'installations : %d", recorder.Code)
	}
}

// UN JEU STEAM SE DÉSINSTALLE DANS STEAM MÊME (le porteur, 2026-12-06 : « Il faut aussi enlever le lien
// Installations dans settings> consoles > steam ») : ni la liste ni la désinstallation ne servent une boutique, et
// son jeu reste installé.
func TestASteamGameIsNeitherListedNorUninstalledHere(t *testing.T) {
	root := t.TempDir()
	router := installsRouter(&Server{storageRoot: root})
	library := catalog.SteamLibrary(docker.SteamHome(root))
	manifest := filepath.Join(library, "appmanifest_620.acf")
	writeSized(t, manifest, 10)
	writeSized(t, filepath.Join(library, "common", "Portal 2", "portal2.exe"), 30)

	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/storage/installs/steam", nil))
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("la liste de Steam : %d, attendu 404", recorder.Code)
	}
	if recorder := deleteInstall(router, "steam", "appmanifest_620.acf"); recorder.Code != http.StatusNotFound {
		t.Fatalf("désinstaller un jeu Steam : %d, attendu 404", recorder.Code)
	}
	if _, err := os.Stat(manifest); err != nil {
		t.Fatal("le jeu Steam a été désinstallé")
	}
}
