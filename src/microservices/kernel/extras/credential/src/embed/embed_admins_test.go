package embed

// COMME SUR UN SERVEUR (précisé par le porteur le 2026-10-09) : `root` à la
// première utilisation, avec son mot de passe aléatoire ; avec lui on crée le
// compte administrateur, et c'est lui le propriétaire du téléphone. D'autres
// administrateurs restent possibles, comme sur un serveur — un usage, pas une
// règle — et rouvrir l'annuaire ne rétrograde personne. La règle d'avant,
// « root seul administrateur », avait rétrogradé le compte du porteur.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"gameflex/credential/internal/auth"
)

func call(t *testing.T, service *Service, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	payload, _ := json.Marshal(body)
	request := httptest.NewRequest(method, path, bytes.NewReader(payload))
	request.Header.Set("Content-Type", "application/json")
	// La page de l'appareil, d'ici : root ne se connecte que d'ici (chantier 94).
	request.RemoteAddr = "127.0.0.1:41000"
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response := httptest.NewRecorder()
	service.Handler.ServeHTTP(response, request)

	return response
}

func login(t *testing.T, service *Service, username, password string) string {
	t.Helper()
	answer := call(t, service, http.MethodPost, "/api/v1/auth/login", "", map[string]string{
		"username": username, "password": password,
	})
	var session struct {
		Item struct {
			AccessToken string `json:"access_token"`
		} `json:"item"`
	}
	if err := json.Unmarshal(answer.Body.Bytes(), &session); err != nil || session.Item.AccessToken == "" {
		t.Fatalf("connexion de %s : %d %s", username, answer.Code, answer.Body.String())
	}

	return session.Item.AccessToken
}

// adminPassword — le mot de passe de l'admin des tests, à la règle de tout mot de passe.
const adminPassword = "Gameflex#2026"

// administrator — LE PREMIER LANCEMENT (chantier 94) : root, d'ici, crée l'admin ; c'est l'admin qui administre — root ne
// fait rien d'autre. Rend la session de l'admin (« gino »).
func administrator(t *testing.T, service *Service) string {
	t.Helper()
	root := login(t, service, "root", "mot-de-passe-du-porteur")
	if created := call(t, service, http.MethodPost, "/api/v1/users", root, map[string]any{
		"username": "gino", "password": adminPassword, "role_level": auth.RoleAdmin,
	}); created.Code != http.StatusCreated {
		t.Fatalf("root crée l'administrateur : %d %s", created.Code, created.Body.String())
	}

	return login(t, service, "gino", adminPassword)
}

