package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"gameflex/kernel/internal/auth"
	"gameflex/storage"
)

// LE PRÉRÉGLAGE D'UN JEU (chantier 95), par le vrai routeur : à tout joueur, ses champs de jeu et les modifications du
// correctif de code de sa fiche, à la valeur de celle-ci ; 404 `no_preset` pour un émulateur que GameFlex ne règle pas.
func TestTheGamePresetIsOfferedToEveryPlayer(t *testing.T) {
	server, root := listingServer(t, "roms/ps5/Final Fantasy XVI/eboot.bin", "roms/nes/Jeu.nes")
	server.config.JWTSecret = facadeTestSecret
	write := func(path, content string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(root, "roms", "ps5", "Final Fantasy XVI", "sce_sys", "param.json"), `{"titleId":"PPSA10665"}`)
	codePatch, _ := json.Marshal(`{"id":"PPSA10665","version":"01.003.004","process":"eboot.bin","mods":[` +
		`{"name":"Output 2560x1440","enabled":true,"memory":[]},{"name":"Output 1920x1080","enabled":false,"memory":[]}]}`)
	write(filepath.Join(paramsRoot, "patches", "ps5", "PPSA10665", "settings.json"),
		`{"name":"FINAL FANTASY XVI","system":"KytyPS5","values":{"outputResolution":"1440","gamePatch":`+string(codePatch)+`}}`)
	router := server.retroRouter()
	player := statusToken(t, "ami", auth.RoleAdmin+1)

	recorder := statusCall(t, router, player, http.MethodGet, "/ps5/roms/"+storage.RomID("ps5", "Final Fantasy XVI")+"/preset", nil)
	var answer struct {
		Data struct {
			Game    string `json:"game"`
			Patched bool   `json:"patched"`
			Name    string `json:"name"`
			Params  []struct {
				ID    string `json:"id"`
				Value any    `json:"value"`
			} `json:"params"`
			Mods []struct {
				Name    string `json:"name"`
				Enabled bool   `json:"enabled"`
			} `json:"mods"`
		} `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
		t.Fatalf("préréglage = %d %s", recorder.Code, recorder.Body.String())
	}
	form := answer.Data
	if form.Game != "PPSA10665" || !form.Patched || form.Name != "FINAL FANTASY XVI" {
		t.Fatalf("le jeu et sa fiche : %+v", form)
	}
	resolution := ""
	for _, field := range form.Params {
		if field.ID == "outputResolution" {
			resolution, _ = field.Value.(string)
		}
	}
	if resolution != "1440" {
		t.Fatalf("la résolution de la fiche : %+v", form.Params)
	}
	if len(form.Mods) != 2 || form.Mods[0].Name != "Output 2560x1440" || !form.Mods[0].Enabled || form.Mods[1].Enabled {
		t.Fatalf("les modifications : %+v", form.Mods)
	}

	if got := statusCall(t, router, player, http.MethodGet, "/nes/roms/"+storage.RomID("nes", "Jeu.nes")+"/preset", nil).Code; got != http.StatusNotFound {
		t.Fatalf("un jeu rétro = %d, attendu 404", got)
	}
	if got := statusCall(t, router, "", http.MethodGet, "/ps5/roms/"+storage.RomID("ps5", "Final Fantasy XVI")+"/preset", nil).Code; got != http.StatusUnauthorized {
		t.Fatalf("sans jeton = %d, attendu 401", got)
	}
}
