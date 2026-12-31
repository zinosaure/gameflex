package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"gameflex/credential/internal/auth"
)

// federatedPrincipal — la session qu'une connexion ouvre ici pour jouer, telle que LoadToken la lit.
func federatedPrincipal(t *testing.T, server *Server, token string) auth.Principal {
	t.Helper()
	principal, err := auth.LoadToken(server.db, server.config.JWTSecret, sessionOf(t, server, token))
	if err != nil {
		t.Fatalf("la session de la connexion : %v", err)
	}

	return principal
}

// remoteAdminSession — la session d'administration que cette session demande avec ce code PIN : le code de la réponse,
// son code d'erreur et son jeton.
func remoteAdminSession(server *Server, principal auth.Principal, pin string) (int, string, string) {
	recorder := as(server.handleRemoteAdminSession, principal, `{"pin":"`+pin+`"}`, "")
	var envelope struct {
		Item struct {
			AccessToken string `json:"access_token"`
		} `json:"item"`
		Exception struct {
			Code string `json:"code"`
		} `json:"exception"`
	}
	_ = json.Unmarshal(recorder.Body.Bytes(), &envelope)

	return recorder.Code, envelope.Exception.Code, envelope.Item.AccessToken
}

// remoteAdminOfMe — ce que `/auth/me` dit à cette session de « Ce serveur peut m'administrer » ; nil s'il ne dit rien.
func remoteAdminOfMe(t *testing.T, server *Server, principal auth.Principal) *bool {
	t.Helper()
	var envelope struct {
		Item struct {
			RemoteAdmin *bool `json:"remote_admin"`
		} `json:"item"`
	}
	if err := json.Unmarshal(as(server.handleMe, principal, "", "").Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}

	return envelope.Item.RemoteAdmin
}

// setRemoteAdmin — l'interrupteur de la connexion `id`, changé sur sa page au nom de `principal`.
func setRemoteAdmin(server *Server, principal auth.Principal, id int64, allowed bool) int {
	return as(server.handleUpdateMyAccountToken, principal, `{"remote_admin":`+strconv.FormatBool(allowed)+`}`, strconv.FormatInt(id, 10)).Code
}

// connectionAdminOf — « Ce serveur peut m'administrer » de cette connexion, tel que la copie des kernels le reçoit.
func connectionAdminOf(t *testing.T, server *Server, username, generation string) bool {
	t.Helper()
	payload, err := server.accountsSnapshot()
	if err != nil {
		t.Fatal(err)
	}
	var snapshot struct {
		Accounts []accountEntry `json:"accounts"`
	}
	if err := json.Unmarshal(payload, &snapshot); err != nil {
		t.Fatal(err)
	}
	for _, account := range snapshot.Accounts {
		for _, token := range account.Tokens {
			if account.Username == username && token.Generation == generation {
				return token.RemoteAdmin
			}
		}
	}

	return false
}

