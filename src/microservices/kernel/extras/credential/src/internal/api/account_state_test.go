package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
)

// stateAnswer — la réponse d'une connexion : sa session, ou son étape de réactivation.
type stateAnswer struct {
	AccessToken     string `json:"access_token"`
	Reactivate      bool   `json:"reactivate"`
	ReactivateToken string `json:"reactivate_token"`
}

// stateLogin — la connexion de `username` : le code, la réponse, et le corps d'un refus.
func stateLogin(t *testing.T, server *Server, username, password string) (int, stateAnswer, string) {
	t.Helper()
	recorder := public(server.handleLogin, `{"username":"`+username+`","password":"`+password+`"}`, "10.0.0.7")
	answer := decoded[stateAnswer](t, recorder)
	refusal := ""
	if recorder.Code != http.StatusOK {
		refusal = recorder.Body.String()
	}

	return recorder.Code, answer.Item, refusal
}

func invited(t *testing.T, server *Server) []string {
	t.Helper()
	recorder := asAdmin(server, server.handleListMembers, admin, "", "")
	var names []string
	for _, member := range decoded[struct {
		Members []struct {
			Username string `json:"username"`
		} `json:"members"`
	}](t, recorder).Item.Members {
		names = append(names, member.Username)
	}

	return names
}

func createLea(t *testing.T, server *Server, role int) userResponse {
	t.Helper()
	created := asAdmin(server, server.handleCreateUser, admin, "",
		`{"username":"lea","display_name":"Léa","role_level":`+strconv.Itoa(role)+`,"password":"`+strongPassword+`"}`)
	if created.Code != http.StatusCreated {
		t.Fatalf("création : %d %s", created.Code, created.Body.String())
	}

	return decoded[userResponse](t, created).Item
}

// UN COMPTE SUSPENDU PAR UN ADMINISTRATEUR (`#852`) est refusé à chaque porte — sa session, une session signée après, la
// connexion (mais seulement après le bon mot de passe), ses connexions depuis un autre serveur, la liste des kernels, la
// liste des membres qu'on invite — puis, la suspension levée, il retrouve tout. Son propre compte ne se suspend pas.
func TestASuspendedAccountIsRefusedEverywhereUntilLifted(t *testing.T) {
	server := memberServer(t)
	id := createLea(t, server, auth.RoleUser).ID
	code, answer, _ := stateLogin(t, server, "lea", strongPassword)
	session := answer.AccessToken
	if code != http.StatusOK || me(server, session) != nil {
		t.Fatalf("connexion d'un compte actif : %d %+v", code, answer)
	}
	if _, err := server.db.Exec(`INSERT INTO account_tokens (user_id, label, token) VALUES (?, 'salon', 'aaaa1111bbbb2222cccc3333')`, id); err != nil {
		t.Fatal(err)
	}

	if recorder := asAdmin(server, server.handleUpdateUser, admin, "1", `{"suspended":true}`); recorder.Code != http.StatusForbidden ||
		!strings.Contains(recorder.Body.String(), "own_account_suspend") {
		t.Fatalf("suspendre son propre compte : %d %s, attendu 403", recorder.Code, recorder.Body.String())
	}
	suspended := asAdmin(server, server.handleUpdateUser, admin, strconv.FormatInt(id, 10), `{"suspended":true}`)
	if item := decoded[userResponse](t, suspended).Item; suspended.Code != http.StatusOK || item.SuspendedAt == nil || item.DeactivatedAt != nil {
		t.Fatalf("suspension : %d %+v", suspended.Code, item)
	}
	if me(server, session) == nil {
		t.Fatal("la session d'avant la suspension vaut encore")
	}
	after, err := server.SessionToken(id)
	if err != nil {
		t.Fatal(err)
	}
	if err := me(server, after); !errors.Is(err, auth.ErrAccountSuspended) {
		t.Fatalf("une session signée après la suspension : %v, attendu ErrAccountSuspended", err)
	}
	if code, _, codes := stateLogin(t, server, "lea", strongPassword); code != http.StatusForbidden || !strings.Contains(codes, `"account_suspended"`) {
		t.Fatalf("connexion d'un compte suspendu : %d %s, attendu 403 account_suspended", code, codes)
	}
	if code, _, codes := stateLogin(t, server, "lea", "Faux#mot2026"); code != http.StatusUnauthorized || strings.Contains(codes, "account_") {
		t.Fatalf("mauvais mot de passe d'un compte suspendu : %d %s, attendu le refus ordinaire", code, codes)
	}
	if _, err := server.AccountByToken("aaaa1111bbbb2222cccc3333"); !errors.Is(err, ErrAccountSuspended) || !errors.Is(err, ErrTokenRefused) {
		t.Fatalf("la connexion d'un compte suspendu : %v", err)
	}
	snapshot, err := server.accountsSnapshot()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(snapshot), `"username":"lea"`) || !strings.Contains(string(snapshot), `"blocked":true`) {
		t.Fatalf("la liste des kernels ne dit pas le compte bloqué : %s", snapshot)
	}
	if names := strings.Join(invited(t, server), ","); strings.Contains(names, "lea") {
		t.Fatalf("un compte suspendu dans la liste des membres qu'on invite : %s", names)
	}

	lifted := asAdmin(server, server.handleUpdateUser, admin, strconv.FormatInt(id, 10), `{"suspended":false}`)
	if item := decoded[userResponse](t, lifted).Item; lifted.Code != http.StatusOK || item.SuspendedAt != nil {
		t.Fatalf("levée : %d %+v", lifted.Code, item)
	}
	if code, answer, _ := stateLogin(t, server, "lea", strongPassword); code != http.StatusOK || me(server, answer.AccessToken) != nil {
		t.Fatalf("connexion d'un compte rendu : %d %+v", code, answer)
	}
	if _, err := server.AccountByToken("aaaa1111bbbb2222cccc3333"); err != nil {
		t.Fatalf("la connexion d'un compte rendu : %v", err)
	}
	if names := strings.Join(invited(t, server), ","); !strings.Contains(names, "lea") {
		t.Fatalf("un compte rendu absent de la liste des membres qu'on invite : %s", names)
	}
}

