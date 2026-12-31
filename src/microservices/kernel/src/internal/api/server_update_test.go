package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"gameflex/kernel/internal/config"
)

func TestALaterVersionIsComparedByItsNumbers(t *testing.T) {
	for _, c := range []struct {
		latest, current string
		later           bool
	}{
		{"1.0.1", "1.0.0", true}, {"0.24.10", "0.24.9", true}, {"1.0.0", "0.24.2", true}, {"v1.2.0", "1.1.9", true},
		{"1.0.0", "1.0.0", false}, {"0.24.1", "1.0.0", false}, {"", "1.0.0", false}, {"1.0.1", "dev", false}, {"1.0", "0.9.0", false},
	} {
		if got := laterVersion(c.latest, c.current); got != c.later {
			t.Errorf("%q après %q : %v", c.latest, c.current, got)
		}
	}
}

// UNE NOUVELLE VERSION SE DIT (`#1041`) : lue une fois par jour, jamais quand l'interrupteur est éteint ni sur un serveur de
// développement ; une fiche illisible ne se redemande qu'une heure plus tard.
func TestTheServerSaysThatANewVersionExists(t *testing.T) {
	var asked atomic.Int32
	published, status := "1.0.1", http.StatusOK
	releases := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked.Add(1)
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]string{"version": published})
	}))
	defer releases.Close()
	t.Setenv("GAMEFLEX_UPDATE_URL", releases.URL+"/")
	t.Setenv("GAMEFLEX_VERSION", "1.0.0")
	t.Cleanup(func() { config.ApplyLive(config.DefaultLive()) })
	config.ApplyLive(config.DefaultLive())
	server := &Server{}
	read := func() (answer serverUpdate) {
		t.Helper()
		recorder := httptest.NewRecorder()
		server.handleServerUpdate(recorder, httptest.NewRequest(http.MethodGet, "/storage/server-update", nil))
		var body struct {
			Data serverUpdate `json:"data"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}

		return body.Data
	}

	for range 3 {
		if answer := read(); answer != (serverUpdate{Version: "1.0.0", Latest: "1.0.1", Newer: true}) {
			t.Fatalf("une version plus récente : %+v", answer)
		}
	}
	if asked.Load() != 1 {
		t.Errorf("%d lectures de la fiche, attendu une par jour", asked.Load())
	}

	// Le lendemain, la fiche ne répond plus : la dernière lue reste, et l'on ne redemande pas aussitôt.
	status, server.published.next = http.StatusBadGateway, time.Now().Add(-time.Minute)
	if answer := read(); answer.Latest != "1.0.1" || read().Latest != "1.0.1" || asked.Load() != 2 {
		t.Errorf("une fiche illisible : %+v, %d lectures", answer, asked.Load())
	}

	// Éteint, ou un serveur de développement : rien ne se demande.
	status, server.published = http.StatusOK, publishedVersion{}
	live := config.DefaultLive()
	live.UpdateCheck = false
	config.ApplyLive(live)
	if answer := read(); answer.Latest != "" || answer.Newer {
		t.Errorf("éteint : %+v", answer)
	}
	config.ApplyLive(config.DefaultLive())
	server.config.Staging = true
	if answer := read(); answer.Latest != "" || asked.Load() != 2 {
		t.Errorf("un serveur de développement : %+v, %d lectures", answer, asked.Load())
	}
}
