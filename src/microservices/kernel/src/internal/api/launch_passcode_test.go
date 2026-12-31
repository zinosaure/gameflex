package api

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/gorilla/websocket"

	sharedauth "gameflex/auth"
	"gameflex/facade"
	"gameflex/kernel/internal/config"
)

// protectedConsole — la partie d'une console dont le code est « 4821 » : elle dit ce qu'elle en pense, et retient ce qu'on
// lui donne.
func protectedConsole(t *testing.T, given *[]string) (port int) {
	t.Helper()
	child := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/internal/remoteplay/passcode" || r.Header.Get("X-Internal-Secret") != sharedauth.SessionSecret("secret-de-test", "id_ps5") {
			t.Errorf("appel inattendu : %s", r.URL.Path)
		}
		var body struct {
			Passcode string `json:"passcode"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		*given = append(*given, body.Passcode)
		status := "refused"
		if body.Passcode == "4821" {
			status = "connected"
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": map[string]any{"status": status}})
	}))
	t.Cleanup(child.Close)
	_, rawPort, _ := net.SplitHostPort(child.Listener.Addr().String())
	port, _ = strconv.Atoi(rawPort)

	return port
}

// passcodePage — une page qui lance, et le lancement qui lui demande le code : `outcome` rend ce qu'il en est.
func passcodePage(t *testing.T, port int, exited <-chan struct{}) (page *websocket.Conn, outcome <-chan error) {
	t.Helper()
	server := &Server{config: config.Config{PublicHost: "127.0.0.1", InternalSecret: "secret-de-test"}}
	ended := make(chan error, 1)
	httpServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		socket, err := facade.Upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		facade.Serve(socket, "gino", "jeton", facade.Router{Commands: map[string]func(*facade.Conn, facade.Request){
			"launch.answer": server.questions.AnswerCommand,
			"launch": func(conn *facade.Conn, request facade.Request) {
				defer server.questions.Open(conn, request, "lancement")()
				ended <- server.enterConsolePasscode(context.Background(), "lancement", "id_ps5", port, exited)
			},
		}})
	}))
	t.Cleanup(httpServer.Close)
	page, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(httpServer.URL, "http"), nil)
	if err != nil {
		t.Fatalf("page : %v", err)
	}
	t.Cleanup(func() { page.Close() })
	facadeTestSend(t, page, map[string]any{"type": "launch", "id": "l"})

	return page, ended
}

// asked lit la prochaine question posée à la page.
func asked(t *testing.T, page *websocket.Conn) facade.Question {
	t.Helper()
	for {
		var push facadeTestPush
		if err := page.ReadJSON(&push); err != nil {
			t.Fatalf("aucune question n'est arrivée : %v", err)
		}
		if push.Type != "progress" {
			continue
		}
		var question facade.Question
		_ = json.Unmarshal(push.Data, &question)
		if question.Type != "question" || question.Name != "console.passcode" || push.LaunchID != "lancement" {
			t.Fatalf("question : %+v", push)
		}

		return question
	}
}

func answer(t *testing.T, page *websocket.Conn, passcode string) {
	t.Helper()
	facadeTestSend(t, page, map[string]any{"type": "launch.answer", "id": "r" + passcode, "data": map[string]any{"launchId": "lancement", "answer": passcode}})
}

// LE CODE D'UNE CONSOLE PROTÉGÉE SE DEMANDE À LA PAGE QUI LANCE (`#1071`), tant que la console le refuse.
func TestTheLaunchingPageTypesTheConsolePasscode(t *testing.T) {
	var given []string
	page, outcome := passcodePage(t, protectedConsole(t, &given), nil)

	if asked(t, page).Refused {
		t.Fatal("la première question se dit déjà refusée")
	}
	answer(t, page, "0000")
	if !asked(t, page).Refused {
		t.Fatal("un mauvais code doit être refusé")
	}
	answer(t, page, "4821")
	if err := <-outcome; err != nil {
		t.Fatalf("le bon code a rendu %v", err)
	}
	if len(given) != 2 || given[0] != "0000" || given[1] != "4821" {
		t.Fatalf("la console a reçu %q", given)
	}
}

func TestTheLaunchingPageGivesUpOnThePasscode(t *testing.T) {
	var given []string
	page, outcome := passcodePage(t, protectedConsole(t, &given), nil)
	asked(t, page)
	answer(t, page, "")
	err := <-outcome
	if status, code := remoteplayRefusal(err); status != http.StatusForbidden || code != "rp_passcode_required" {
		t.Fatalf("abandon : %d %s (%v)", status, code, err)
	}
	if len(given) != 0 {
		t.Fatalf("la console a reçu %q", given)
	}
}

// La console raccroche pendant que le joueur tape : le lancement échoue, il n'attend plus.
func TestTheConsoleHangsUpBeforeItsPasscode(t *testing.T) {
	var given []string
	exited := make(chan struct{})
	page, outcome := passcodePage(t, protectedConsole(t, &given), exited)
	asked(t, page)
	close(exited)
	err := <-outcome
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("la console a raccroché, et le lancement a rendu %v", err)
	}
	if status, code := remoteplayRefusal(err); status != http.StatusBadGateway || code != "rp_failed" {
		t.Fatalf("console partie : %d %s", status, code)
	}
}