// UN COMPTE DÉSACTIVÉ PAR SON MEMBRE (`#853`) : son mot de passe redemandé ; toutes ses sessions tombent, et il est
// refusé partout. Il se reconnecte : pas de session, la question « Réactiver ? » ; réactivé, il retrouve tout. Suspendu
// pendant ce temps, la suspension l'emporte ; levée, il reste désactivé.
func TestAMemberDeactivatesThenReactivatesAtSignIn(t *testing.T) {
	server := memberServer(t)
	lea := createLea(t, server, auth.RoleUser)
	id := lea.ID
	principal := auth.Principal{ID: id, Username: "lea", RoleLevel: auth.RoleUser}
	_, answer, _ := stateLogin(t, server, "lea", strongPassword)
	session := answer.AccessToken
	if _, err := server.db.Exec(`INSERT INTO account_tokens (user_id, label, token) VALUES (?, 'salon', 'aaaa1111bbbb2222cccc3333')`, id); err != nil {
		t.Fatal(err)
	}

	if recorder := asAdmin(server, server.handleDeactivateMe, principal, "", `{"password":"Faux#mot2026"}`); recorder.Code != http.StatusBadRequest {
		t.Fatalf("désactiver avec un mauvais mot de passe : %d, attendu 400", recorder.Code)
	}
	federated := principal
	federated.Federated = true
	if recorder := asAdmin(server, server.handleDeactivateMe, federated, "", `{"password":"`+strongPassword+`"}`); recorder.Code != http.StatusForbidden {
		t.Fatalf("désactiver depuis une session venue d'un autre serveur : %d, attendu 403", recorder.Code)
	}
	if recorder := asAdmin(server, server.handleDeactivateMe, principal, "", `{"password":"`+strongPassword+`"}`); recorder.Code != http.StatusOK {
		t.Fatalf("désactivation : %d %s", recorder.Code, recorder.Body.String())
	}
	if me(server, session) == nil {
		t.Fatal("la session d'avant la désactivation vaut encore")
	}
	after, err := server.SessionToken(id)
	if err != nil {
		t.Fatal(err)
	}
	if err := me(server, after); !errors.Is(err, auth.ErrAccountDeactivated) {
		t.Fatalf("une session signée après la désactivation : %v, attendu ErrAccountDeactivated", err)
	}
	if _, err := server.AccountByToken("aaaa1111bbbb2222cccc3333"); !errors.Is(err, ErrAccountDeactivated) {
		t.Fatalf("la connexion d'un compte désactivé : %v", err)
	}
	if names := strings.Join(invited(t, server), ","); strings.Contains(names, "lea") {
		t.Fatalf("un compte désactivé dans la liste des membres qu'on invite : %s", names)
	}

	// Il se reconnecte : l'étape, pas de session.
	code, step, _ := stateLogin(t, server, "lea", strongPassword)
	if code != http.StatusOK || !step.Reactivate || step.ReactivateToken == "" || step.AccessToken != "" {
		t.Fatalf("connexion d'un compte désactivé : %d %+v, attendu l'étape de réactivation", code, step)
	}
	if code, _, codes := stateLogin(t, server, "lea", "Faux#mot2026"); code != http.StatusUnauthorized || strings.Contains(codes, "account_") {
		t.Fatalf("mauvais mot de passe d'un compte désactivé : %d %s, attendu le refus ordinaire", code, codes)
	}
	// Le jeton d'étape ne sert pas de code de double authentification, ni un jeton inventé de réactivation.
	if recorder := public(server.handleLoginMfa, `{"mfa_token":"`+step.ReactivateToken+`","code":"123456"}`, "10.0.0.7"); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("le jeton de réactivation pris pour un code : %d", recorder.Code)
	}
	if recorder := public(server.handleLoginReactivate, `{"reactivate_token":"inventé"}`, "10.0.0.7"); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("un jeton de réactivation inventé : %d", recorder.Code)
	}
	reactivated := public(server.handleLoginReactivate, `{"reactivate_token":"`+step.ReactivateToken+`"}`, "10.0.0.7")
	if got := decoded[joined](t, reactivated).Item; reactivated.Code != http.StatusOK || me(server, got.AccessToken) != nil || got.User.DeactivatedAt != nil {
		t.Fatalf("réactivation : %d %s", reactivated.Code, reactivated.Body.String())
	}
	if recorder := public(server.handleLoginReactivate, `{"reactivate_token":"`+step.ReactivateToken+`"}`, "10.0.0.7"); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("le jeton d'étape servi deux fois : %d", recorder.Code)
	}
	if _, err := server.AccountByToken("aaaa1111bbbb2222cccc3333"); err != nil {
		t.Fatalf("la connexion d'un compte réactivé : %v", err)
	}

	// Désactivé puis suspendu : la suspension l'emporte ; levée, il reste désactivé.
	if recorder := asAdmin(server, server.handleDeactivateMe, principal, "", `{"password":"`+strongPassword+`"}`); recorder.Code != http.StatusOK {
		t.Fatalf("seconde désactivation : %d", recorder.Code)
	}
	asAdmin(server, server.handleUpdateUser, admin, strconv.FormatInt(id, 10), `{"suspended":true}`)
	if code, _, codes := stateLogin(t, server, "lea", strongPassword); code != http.StatusForbidden || !strings.Contains(codes, `"account_suspended"`) {
		t.Fatalf("désactivé et suspendu : %d %s, attendu 403 account_suspended", code, codes)
	}
	asAdmin(server, server.handleUpdateUser, admin, strconv.FormatInt(id, 10), `{"suspended":false}`)
	if code, step, _ := stateLogin(t, server, "lea", strongPassword); code != http.StatusOK || !step.Reactivate {
		t.Fatalf("la suspension levée, toujours désactivé : %d %+v", code, step)
	}
}

