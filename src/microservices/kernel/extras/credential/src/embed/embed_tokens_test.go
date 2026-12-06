package embed

// LE JETON D'UN COMPTE SUR LE TÉLÉPHONE (chantier 20) : les mêmes règles que le
// serveur, sans HTTP. Un jeton désactivé ne vaut rien ; activé, il ouvre une
// session à son compte qui n'est jamais administrateur ; un compte supprimé n'a
// plus de rôle ; et le kernel est prévenu de chaque changement. Et le jeton
// qu'un membre du téléphone colle pour un serveur fédéré se garde avec son
// compte, et part avec lui ou avec le serveur.

import (
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"testing"
	"time"
)

func TestTheDeviceJudgesAccountTokensLikeAServer(t *testing.T) {
	service, err := New(Options{
		DBPath:       filepath.Join(t.TempDir(), "identity.db"),
		JWTSecret:    "secret-de-test",
		RootPassword: "mot-de-passe-du-porteur",
	})
	if err != nil {
		t.Fatal(err)
	}
	// L'admin d'abord (chantier 94 : root ne fait que le créer), avant d'écouter les changements de l'annuaire.
	admin := administrator(t, service)
	changed := make(chan struct{}, 8)
	service.OnAccountsChanged(func() { changed <- struct{}{} })
	waitChange := func(what string) {
		t.Helper()
		select {
		case <-changed:
		case <-time.After(3 * time.Second):
			t.Fatalf("le kernel n'a pas été prévenu : %s", what)
		}
	}

	created := call(t, service, http.MethodPost, "/api/v1/users", admin, map[string]any{
		"username": "marc", "display_name": "Marc", "role_level": 1,
	})
	if created.Code != http.StatusCreated {
		t.Fatalf("création : %d %s", created.Code, created.Body.String())
	}
	waitChange("création")
	// MARC ACTIVE SON JETON LUI-MÊME (le porteur, 2026-11-20 : « Le membre l'active lui-même ») : il rejoint d'abord, par
	// le lien de sa création, pour avoir sa session.
	var member struct {
		Item struct {
			Invitation struct {
				Code string `json:"code"`
			} `json:"invitation"`
		} `json:"item"`
	}
	_ = json.Unmarshal(created.Body.Bytes(), &member)
	joined := call(t, service, http.MethodPost, "/api/v1/auth/join", "", map[string]string{"code": member.Item.Invitation.Code, "password": "Gameflex#2026"})
	var own struct {
		Item struct {
			AccessToken string `json:"access_token"`
		} `json:"item"`
	}
	if err := json.Unmarshal(joined.Body.Bytes(), &own); err != nil || own.Item.AccessToken == "" {
		t.Fatalf("marc rejoint : %d %s", joined.Code, joined.Body.String())
	}
	marc := own.Item.AccessToken
	for drained := false; !drained; {
		select {
		case <-changed:
		case <-time.After(200 * time.Millisecond):
			drained = true
		}
	}

	// LE SERVEUR QUI OUVRE LA SESSION PRÉSENTE SON ACCÈS (chantier 66) : un jeton de catalogue d'ici.
	issued := call(t, service, http.MethodPost, "/api/v1/catalog-tokens", admin, map[string]any{"label": "Serveur de Marc"})
	if issued.Code != http.StatusCreated {
		t.Fatalf("accès délivré : %d %s", issued.Code, issued.Body.String())
	}
	var delivered struct {
		Item struct {
			Token string `json:"token"`
		} `json:"item"`
	}
	if err := json.Unmarshal(issued.Body.Bytes(), &delivered); err != nil || delivered.Item.Token == "" {
		t.Fatalf("jeton de l'accès : %s (%v)", issued.Body.String(), err)
	}
	caller := Caller{Access: delivered.Item.Token}

	if _, _, err := service.OpenFederatedSession("un-jeton-que-personne-n-a-cree", caller); !errors.Is(err, ErrTokenRefused) {
		t.Fatalf("un jeton inconnu : %v, attendu ErrTokenRefused", err)
	}
	// UNE CONNEXION VERS LE COMPTE (chantier 90), créée par son propriétaire.
	opened := call(t, service, http.MethodPost, "/api/v1/auth/me/tokens", marc, map[string]any{"label": "Gamebox", "duration": "1w"})
	var connection struct {
		Item struct {
			Token string `json:"token"`
		} `json:"item"`
	}
	if opened.Code != http.StatusCreated || json.Unmarshal(opened.Body.Bytes(), &connection) != nil || connection.Item.Token == "" {
		t.Fatalf("la connexion : %d %s", opened.Code, opened.Body.String())
	}
	token := connection.Item.Token
	waitChange("connexion")
	// Sans accès, pas de session.
	if _, _, err := service.OpenFederatedSession(token, Caller{}); !errors.Is(err, ErrAccessRefused) {
		t.Fatalf("une session sans accès : %v, attendu ErrAccessRefused", err)
	}
	session, account, err := service.OpenFederatedSession(token, caller)
	if err != nil || account.Username != "marc" || len(account.Consoles) != 1 || account.Consoles[0] != "*" {
		t.Fatalf("le compte du jeton : %+v (%v)", account, err)
	}
	if role, err := service.RoleOf(session); err != nil || role != 2 {
		t.Fatalf("la session d'un administrateur, ouverte par son jeton : rang %d (%v), attendu 2", role, err)
	}

	if deleted := call(t, service, http.MethodDelete, "/api/v1/users/3", admin, nil); deleted.Code != http.StatusOK && deleted.Code != http.StatusNoContent {
		t.Fatalf("suppression : %d %s", deleted.Code, deleted.Body.String())
	}
	waitChange("suppression")
	if _, err := service.RoleOf(session); err == nil {
		t.Fatal("la session d'un compte supprimé a encore un rang")
	}
	if _, _, err := service.OpenFederatedSession(token, caller); !errors.Is(err, ErrTokenRefused) {
		t.Fatalf("le jeton d'un compte supprimé : %v", err)
	}
}

