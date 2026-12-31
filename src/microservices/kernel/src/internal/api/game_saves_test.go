package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gameflex/kernel/internal/auth"
	"gameflex/storage/saves"
)

// CE QU'UN JEU RÉTRO A SAUVEGARDÉ LUI-MÊME SE LIT AVEC LES AUTRES SAUVEGARDES (`#1012`), pour le compte du jeton et pour lui seul : la pile
// d'une cartouche sous la référence de son jeu, une carte mémoire qu'une partie a dite être celle du sien ; ni une pile neuve, ni une
// copie dans le principal.
func TestAGamesOwnSaveIsListedForTheTokensAccount(t *testing.T) {
	server, root := savesTestServer(t)
	handler := auth.Middleware(server.config.JWTSecret, server.handleStreamexSaves)
	write := func(path string, content []byte) {
		t.Helper()
		full := filepath.Join(root, "saves", path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, content, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("gino/sram/nes/metroid-ref.srm", []byte("partie"))
	write("gino/sram/nes/neuve-ref.srm", make([]byte, 8192))
	write("gino/cores/flycast/MK-51058.A1.bin", []byte("carte"))
	write("gino/sources/local/sram/nes/kirby-ref.srm", []byte("copie"))
	if err := saves.NameWritten(filepath.Join(root, "saves", "gino"), "dreamcast", time.Now().Add(-time.Hour), saves.KnownGame{Title: "Shenmue", ID: "shenmue-ref"}); err != nil {
		t.Fatal(err)
	}
	listed := func(user, query string) string {
		t.Helper()
		answer := savesRequest(t, handler, http.MethodGet, "/api/v1/saves/streamex"+query, testToken(t, auth.Claims{Username: user}), nil)
		// L'enveloppe du kernel : `{success, data}` (writeJSON).
		var envelope struct {
			Data struct {
				Games []saves.Game `json:"games"`
			} `json:"data"`
		}
		if answer.Code != http.StatusOK || json.Unmarshal(answer.Body.Bytes(), &envelope) != nil {
			t.Fatalf("%s : %d %s", user, answer.Code, answer.Body.String())
		}
		names := []string{}
		for _, game := range envelope.Data.Games {
			names = append(names, game.Console+"/"+game.ID+" de "+game.Reference+" ("+game.Title+")")
		}

		return strings.Join(names, ", ")
	}

	for _, test := range []struct{ user, query, want string }{
		{"gino", "", "dreamcast/MK-51058 de shenmue-ref (Shenmue), nes/metroid-ref de metroid-ref ()"},
		{"gino", "?source=local", "nes/kirby-ref de kirby-ref ()"},
		{"alice", "", ""},
	} {
		if got := listed(test.user, test.query); got != test.want {
			t.Errorf("%s%s : %q, attendu %q", test.user, test.query, got, test.want)
		}
	}
}

// UN ÉTAT REÇU D'UN AMI se range entier dans la copie ; un envoi vide ne remplace pas ce qui y est (`#1028`).
func TestAReceivedStateIsKeptWhole(t *testing.T) {
	server, root := savesTestServer(t)
	handler := auth.Middleware(server.config.JWTSecret, server.handleRetroSaveFileUpload)
	landed := filepath.Join(root, "saves", "gino", "sources", "salon", "states", "nes", "metroid-ref_slot2.state")
	for _, sent := range []struct {
		body string
		code int
	}{{"un état", http.StatusOK}, {"", http.StatusBadRequest}, {"le suivant", http.StatusOK}} {
		before, _ := os.ReadFile(landed)
		answer := savesRequest(t, handler, http.MethodPost, "/api/v1/retrogaming/savestate/file?consoleId=nes&reference=metroid-ref&slot=2&source=salon",
			testToken(t, auth.Claims{Username: "gino"}), []byte(sent.body))
		want := sent.body
		if want == "" {
			want = string(before)
		}
		if answer.Code != sent.code || fileText(t, landed) != want {
			t.Fatalf("envoi de %q : %d %s, l'état devenu %q", sent.body, answer.Code, answer.Body.String(), fileText(t, landed))
		}
	}
	if entries, err := os.ReadDir(filepath.Dir(landed)); err != nil || len(entries) != 1 {
		t.Fatalf("le dossier porte %v (%v)", entries, err)
	}
}
