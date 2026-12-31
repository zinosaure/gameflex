package api

import (
	"encoding/json"
	"net/http"
	"testing"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/database"
)

// CHANTIER 66 — couper des consoles pour tout le serveur. Les consoles d'un accès délivré sont parties au chantier 107 :
// jouer ici depuis ailleurs suit les consoles du compte.

// snapshotOf — ce que les kernels reçoivent avec les comptes : les consoles coupées, et plus aucun accès.
func snapshotOf(t *testing.T, server *Server) (accesses []json.RawMessage, disabled []string) {
	t.Helper()
	payload, err := server.accountsSnapshot()
	if err != nil {
		t.Fatal(err)
	}
	var message struct {
		Accesses         []json.RawMessage `json:"accesses"`
		DisabledConsoles []string          `json:"disabledConsoles"`
	}
	if err := json.Unmarshal(payload, &message); err != nil {
		t.Fatal(err)
	}

	return message.Accesses, message.DisabledConsoles
}

func TestAConsoleIsSwitchedOffAndOnForTheWholeServer(t *testing.T) {
	server, _ := tokenServer(t)

	if answer := adminCall(server, server.handleSetConsoleSwitch, http.MethodPut, "ps5", `{"enabled":false}`); answer.Code != http.StatusOK {
		t.Fatalf("couper la PS5 : %d %s", answer.Code, answer.Body.String())
	}
	if _, disabled := snapshotOf(t, server); len(disabled) != 1 || disabled[0] != "ps5" {
		t.Fatalf("consoles coupées envoyées aux kernels : %v, attendu [ps5]", disabled)
	}
	if answer := adminCall(server, server.handleSetConsoleSwitch, http.MethodPut, "nintendo-game-boy-inventee", `{"enabled":false}`); answer.Code != http.StatusBadRequest {
		t.Fatalf("une console inconnue : %d, attendu 400", answer.Code)
	}
	if answer := adminCall(server, server.handleSetConsoleSwitch, http.MethodPut, "ps5", `{"enabled":true}`); answer.Code != http.StatusOK {
		t.Fatalf("rallumer la PS5 : %d %s", answer.Code, answer.Body.String())
	}
	if _, disabled := snapshotOf(t, server); len(disabled) != 0 {
		t.Fatalf("consoles coupées après rallumage : %v, attendu aucune", disabled)
	}
}

func TestTheKernelsNoLongerReceiveAccesses(t *testing.T) {
	server, _ := tokenServer(t)
	if accesses, _ := snapshotOf(t, server); accesses != nil {
		t.Fatalf("accès envoyés aux kernels : %s, attendu aucun", accesses)
	}
}

// LA PORTÉE `devices` QUITTE LES JETONS EXISTANTS au démarrage (database.Open) : ils gardent le reste.
func TestTheDevicesScopeLeavesStoredTokens(t *testing.T) {
	_, db := tokenServer(t)
	if _, err := db.Exec(`UPDATE federation_tokens SET scopes = 'catalog,devices,metadata-providers'`); err != nil {
		t.Fatal(err)
	}
	reopened, err := database.Open()
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	var scopes string
	_ = reopened.QueryRow(`SELECT scopes FROM federation_tokens`).Scan(&scopes)
	if scopes != "catalog,metadata-providers" {
		t.Fatalf("portées : %q, attendu catalog,metadata-providers", scopes)
	}
}

// UNE CONNEXION N'ADMINISTRE JAMAIS (chantier 107 ; le porteur, 2026-12-23 : « dans FE (qui gère que le compte
// fédéré) n'a rien à administrer ») : la session qu'elle ouvre pour un administrateur est une session de joueur.
func TestAConnectionNeverAdministers(t *testing.T) {
	server, db := tokenServer(t)
	created := newConnection(t, server, 1, "Bureau")
	session := sessionCall(server, created.Token)
	var body struct {
		Item struct {
			AccessToken string `json:"access_token"`
		} `json:"item"`
	}
	if session.Code != http.StatusOK || json.Unmarshal(session.Body.Bytes(), &body) != nil {
		t.Fatalf("session : %d %s", session.Code, session.Body.String())
	}
	principal, err := auth.LoadToken(db, server.config.JWTSecret, body.Item.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	if principal.RoleLevel != auth.RoleUser || !principal.Federated {
		t.Fatalf("la session d'un administrateur par une connexion : rang %d, fédérée %v", principal.RoleLevel, principal.Federated)
	}
}

func withID(request *http.Request, id string) *http.Request {
	request.SetPathValue("id", id)

	return request
}
