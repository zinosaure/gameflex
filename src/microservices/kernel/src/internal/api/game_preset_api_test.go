package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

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

// UN JEU PC INSTALLÉ SUR UN DISQUE, SA SOURCE SUR UN AUTRE (le porteur, 2026-12-09 : Wukong installé sur Nuxbox, son
// installateur sur Gamebox) : la liste de Nuxbox le montre, et sa fiche, demandée à Nuxbox, est celle de sa source —
// son préréglage celui de son correctif, Proton et le choix de son installation.
func TestAPCGameInstalledOnADiskHasThePresetOfItsSource(t *testing.T) {
	server, _ := listingServer(t)
	server.config.JWTSecret = facadeTestSecret
	sources := testDisk(t, "Gamebox", true, "pc/Black Myth Wukong/Setup.exe")
	installed := testDisk(t, "Nuxbox", true)
	withDisks(server, sources, installed)
	wukong := storage.RomID("pc", "Black Myth Wukong")
	write := func(path, content string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(paramsRoot, "patches", "pc", wukong, "settings.json"),
		`{"name":"Black Myth Wukong","system":"Proton","values":{"windowsVersion":"win11"}}`)
	router := server.retroRouter()
	player := statusToken(t, "ami", auth.RoleAdmin+1)

	recorder := statusCall(t, router, player, http.MethodGet, "/pc/roms/"+wukong+"/preset?disk=Nuxbox&core=Proton%20(streamex)", nil)
	var answer struct {
		Data struct {
			Game    string `json:"game"`
			Patched bool   `json:"patched"`
			Params  []struct {
				ID    string `json:"id"`
				Value any    `json:"value"`
			} `json:"params"`
		} `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
		t.Fatalf("préréglage depuis Nuxbox = %d %s", recorder.Code, recorder.Body.String())
	}
	windows := ""
	for _, field := range answer.Data.Params {
		if field.ID == "windowsVersion" {
			windows, _ = field.Value.(string)
		}
	}
	if answer.Data.Game != wukong || !answer.Data.Patched || windows != "win11" {
		t.Fatalf("le préréglage de son correctif : %+v", answer.Data)
	}
	if got := statusCall(t, router, player, http.MethodGet, "/pc/roms/"+storage.RomID("pc", "Absent")+"/preset?disk=Nuxbox", nil).Code; got != http.StatusNotFound {
		t.Fatalf("un jeu qui n'est nulle part = %d, attendu 404", got)
	}
}

// LE CORRECTIF D'UN JEU PC SE MONTRE DANS SA PAGE DES RÉGLAGES (le porteur, 2026-12-09 : « On va garder les info dans son
// fichier correctif ») : sous sa référence, le nom que le lancement lui cherche — et non grisé faute d'identifiant de
// disque, qu'un jeu PC n'a pas.
func TestTheInstallationPatchOfAPCGameShowsInItsSettingsPage(t *testing.T) {
	server, _ := listingServer(t)
	server.config.JWTSecret = facadeTestSecret
	server.streamexIndexAt = time.Now()
	withDisks(server, testDisk(t, "Gamebox", true, "pc/Black Myth Wukong/Setup.exe"), testDisk(t, "Nuxbox", true))
	wukong := storage.RomID("pc", "Black Myth Wukong")
	patch := filepath.Join(paramsRoot, "patches", "pc", wukong, "settings.json")
	if err := os.MkdirAll(filepath.Dir(patch), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(patch, []byte(`{"name":"Black Myth Wukong","system":"Proton","values":{"windowsVersion":"win11"}}`), 0o644); err != nil {
		t.Fatal(err)
	}

	recorder := statusCall(t, server.retroRouter(), statusToken(t, "admin", auth.RoleAdmin), http.MethodGet, "/pc/roms/"+wukong+"/patch?disk=Nuxbox", nil)
	var answer struct {
		Data struct {
			GameID    string `json:"gameId"`
			Folder    string `json:"folder"`
			Installed *struct {
				Files []string `json:"files"`
			} `json:"installed"`
		} `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
		t.Fatalf("correctif depuis Nuxbox = %d %s", recorder.Code, recorder.Body.String())
	}
	if answer.Data.GameID != wukong || answer.Data.Folder != "patches/pc/"+wukong+"/" || answer.Data.Installed == nil ||
		len(answer.Data.Installed.Files) != 1 || answer.Data.Installed.Files[0] != "settings.json" {
		t.Fatalf("le correctif de son installation : %+v", answer.Data)
	}
}