// LE DERNIER ADMINISTRATEUR ACTIF NE SE DÉSACTIVE PAS, NI LE PROPRIÉTAIRE DU TÉLÉPHONE (`#853` ; le porteur,
// 2026-12-08, réponse A).
func TestTheLastAdministratorAndTheDeviceOwnerCannotDeactivate(t *testing.T) {
	server := memberServer(t)
	lea := createLea(t, server, auth.RoleAdmin)
	leaPrincipal := auth.Principal{ID: lea.ID, Username: "lea", RoleLevel: auth.RoleAdmin}
	body := `{"password":"` + strongPassword + `"}`
	// Deux administrateurs actifs (admin et Léa) : Léa peut ; admin, resté seul, non.
	if recorder := asAdmin(server, server.handleDeactivateMe, leaPrincipal, "", body); recorder.Code != http.StatusOK {
		t.Fatalf("un administrateur parmi deux : %d %s", recorder.Code, recorder.Body.String())
	}
	if _, err := server.db.Exec(`UPDATE users SET hashed_password = ? WHERE id = 1`, mustHash(t, strongPassword)); err != nil {
		t.Fatal(err)
	}
	if recorder := asAdmin(server, server.handleDeactivateMe, admin, "", body); recorder.Code != http.StatusConflict ||
		!strings.Contains(recorder.Body.String(), "last_admin") {
		t.Fatalf("le dernier administrateur actif : %d %s, attendu 409 last_admin", recorder.Code, recorder.Body.String())
	}
	// root, avec son mot de passe, ne compte pas (`#978`) : le seul compte de l'AppImage ne se désactive pas.
	if _, err := server.db.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('root', ?, 'root', ?)`,
		mustHash(t, strongPassword), auth.RoleRoot); err != nil {
		t.Fatal(err)
	}
	if recorder := asAdmin(server, server.handleDeactivateMe, admin, "", body); recorder.Code != http.StatusConflict ||
		!strings.Contains(recorder.Body.String(), "last_admin") {
		t.Fatalf("le dernier administrateur, root à côté : %d %s, attendu 409 last_admin", recorder.Code, recorder.Body.String())
	}
	// Sur un téléphone, son propriétaire (le premier administrateur) ne se désactive pas, même avec un autre actif.
	if _, err := server.db.Exec(`UPDATE users SET deactivated_at = NULL WHERE id = ?`, lea.ID); err != nil {
		t.Fatal(err)
	}
	server.config.Device = true
	if recorder := asAdmin(server, server.handleDeactivateMe, admin, "", body); recorder.Code != http.StatusForbidden ||
		!strings.Contains(recorder.Body.String(), "device_owner") {
		t.Fatalf("le propriétaire du téléphone : %d %s, attendu 403 device_owner", recorder.Code, recorder.Body.String())
	}
}

func mustHash(t *testing.T, password string) string {
	t.Helper()
	hashed, err := auth.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}

	return hashed
}