func TestTheOwnerIsTheAdministratorRootCreates(t *testing.T) {
	options := Options{
		DBPath:       filepath.Join(t.TempDir(), "identity.db"),
		JWTSecret:    "secret-de-test",
		RootPassword: "mot-de-passe-du-porteur",
	}
	service, err := New(options)
	if err != nil {
		t.Fatalf("ouverture : %v", err)
	}

	// Première utilisation : il n'y a que root, c'est lui le propriétaire.
	if name, role, _ := service.Owner(); name != "root" || role != auth.RoleRoot {
		t.Fatalf("propriétaire = %s (%d), attendu root avant tout administrateur", name, role)
	}
	// La page « Compte root » : root, aucun administrateur, aucun joueur.
	if rootName, admins, players, err := service.Accounts(); err != nil || rootName != "root" || admins != 0 || players != 0 {
		t.Fatalf("comptes = %s %d %d (%v), attendu root 0 0", rootName, admins, players, err)
	}

	// Root crée le compte administrateur : le propriétaire, désormais.
	root := login(t, service, "root", "mot-de-passe-du-porteur")
	if created := call(t, service, http.MethodPost, "/api/v1/users", root, map[string]any{
		"username": "gino", "password": adminPassword, "role_level": auth.RoleAdmin,
	}); created.Code != http.StatusCreated {
		t.Fatalf("créer l'administrateur = %d %s", created.Code, created.Body.String())
	}
	if name, role, _ := service.Owner(); name != "gino" || role != auth.RoleAdmin {
		t.Fatalf("propriétaire = %s (%d), attendu gino, l'administrateur", name, role)
	}

	// Un second administrateur reste possible, comme sur un serveur ; le
	// propriétaire reste le premier. Le premier créé a fermé les sessions de
	// root (closeFirstLaunch) : il rentre.
	root = login(t, service, "root", "mot-de-passe-du-porteur")
	if second := call(t, service, http.MethodPost, "/api/v1/users", root, map[string]any{
		"username": "lea", "role_level": auth.RoleAdmin,
	}); second.Code != http.StatusCreated {
		t.Fatalf("créer un second administrateur = %d %s", second.Code, second.Body.String())
	}
	if name, _, _ := service.Owner(); name != "gino" {
		t.Fatalf("propriétaire = %s après un second administrateur, attendu gino", name)
	}
	// Root ne crée que des administrateurs (chantier 94) : le joueur, c'est l'administrateur qui le crée. Root ne compte
	// ni parmi les administrateurs ni parmi les joueurs.
	if refused := call(t, service, http.MethodPost, "/api/v1/users", root, map[string]any{
		"username": "max", "role_level": auth.RoleUser,
	}); refused.Code != http.StatusForbidden {
		t.Fatalf("root crée un joueur = %d, attendu 403", refused.Code)
	}
	gino := login(t, service, "gino", adminPassword)
	if player := call(t, service, http.MethodPost, "/api/v1/users", gino, map[string]any{
		"username": "max", "role_level": auth.RoleUser,
	}); player.Code != http.StatusCreated {
		t.Fatalf("créer un joueur = %d %s", player.Code, player.Body.String())
	}
	if _, admins, players, err := service.Accounts(); err != nil || admins != 2 || players != 1 {
		t.Fatalf("comptes = %d administrateurs, %d joueurs (%v), attendu 2 et 1", admins, players, err)
	}

	// Rouvrir l'annuaire ne rétrograde personne.
	service.DB.Close()
	reopened, err := New(options)
	if err != nil {
		t.Fatalf("réouverture : %v", err)
	}
	t.Cleanup(func() { reopened.DB.Close() })
	for _, username := range []string{"gino", "lea"} {
		var level int
		if err := reopened.DB.QueryRow(`SELECT role_level FROM users WHERE username = ?`, username).Scan(&level); err != nil {
			t.Fatalf("relire %s : %v", username, err)
		}
		if level != auth.RoleAdmin {
			t.Fatalf("%s est passé au rang %d à la réouverture, attendu %d", username, level, auth.RoleAdmin)
		}
	}
}

// UN PROPRIÉTAIRE DÉSACTIVÉ OU SUSPENDU N'A PAS DE JETON (`#978`) : la console qui le reprenait au démarrage tournait en
// rond (son jeton refusé, la connexion, le jeton repris). Refusé, la page montre la connexion.
func TestADeactivatedOrSuspendedOwnerGetsNoToken(t *testing.T) {
	service, err := New(Options{
		DBPath:       filepath.Join(t.TempDir(), "identity.db"),
		JWTSecret:    "secret-de-test",
		RootPassword: "mot-de-passe-du-porteur",
	})
	if err != nil {
		t.Fatalf("ouverture : %v", err)
	}
	t.Cleanup(func() { service.DB.Close() })
	administrator(t, service)

	if _, err := service.TokenForOwner(); err != nil {
		t.Fatalf("le jeton du propriétaire actif : %v", err)
	}
	for _, column := range []string{"deactivated_at", "suspended_at"} {
		if _, err := service.DB.Exec(`UPDATE users SET ` + column + ` = CURRENT_TIMESTAMP WHERE username = 'gino'`); err != nil {
			t.Fatal(err)
		}
		if token, err := service.TokenForOwner(); err == nil || token != "" {
			t.Fatalf("un propriétaire marqué %s a reçu un jeton", column)
		}
		if _, err := service.DB.Exec(`UPDATE users SET ` + column + ` = NULL WHERE username = 'gino'`); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := service.TokenForOwner(); err != nil {
		t.Fatalf("le jeton du propriétaire réactivé : %v", err)
	}
}
