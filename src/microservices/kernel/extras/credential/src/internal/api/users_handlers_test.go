package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
)

// UN NOM DE COMPTE DEVIENT UN DOSSIER (saves/<nom>) : ni `/`, ni `..`, et le
// motif est celui que le kernel accepte pour lancer une partie (#601).
func TestAUsernameIsAFolderName(t *testing.T) {
	for _, name := range []string{"gino", "claude", "marc.dupont", "a_b-c", "abc", strings.Repeat("a", 32)} {
		if !usernamePattern.MatchString(name) {
			t.Errorf("%q refusé", name)
		}
	}
	for _, name := range []string{"..", "...a/", "../bob", "a/b", `a\b`, "ab", "Gino D", "élodie", strings.Repeat("a", 33), ""} {
		if usernamePattern.MatchString(name) {
			t.Errorf("%q accepté", name)
		}
	}
}

// LE FILTRE « AVEC UNE CONNEXION ACTIVE » DES MEMBRES (chantier 53, P11 ; chantier 90) : appliqué par le
// serveur, compteur compris, et combiné en ET avec les groupes de `search`, qui
// se combinent entre eux en OU.
func TestTheMembersListFiltersOnAnEnabledToken(t *testing.T) {
	server, db := tokenServer(t)
	if _, err := db.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('lea', 'x', 'lea', 2)`); err != nil {
		t.Fatal(err)
	}
	// Une connexion pour l'administrateur et marc ; aucune pour lea (chantier 90 ; sans échéance depuis le chantier 107).
	newConnection(t, server, 1, "Gamebox")
	newConnection(t, server, 2, "Gamebox")

	list := func(query string) (names []string, count int) {
		t.Helper()
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/api/v1/users?"+query, nil)
		server.handleListUsers(recorder, request, auth.Principal{ID: 1, Username: "admin", RoleLevel: auth.RoleAdmin})
		if recorder.Code != http.StatusOK {
			t.Fatalf("%s : %d %s", query, recorder.Code, recorder.Body.String())
		}
		var answer struct {
			Items []struct {
				Username string `json:"username"`
			} `json:"items"`
			Pagination struct {
				Count int `json:"count"`
			} `json:"pagination"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil {
			t.Fatal(err)
		}
		for _, item := range answer.Items {
			names = append(names, item.Username)
		}

		return names, answer.Pagination.Count
	}

	if names, count := list("token_enabled=1"); strings.Join(names, ",") != "admin,marc" || count != 2 {
		t.Fatalf("jeton activé : %v (%d), attendu admin,marc (2)", names, count)
	}
	if names, count := list(""); len(names) != 3 || count != 3 {
		t.Fatalf("sans filtre : %v (%d), attendu les trois", names, count)
	}
	// Deux groupes en OU (le nom, le nom affiché), chacun restreint aux joueurs ; le jeton s'ajoute aux deux.
	search := url.QueryEscape(`[{"username":{"like":"a"},"role_level":{"in":[2]}},{"display_name":{"like":"a"},"role_level":{"in":[2]}}]`)
	if names, count := list("search=" + search + "&token_enabled=1"); strings.Join(names, ",") != "marc" || count != 1 {
		t.Fatalf("joueurs en « a », jeton activé : %v (%d), attendu marc (1)", names, count)
	}
	if names, _ := list("search=" + search); strings.Join(names, ",") != "marc,lea" {
		t.Fatalf("joueurs en « a » : %v, attendu marc,lea", names)
	}
}

// QUI ON PEUT INVITER À UNE PARTIE : les comptes qui jouent — ni root, qui ne fait que créer l'admin (chantier 94), ni un
// compte suspendu ou désactivé (`#852`).
func TestTheInviteListHasOnlyThoseWhoPlay(t *testing.T) {
	server, db := tokenServer(t)
	for _, statement := range []string{
		`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('root', 'x', 'Root', 0)`,
		`INSERT INTO users (username, hashed_password, display_name, role_level, suspended_at) VALUES ('lea', 'x', 'Léa', 2, '2026-12-27')`,
		`INSERT INTO users (username, hashed_password, display_name, role_level, deactivated_at) VALUES ('paul', 'x', 'Paul', 2, '2026-12-27')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	recorder := httptest.NewRecorder()
	server.handleListMembers(recorder, httptest.NewRequest(http.MethodGet, "/api/v1/users/members", nil), auth.Principal{ID: 2, Username: "marc", RoleLevel: 2})
	var answer struct {
		Item struct {
			Members []struct {
				Username string `json:"username"`
			} `json:"members"`
		} `json:"item"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
		t.Fatalf("les membres = %d %s", recorder.Code, recorder.Body.String())
	}
	names := []string{}
	for _, member := range answer.Item.Members {
		names = append(names, member.Username)
	}
	if strings.Join(names, ",") != "admin,marc" {
		t.Errorf("on peut inviter %v, attendu admin et marc", names)
	}
}