// UNE CONNEXION ADMINISTRE TANT QUE SON INTERRUPTEUR EST ALLUMÉ (le porteur, 2026-12-25 : « Je pense que c'est mieux de
// mettre "Ce serveur peut m'admistrer" dans fédérer mon compte ») : coupé par défaut ; allumé sur la page de la connexion,
// la session qu'elle ouvre pour jouer obtient une session d'administration à SON compte et à son rang, que la copie des
// kernels connaît. Coupé, le compte rétrogradé, la connexion révoquée : elle ne vaut plus. La session qui joue, elle,
// reste au rang de joueur.
func TestAConnectionAdministersOnlyWhileItsSwitchIsOn(t *testing.T) {
	server, db := tokenServer(t)
	created := newConnection(t, server, 1, "Le S25")
	playing := federatedPrincipal(t, server, created.Token)
	if !playing.Federated || playing.Connection != created.ID || playing.RoleLevel != auth.RoleUser || playing.RemoteAdmin {
		t.Fatalf("la session qui joue : %+v", playing)
	}

	if code, reason, _ := remoteAdminSession(server, playing, ""); code != http.StatusForbidden || reason != "remote_admin_off" {
		t.Fatalf("coupé par défaut : %d %s, attendu 403 remote_admin_off", code, reason)
	}
	if allowed := remoteAdminOfMe(t, server, playing); allowed == nil || *allowed {
		t.Fatalf("/auth/me, coupé : %v, attendu faux", allowed)
	}
	if code := setRemoteAdmin(server, playing, created.ID, true); code != http.StatusForbidden {
		t.Fatalf("allumé depuis la session d'en face : %d, attendu 403", code)
	}

	if code := setRemoteAdmin(server, inviter, created.ID, true); code != http.StatusOK {
		t.Fatalf("allumé par son compte : %d", code)
	}
	if allowed := remoteAdminOfMe(t, server, playing); allowed == nil || !*allowed {
		t.Fatalf("/auth/me, allumé : %v, attendu vrai", allowed)
	}
	if !connectionAdminOf(t, server, "admin", created.Token[:8]) {
		t.Fatal("la copie des kernels ne le sait pas")
	}
	code, _, session := remoteAdminSession(server, playing, "")
	if code != http.StatusOK || session == "" {
		t.Fatalf("la session d'administration : %d", code)
	}
	claims, err := auth.ParseToken(server.config.JWTSecret, session)
	if err != nil || !claims.Adm || claims.Fed != created.Token[:8] || claims.RoleLevel != auth.RoleAdmin {
		t.Fatalf("son jeton : %+v (%v)", claims, err)
	}
	admin, err := auth.LoadToken(db, server.config.JWTSecret, session)
	if err != nil || !admin.RemoteAdmin || !admin.Federated || admin.RoleLevel != auth.RoleAdmin || admin.Connection != created.ID {
		t.Fatalf("elle administre : %+v (%v)", admin, err)
	}
	if !refuseFederated(httptest.NewRecorder(), admin) {
		t.Fatal("elle gère le compte")
	}

	if code := setRemoteAdmin(server, inviter, created.ID, false); code != http.StatusOK {
		t.Fatalf("coupé : %d", code)
	}
	if _, err := auth.LoadToken(db, server.config.JWTSecret, session); !errors.Is(err, auth.ErrInvalidToken) {
		t.Fatalf("coupé, elle vaut encore : %v", err)
	}
	if connectionAdminOf(t, server, "admin", created.Token[:8]) {
		t.Fatal("coupé, la copie des kernels le croit allumé")
	}
	if _, err := auth.LoadToken(db, server.config.JWTSecret, sessionOf(t, server, created.Token)); err != nil {
		t.Fatalf("coupé, la session qui joue tombe : %v", err)
	}

	setRemoteAdmin(server, inviter, created.ID, true)
	_, _, session = remoteAdminSession(server, playing, "")
	if _, err := db.Exec(`UPDATE users SET role_level = ? WHERE id = 1`, auth.RoleUser); err != nil {
		t.Fatal(err)
	}
	if _, err := auth.LoadToken(db, server.config.JWTSecret, session); !errors.Is(err, auth.ErrInvalidToken) {
		t.Fatalf("rétrogradé, elle vaut encore : %v", err)
	}
	if code, reason, _ := remoteAdminSession(server, playing, ""); code != http.StatusForbidden || reason != "remote_admin_off" {
		t.Fatalf("rétrogradé, une nouvelle : %d %s", code, reason)
	}
	if allowed := remoteAdminOfMe(t, server, playing); allowed == nil || *allowed {
		t.Fatalf("/auth/me, rétrogradé : %v, attendu faux", allowed)
	}
}