// MON COMPTE CHEZ UN AMI (chantier 20) : le jeton qu'un membre du téléphone
// colle pour un serveur fédéré se garde avec son compte, se remplace, s'oublie
// — et part avec le serveur retiré, ou avec le membre supprimé.
func TestTheDeviceKeepsAMembersTokenForAFriend(t *testing.T) {
	service, err := New(Options{
		DBPath:       filepath.Join(t.TempDir(), "identity.db"),
		JWTSecret:    "secret-de-test",
		RootPassword: "mot-de-passe-du-porteur",
	})
	if err != nil {
		t.Fatal(err)
	}
	admin := administrator(t, service)
	added := call(t, service, http.MethodPost, "/api/v1/server-registry", admin, map[string]any{
		"link": "https://ami.example", "token": "jeton-du-lien", "hostname": "Chez l'ami",
	})
	if added.Code != http.StatusCreated {
		t.Fatalf("ajout du serveur : %d %s", added.Code, added.Body.String())
	}

	if _, err := service.FederatedAccountToken("gino", 1); !errors.Is(err, ErrNoFederatedAccount) {
		t.Fatalf("avant d'avoir collé quoi que ce soit : %v", err)
	}
	if err := service.SetFederatedAccountToken("gino", 99, "jeton"); !errors.Is(err, ErrNoFederatedAccount) {
		t.Fatalf("un serveur inconnu : %v", err)
	}
	for _, pasted := range []string{"premier-jeton", "second-jeton"} {
		if err := service.SetFederatedAccountToken("gino", 1, pasted); err != nil {
			t.Fatal(err)
		}
		if kept, err := service.FederatedAccountToken("gino", 1); err != nil || kept != pasted {
			t.Fatalf("gardé : %q (%v), attendu %q", kept, err, pasted)
		}
	}
	if err := service.ForgetFederatedAccountToken("gino", 1); err != nil {
		t.Fatal(err)
	}
	if _, err := service.FederatedAccountToken("gino", 1); !errors.Is(err, ErrNoFederatedAccount) {
		t.Fatalf("oublié : %v", err)
	}

	// Le serveur retiré emporte les jetons qu'on avait pour lui.
	if err := service.SetFederatedAccountToken("gino", 1, "jeton"); err != nil {
		t.Fatal(err)
	}
	if removed := call(t, service, http.MethodDelete, "/api/v1/server-registry/1", admin, nil); removed.Code != http.StatusNoContent {
		t.Fatalf("retrait du serveur : %d %s", removed.Code, removed.Body.String())
	}
	var left int
	if err := service.DB.QueryRow(`SELECT COUNT(*) FROM federated_accounts`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("après le retrait du serveur, %d jeton(s) restent (%v)", left, err)
	}

	// Le membre supprimé emporte les siens.
	created := call(t, service, http.MethodPost, "/api/v1/users", admin, map[string]any{
		"username": "marc", "display_name": "Marc", "role_level": 2,
	})
	if created.Code != http.StatusCreated {
		t.Fatalf("création : %d %s", created.Code, created.Body.String())
	}
	if again := call(t, service, http.MethodPost, "/api/v1/server-registry", admin, map[string]any{
		"link": "https://ami.example", "token": "jeton-du-lien", "hostname": "Chez l'ami",
	}); again.Code != http.StatusCreated {
		t.Fatalf("nouvel ajout du serveur : %d %s", again.Code, again.Body.String())
	}
	if err := service.SetFederatedAccountToken("marc", 2, "jeton-de-marc"); err != nil {
		t.Fatal(err)
	}
	if deleted := call(t, service, http.MethodDelete, "/api/v1/users/3", admin, nil); deleted.Code != http.StatusOK && deleted.Code != http.StatusNoContent {
		t.Fatalf("suppression : %d %s", deleted.Code, deleted.Body.String())
	}
	if err := service.DB.QueryRow(`SELECT COUNT(*) FROM federated_accounts`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("après la suppression du membre, %d jeton(s) restent (%v)", left, err)
	}
}
