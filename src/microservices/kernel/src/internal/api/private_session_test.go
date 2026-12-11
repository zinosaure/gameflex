package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/registry"
)

// `#838` : une partie privée (le client Steam ouvert sans jeu, l'installation d'un jeu PC — manager.privateLaunch) se
// montre à son propriétaire et aux administrateurs de ce serveur, qui peuvent s'aider entre eux ; jamais à un membre, à
// un visiteur sans jeton, aux amis de la fédération, ni à une session ouverte depuis un autre serveur. Une partie d'un
// jeu Steam, elle, se voit de tous.
func TestAPrivateSessionIsSeenOnlyByItsOwnerAndTheAdmins(t *testing.T) {
	server := &Server{pool: registry.NewPool(), mirrors: registry.NewMirrors(), config: config.Config{JWTSecret: facadeTestSecret}}
	server.pool.Register(registry.Session{ID: "client", Platform: "streamex", ConsoleID: "steam", Title: "Steam", Initiator: "gino",
		Private: true, StartedAt: time.Now(), MaxPlayers: 1, Players: []string{"gino"}})
	server.pool.Register(registry.Session{ID: "jeu", Platform: "streamex", ConsoleID: "steam", Title: "Portal 2", Reference: "620",
		Initiator: "lea", StartedAt: time.Now(), MaxPlayers: 1, Players: []string{"lea"}})

	const member = auth.RoleAdmin + 1
	owner := testToken(t, auth.Claims{Username: "gino", RoleLevel: member})
	admin := testToken(t, auth.Claims{Username: "claude", RoleLevel: auth.RoleAdmin})
	others := map[string]string{
		"un membre":                         testToken(t, auth.Claims{Username: "lea", RoleLevel: member}),
		"un visiteur sans jeton":            "",
		"un jeton invalide":                 "pas-un-jeton",
		"un administrateur d'ailleurs":      testToken(t, auth.Claims{Username: "ami", RoleLevel: auth.RoleAdmin, Fed: "autre-serveur"}),
		"root, qui ne fait que créer admin": rootTestToken(t, "root"),
	}

	ids := func(list []registry.Session) map[string]bool {
		seen := map[string]bool{}
		for _, session := range list {
			seen[session.ID] = true
		}
		return seen
	}
	for who, token := range map[string]string{"le propriétaire": owner, "un administrateur": admin} {
		if seen := ids(server.enrichSessions(server.pool.List(), server.viewerOf(token))); !seen["client"] || !seen["jeu"] {
			t.Fatalf("%s devrait voir la partie privée et la publique : %v", who, seen)
		}
	}
	for who, token := range others {
		if seen := ids(server.enrichSessions(server.pool.List(), server.viewerOf(token))); seen["client"] || !seen["jeu"] {
			t.Fatalf("%s ne devrait voir que la partie publique : %v", who, seen)
		}
	}
	for _, friend := range server.sessionsForFriends() {
		if friend.ID == "client" {
			t.Fatal("les amis de la fédération ne devraient pas voir la partie privée")
		}
	}

	call := func(handler http.HandlerFunc, path, id, token string) int {
		request := httptest.NewRequest(http.MethodGet, path, nil)
		request.SetPathValue("id", id)
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		answer := httptest.NewRecorder()
		handler(answer, request)
		return answer.Code
	}
	routes := []struct {
		name            string
		handler         http.HandlerFunc
		path            string
		allowed, denied int
	}{
		{"la route publique", server.handlePublicSession, "/api/v1/sessions/", http.StatusOK, http.StatusNotFound},
		{"la passerelle", server.handleInternalWatch, "/internal/sessions/", http.StatusNoContent, http.StatusForbidden},
	}
	for _, route := range routes {
		for who, token := range map[string]string{"le propriétaire": owner, "un administrateur": admin} {
			if code := call(route.handler, route.path+"client", "client", token); code != route.allowed {
				t.Fatalf("%s : %s devrait regarder la partie privée (%d), réponse %d", route.name, who, route.allowed, code)
			}
		}
		for who, token := range others {
			if code := call(route.handler, route.path+"client", "client", token); code != route.denied {
				t.Fatalf("%s : %s ne devrait pas regarder la partie privée (%d), réponse %d", route.name, who, route.denied, code)
			}
			if code := call(route.handler, route.path+"jeu", "jeu", token); code != route.allowed {
				t.Fatalf("%s : %s devrait regarder la partie publique (%d), réponse %d", route.name, who, route.allowed, code)
			}
		}
	}
	// Le flux d'un lancement en attente : le kernel ne le connaît pas, la passerelle le donne (l'intro).
	if code := call(server.handleInternalWatch, "/internal/sessions/lancement", "lancement", ""); code != http.StatusNoContent {
		t.Fatalf("un flux inconnu du kernel devrait se regarder, réponse %d", code)
	}
}