// SEUL UN ADMINISTRATEUR S'ADMINISTRE D'AILLEURS (le porteur, 2026-12-25 : « si le joueur n'est pas admin de base alors
// le switch sera grissé ») : un joueur ne l'allume ni avec le code ni sur sa connexion (il peut le couper), et root,
// qui ne se connecte que d'ici, n'ouvre jamais de session d'administration, même allumé à la main.
func TestOnlyAnAdminAccountIsAdministeredFromAfar(t *testing.T) {
	server, db := tokenServer(t)
	player := newConnection(t, server, 2, "La TV")
	if code := setRemoteAdmin(server, invitee, player.ID, true); code != http.StatusForbidden {
		t.Fatalf("un joueur l'allume : %d, attendu 403", code)
	}
	if code := setRemoteAdmin(server, invitee, player.ID, false); code != http.StatusOK {
		t.Fatalf("un joueur le coupe : %d", code)
	}
	if recorder := as(server.handleCreatePairingCode, invitee, `{"kind":"account","remote_admin":true}`, ""); recorder.Code != http.StatusForbidden {
		t.Fatalf("le code d'un joueur : %d, attendu 403", recorder.Code)
	}

	if _, err := db.Exec(`INSERT INTO users (id, username, hashed_password, display_name, role_level) VALUES (9, 'root', 'x', 'root', ?)`, auth.RoleRoot); err != nil {
		t.Fatal(err)
	}
	root, err := server.createAccountToken(9, "Ailleurs", false, true)
	if err != nil {
		t.Fatal(err)
	}
	session := federatedPrincipal(t, server, root.Token)
	if code, reason, _ := remoteAdminSession(server, session, ""); code != http.StatusForbidden || reason != "remote_admin_off" {
		t.Fatalf("root : %d %s, attendu 403 remote_admin_off", code, reason)
	}
	if allowed := remoteAdminOfMe(t, server, session); allowed == nil || *allowed {
		t.Fatalf("/auth/me de root : %v, attendu faux", allowed)
	}
	if code, _, _ := remoteAdminSession(server, inviter, ""); code != http.StatusForbidden {
		t.Fatalf("une session ordinaire : %d, attendu 403", code)
	}
}

// « CE SERVEUR PEUT M'ADMINISTRER » SUIT LE CODE DE FÉDÉRER MON COMPTE jusqu'à la connexion qui en naît ; un code sans
// lui la fait naître coupée.
func TestRemoteAdminTravelsWithTheAccountCode(t *testing.T) {
	server, _ := pairingServer(t)
	connectionOf := func(body string) int {
		t.Helper()
		code := newCode(t, server, inviter, body)
		redeemed, err := server.RedeemInvitation(code.Code, InvitationAccount, "admin", "Salon", "10.0.0.5", "server", "", Twin{})
		if err != nil {
			t.Fatal(err)
		}
		var allowed int
		if err := server.db.QueryRow(`SELECT remote_admin FROM account_tokens WHERE token = ?`, redeemed.Token).Scan(&allowed); err != nil {
			t.Fatal(err)
		}

		return allowed
	}
	if allowed := connectionOf(`{"kind":"account","remote_admin":true}`); allowed != 1 {
		t.Fatalf("un code qui le permet : %d, attendu 1", allowed)
	}
	if allowed := connectionOf(`{"kind":"account"}`); allowed != 0 {
		t.Fatalf("un code sans lui : %d, attendu 0", allowed)
	}
}

// LE CODE PIN AUSSI (le porteur, 2026-12-25 : « Oui, le PIN aussi ») : une connexion qui l'exige le demande à chaque
// session d'administration, avec les essais comptés du lancement ; sans lui, faux, puis après cinq faux de suite.
func TestTheRemoteAdminAsksForThePinWhenTheConnectionDoes(t *testing.T) {
	server, db := tokenServer(t)
	kiosk, err := server.createAccountToken(1, "Kiosque", true, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE users SET pin = '4321' WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	playing := federatedPrincipal(t, server, kiosk.Token)
	if code, reason, _ := remoteAdminSession(server, playing, ""); code != http.StatusForbidden || reason != "pinRequired" {
		t.Fatalf("sans le code : %d %s, attendu 403 pinRequired", code, reason)
	}
	if code, reason, _ := remoteAdminSession(server, playing, "1111"); code != http.StatusForbidden || reason != "pinRefused" {
		t.Fatalf("un code faux : %d %s, attendu 403 pinRefused", code, reason)
	}
	if code, _, session := remoteAdminSession(server, playing, "4321"); code != http.StatusOK || session == "" {
		t.Fatalf("le bon code : %d", code)
	}
	for attempt := 1; attempt < pinMaxFailures; attempt++ {
		remoteAdminSession(server, playing, "1111")
	}
	if code, reason, _ := remoteAdminSession(server, playing, "1111"); code != http.StatusTooManyRequests || reason != "pinBlocked" {
		t.Fatalf("cinq faux de suite : %d %s, attendu 429 pinBlocked", code, reason)
	}
	if code, _, _ := remoteAdminSession(server, playing, "4321"); code != http.StatusTooManyRequests {
		t.Fatalf("pendant l'attente, le bon code passe : %d", code)
	}
}
