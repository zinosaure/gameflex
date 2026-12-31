package retrogaming

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gorilla/websocket"
)

// ownerPage — une partie et la page de son propriétaire : ce que la première envoie, la seconde le lit.
func ownerPage(t *testing.T) (*emulationSession, func() streamMessage) {
	t.Helper()
	session := newTestSession()
	opened := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			t.Error(err)
		}
		session.ws = ws
		close(opened)
	}))
	t.Cleanup(server.Close)
	page, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { page.Close() })
	<-opened

	return session, func() streamMessage {
		t.Helper()
		var message streamMessage
		if err := page.ReadJSON(&message); err != nil {
			t.Fatal(err)
		}

		return message
	}
}

// UN REFUS PORTE SON CODE (`#1028`) : la page le dit dans sa langue. Le texte partait tel quel au joueur, avec un chemin du
// serveur.
func TestAnEmptySlotIsRefusedWithItsCode(t *testing.T) {
	session, read := ownerPage(t)
	session.username, session.consoleID, session.reference = "alice", "snes", "jeu"
	session.handleLoadState(t.TempDir(), 3)
	if message := read(); message.Type != "error" || message.Code != "save_not_found" {
		t.Errorf("reçu %+v", message)
	}
	session.handleSaveState(t.TempDir(), 99)
	if message := read(); message.Type != "error" || message.Code != "bad_request" {
		t.Errorf("reçu %+v", message)
	}
}

// LA SAUVEGARDE DU JEU QUI NE S'ÉCRIT PAS SE DIT AU JOUEUR, une fois, et le moteur l'apprend pour la redemander ; l'ancienne
// reste entière.
func TestARefusedCartridgeSaveIsTold(t *testing.T) {
	session, read := ownerPage(t)
	root := t.TempDir()
	session.savesRoot, session.username, session.consoleID, session.reference = root, "alice", "snes", "jeu"
	if err := session.writeSaveRAM([]byte("un"), "périodique"); err != nil {
		t.Fatal(err)
	}
	path := sramFilePath(root, "alice", "snes", "jeu")
	if content, err := os.ReadFile(path); err != nil || string(content) != "un" {
		t.Fatalf("écrite : %q, %v", content, err)
	}

	// Un fichier à la place du dossier : rien ne s'y écrit.
	session.consoleID = "gba"
	if err := os.WriteFile(filepath.Join(root, "alice", "sram", "gba"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := session.writeSaveRAM([]byte("deux"), "périodique"); err == nil {
			t.Fatal("une écriture impossible passe pour faite")
		}
	}
	session.sendMessage(streamMessage{Type: "fin"})
	if first, next := read(), read(); first.Type != "saverefused" || first.Code != "" || next.Type != "fin" {
		t.Errorf("reçu %+v, puis %+v", first, next)
	}
}
