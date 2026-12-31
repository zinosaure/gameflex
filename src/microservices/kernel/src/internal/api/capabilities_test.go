package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"gameflex/kernel/internal/config"
)

// LA CONFIGURATION DU SERVEUR SE RÈGLE DE LA PAGE (chantier 81) : le serveur le déclare ; le miroir, supprimé, n'y est
// plus.
func TestTheServerDeclaresItsConfiguration(t *testing.T) {
	recorder := httptest.NewRecorder()
	(&Server{}).handleCapabilities(recorder, httptest.NewRequest(http.MethodGet, "/api/v1/capabilities", nil))
	var declared struct {
		Capabilities map[string]any `json:"capabilities"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &declared); err != nil {
		t.Fatal(err)
	}
	if declared.Capabilities["serverConfig"] != true {
		t.Errorf("serverConfig = %v", declared.Capabilities["serverConfig"])
	}
	if _, present := declared.Capabilities["mirrorUrl"]; present {
		t.Error("mirrorUrl ne doit plus être déclaré")
	}
}

// LA CONSOLE DE GAMEFLEX OS QUI A REJOINT CE SERVEUR (chantier 93, #865, #868) : sa fenêtre, nommée
// « GameFlexConsole/ », apprend `consoleWindow`, sans cast ; la fenêtre ordinaire du PC garde le cast par son lien.
func TestThePCWindowHasNoCast(t *testing.T) {
	declared := func(agent string) map[string]any {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, "/api/v1/capabilities", nil)
		request.Header.Set("User-Agent", agent)
		recorder := httptest.NewRecorder()
		(&Server{}).handleCapabilities(recorder, request)
		var payload struct {
			Capabilities map[string]any `json:"capabilities"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
			t.Fatal(err)
		}

		return payload.Capabilities
	}

	window := "Mozilla/5.0 (X11; Linux aarch64) Chrome/140.0 Electron/38.0 Safari/537.36 GameFlexDesktop/0.23.0"
	// Pas de cast dans la fenêtre du PC (#979).
	if got := declared(window); got["consoleWindow"] != false || got["castToTv"] != false || got["castLink"] != false || got["fullscreen"] != true {
		t.Errorf("la fenêtre du PC = %v", got)
	}
	// La WebView du téléphone caste par son lien ; un navigateur, par le SDK de Chrome.
	if got := declared("Mozilla/5.0 (Linux; Android 15; wv) Chrome/140.0 Mobile Safari/537.36"); got["castToTv"] != true || got["castLink"] != true {
		t.Errorf("la WebView du téléphone = %v", got)
	}
	if got := declared("Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36"); got["castToTv"] != true || got["castLink"] != false {
		t.Errorf("un navigateur = %v", got)
	}
	// Ni cast, ni interrupteur « Plein écran » : elle l'est toujours (#861).
	if got := declared(window + " GameFlexConsole/0.23.0"); got["consoleWindow"] != true || got["castToTv"] != false || got["castLink"] != false || got["fullscreen"] != false {
		t.Errorf("la console de GameFlex OS = %v", got)
	}
}

// namedServer — ce serveur sous un nom (Réglages › Configuration du serveur), le temps d'un test.
func namedServer(t *testing.T, name string) {
	live := config.DefaultLive()
	live.ServerName = name
	config.ApplyLive(live)
	t.Cleanup(func() { config.ApplyLive(config.DefaultLive()) })
}
