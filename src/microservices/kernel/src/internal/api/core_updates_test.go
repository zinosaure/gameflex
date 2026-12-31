package api

// METTRE À JOUR LES ÉMULATEURS RÉTRO (`#1069`), contre une fausse source officielle : son index, ses archives datées, une qu'elle ne sert pas.

import (
	"debug/elf"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gameflex/kernel/internal/retro_files"
	"gameflex/libretro/nightly"
)

// nightlySource — elle publie tout ce que `files` range le 30 décembre 2026, et refuse les archives de `refused`.
func nightlySource(t *testing.T, files []string, refused string) {
	t.Helper()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/.index-extended") {
			for _, file := range files {
				_, _ = w.Write([]byte("2026-12-30 0 " + file + ".zip\n"))
			}

			return
		}
		name := strings.TrimSuffix(filepath.Base(r.URL.Path), ".zip")
		if name == refused {
			http.Error(w, "coupé", http.StatusServiceUnavailable)

			return
		}
		content := []byte("\x7fELF bibliothèque linux")
		if strings.Contains(name, "_android") {
			content = elfHeader(elf.EM_AARCH64)
		}
		w.Header().Set("Last-Modified", "Wed, 30 Dec 2026 09:20:26 GMT")
		_, _ = w.Write(zipOf(t, name, content))
	}))
	t.Cleanup(source.Close)
	linux, android := coreBuildbotBase, coreAndroidBuildbotBase
	coreBuildbotBase, coreAndroidBuildbotBase = source.URL+"/linux/", source.URL+"/android/"
	t.Cleanup(func() { coreBuildbotBase, coreAndroidBuildbotBase = linux, android })
}

func putCore(t *testing.T, cores, consoleID, file, date string) string {
	t.Helper()
	path := filepath.Join(cores, consoleID, file)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("ancien"), 0o644); err != nil {
		t.Fatal(err)
	}
	day, _ := time.Parse(time.DateOnly, date)
	if err := os.Chtimes(path, day, day); err != nil {
		t.Fatal(err)
	}

	return path
}

func askCores(t *testing.T, handler http.HandlerFunc, method, target, body string) (int, map[string]any) {
	t.Helper()
	recorder := httptest.NewRecorder()
	handler(recorder, httptest.NewRequest(method, target, strings.NewReader(body)))
	var envelope struct {
		Data      map[string]any `json:"data"`
		ErrorCode string         `json:"errorCode"`
	}
	_ = json.Unmarshal(recorder.Body.Bytes(), &envelope)
	if envelope.Data == nil {
		envelope.Data = map[string]any{"errorCode": envelope.ErrorCode}
	}

	return recorder.Code, envelope.Data
}

func TestRetroEmulatorsUpdateAndKeepThePreviousVersion(t *testing.T) {
	nes, android := retro_files.CoreFileName("fceumm"), retro_files.AndroidCoreFileName("fceumm")
	gba, snes := retro_files.CoreFileName("mgba"), retro_files.CoreFileName("snes9x")
	nightlySource(t, []string{nes, android, gba, snes}, gba)
	server, cores := coresServer(t)
	linuxFile := putCore(t, cores, "nes", nes, "2026-10-15")
	androidFile := putCore(t, cores, "nes", android, "2026-12-30")
	gbaFile := putCore(t, cores, "gba", gba, "2026-10-15")
	putCore(t, cores, "snes", snes, "2026-12-31")

	states := func(query string) map[string]any {
		t.Helper()
		status, answer := askCores(t, server.handleCoreUpdates, http.MethodGet, "/storage/cores/updates"+query, "")
		if status != http.StatusOK || answer["sourceReached"] != true {
			t.Fatalf("où en sont-ils : %d %v", status, answer)
		}
		found := map[string]any{}
		for _, entry := range answer["cores"].([]any) {
			state := entry.(map[string]any)
			found[state["consoleId"].(string)] = state["latest"].(string) + "|" + state["previous"].(string)
		}

		return found
	}
	if got := states(""); len(got) != 3 || got["nes"] != "2026-12-30|" || got["gba"] != "2026-12-30|" || got["snes"] != "|" {
		t.Fatalf("avant : %v", got)
	}
	if got := states("?consoleId=nes"); len(got) != 1 {
		t.Fatalf("d'une console : %v", got)
	}

	// Tous : celui qui passe, celui qui échoue, chacun dit.
	status, answer := askCores(t, server.handleCoresUpdate, http.MethodPost, "/", `{"cores":[{"consoleId":"gba","core":"mgba"},{"consoleId":"nes","core":"fceumm"}]}`)
	if updated, failed := answer["updated"].([]any), answer["failed"].([]any); status != http.StatusOK || len(updated) != 1 || updated[0].(map[string]any)["core"] != "fceumm" ||
		len(failed) != 1 || failed[0].(map[string]any)["core"] != "mgba" || failed[0].(map[string]any)["code"] != "download_failed" {
		t.Fatalf("tout mettre à jour : %d %v", status, answer)
	}
	if nightly.Version(linuxFile) != "2026-12-30" || nightly.Previous(linuxFile) != "2026-10-15" || nightly.Previous(androidFile) != "" {
		t.Errorf("la version Linux est du %s, celle d'avant du %s ; la version Android a une version d'avant : %q",
			nightly.Version(linuxFile), nightly.Previous(linuxFile), nightly.Previous(androidFile))
	}
	if nightly.Version(gbaFile) != "2026-10-15" || nightly.Previous(gbaFile) != "" {
		t.Error("celui qui a échoué a bougé")
	}
	if got := states(""); got["nes"] != "|2026-10-15" || got["gba"] != "2026-12-30|" {
		t.Errorf("après : %v", got)
	}

	// Un seul, en échec : sa raison est la réponse. Un émulateur qui n'est pas là, de même.
	if status, answer := askCores(t, server.handleCoresUpdate, http.MethodPost, "/", `{"cores":[{"consoleId":"gba","core":"mgba"}]}`); status != http.StatusBadGateway || answer["errorCode"] != "download_failed" {
		t.Errorf("un seul, refusé : %d %v", status, answer)
	}
	if status, _ := askCores(t, server.handleCoresUpdate, http.MethodPost, "/", `{"cores":[{"consoleId":"nes","core":"nestopia"}]}`); status != http.StatusNotFound {
		t.Errorf("un émulateur absent : %d", status)
	}

	// Revenir à la version d'avant, et en repartir.
	for _, want := range []string{"2026-10-15", "2026-12-30"} {
		if status, answer := askCores(t, server.handleCorePrevious, http.MethodPost, "/", `{"consoleId":"nes","core":"fceumm"}`); status != http.StatusOK {
			t.Fatalf("revenir : %d %v", status, answer)
		}
		if got := nightly.Version(linuxFile); got != want {
			t.Errorf("revenu à la version du %s, attendu %s", got, want)
		}
	}
	if status, answer := askCores(t, server.handleCorePrevious, http.MethodPost, "/", `{"consoleId":"gba","core":"mgba"}`); status != http.StatusNotFound || answer["errorCode"] != "not_found" {
		t.Errorf("sans version d'avant : %d %v", status, answer)
	}

	// Supprimé, il emporte sa version d'avant.
	recorder := httptest.NewRecorder()
	server.handleStorageCoreDelete(recorder, httptest.NewRequest(http.MethodDelete, "/storage/cores?consoleId=nes&core=fceumm", nil))
	if left, _ := os.ReadDir(filepath.Join(cores, "nes")); recorder.Code != http.StatusOK || len(left) != 0 {
		t.Errorf("supprimé : %d, il reste %d fichier(s)", recorder.Code, len(left))
	}
}