// UNE ROUTE QUI N'EXISTE PAS LE DIT (`#1056`) : `/api/v1/history`, retirée pour la 1.0.0, répondait « up » à la page d'avant.
func TestAnUnknownRouteIsNotFound(t *testing.T) {
	bench := newUsageBench(t)
	if answer := bench.call(http.MethodGet, "/", "", ""); answer.Code != http.StatusOK {
		t.Errorf("/ = %d, attendu 200", answer.Code)
	}
	answer := bench.call(http.MethodGet, "/api/v1/history", "", bench.admin)
	if answer.Code != http.StatusNotFound || !strings.Contains(answer.Body.String(), `"code":"not_found"`) {
		t.Errorf("/api/v1/history = %d %s, attendu 404", answer.Code, answer.Body.String())
	}
}

// L'APPARENCE SUIT LE COMPTE (`#1073`) : écrite par la page, rendue telle quelle à son titulaire (`/auth/me`, la réponse du
// PATCH), effacée par `null` ou `{}`, laissée là par un autre changement ; ni un texte, ni une liste, ni un objet trop
// grand ne s'écrit. L'administrateur ne la lit pas dans la fiche d'un membre, et une session venue d'un autre serveur ne la
// reçoit pas, pas plus qu'elle ne la change.
func TestTheLookFollowsTheAccount(t *testing.T) {
	server, _ := tokenServer(t)
	marc := auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser}
	look := func(principal auth.Principal, method, body string) (string, int) {
		t.Helper()
		recorder := httptest.NewRecorder()
		handler := server.handleMe
		if method == http.MethodPatch {
			handler = server.handleUpdateMe
		}
		handler(recorder, httptest.NewRequest(method, "/api/v1/auth/me", strings.NewReader(body)), principal)
		var answer struct {
			Item struct {
				Appearance json.RawMessage `json:"appearance"`
			} `json:"item"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil {
			t.Fatal(err)
		}

		return string(answer.Item.Appearance), recorder.Code
	}
	const chosen = `{"font":"outfit","slope":4}`

	if got, code := look(marc, http.MethodGet, ""); got != "" || code != http.StatusOK {
		t.Fatalf("un compte neuf : %q (%d)", got, code)
	}
	if got, code := look(marc, http.MethodPatch, `{"appearance":{"slope":4,"font":"outfit"}}`); got != chosen || code != http.StatusOK {
		t.Fatalf("choisie : %q (%d)", got, code)
	}
	if got, _ := look(marc, http.MethodPatch, `{"display_name":"Marc"}`); got != chosen {
		t.Fatalf("après un autre changement : %q", got)
	}
	for _, refused := range []string{`"outfit"`, `["outfit"]`, `{"font":"` + strings.Repeat("a", appearanceMax) + `"}`} {
		if _, code := look(marc, http.MethodPatch, `{"appearance":`+refused+`}`); code != http.StatusUnprocessableEntity {
			t.Fatalf("%.40s : %d, attendu un refus", refused, code)
		}
	}
	if got, _ := look(marc, http.MethodGet, ""); got != chosen {
		t.Fatalf("relue : %q", got)
	}
	if user := server.memberResponse(2); user.Appearance != nil {
		t.Fatalf("dans la fiche d'un membre : %s", user.Appearance)
	}
	away := auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser, Federated: true}
	if got, _ := look(away, http.MethodGet, ""); got != "" {
		t.Fatalf("à une session d'ailleurs : %q", got)
	}
	if _, code := look(away, http.MethodPatch, `{"appearance":{"font":"exo"}}`); code != http.StatusForbidden {
		t.Fatalf("changée d'ailleurs : %d", code)
	}
	for _, none := range []string{"{}", "null"} {
		look(marc, http.MethodPatch, `{"appearance":`+chosen+`}`)
		if got, code := look(marc, http.MethodPatch, `{"appearance":`+none+`}`); got != "" || code != http.StatusOK {
			t.Fatalf("remise à celle d'un compte neuf par %s : %q (%d)", none, got, code)
		}
	}
}
