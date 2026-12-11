package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"gameflex/kernel/internal/auth"
	"gameflex/libretro/cheats"
	"gameflex/metadata"
	"gameflex/storage"
)

// LES CODES D'UN JEU (chantier 102, lot 2), par le vrai routeur : à tout joueur, l'état de son dossier — les fichiers
// lus dans l'ordre (libretro.txt d'abord), leurs codes, chaque code compté une fois ; le téléchargement refusé pour un
// émulateur qui n'applique pas de codes.
func TestTheGameCheatsAreReadForEveryPlayer(t *testing.T) {
	server, root := listingServer(t, "roms/ps5/Final Fantasy XVI/eboot.bin", "roms/nes/Jeu.nes")
	server.config.JWTSecret = facadeTestSecret
	router := server.retroRouter()
	player := statusToken(t, "ami", auth.RoleAdmin+1)
	nes := "/nes/roms/" + storage.RomID("nes", "Jeu.nes") + "/cheats"
	type state struct {
		Data cheats.State `json:"data"`
	}
	read := func() cheats.State {
		t.Helper()
		recorder := statusCall(t, router, player, http.MethodGet, nes, nil)
		var answer state
		if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
			t.Fatalf("codes = %d %s", recorder.Code, recorder.Body.String())
		}
		return answer.Data
	}

	if got := read(); !got.Supported || got.Downloaded || got.Count != 0 || len(got.Files) != 0 {
		t.Fatalf("un dossier vide : %+v", got)
	}

	dir := cheats.Folder(root, "nes", metadata.GameKey(filepath.Join(root, "roms", "nes", "Jeu.nes"), storage.RomID("nes", "Jeu.nes")))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{
		cheats.LibretroFile: "cheat0_desc = \"A\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"B\"\ncheat1_code = \"BBBB\"\n",
		"gino.txt":          "cheat0_desc = \"Doublon\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"G\"\ncheat1_code = \"GGGG\"\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got := read()
	want := []cheats.StateFile{{Name: cheats.LibretroFile, Count: 2}, {Name: "gino.txt", Count: 1}}
	if !got.Supported || !got.Downloaded || got.Libretro != 2 || got.Count != 3 || len(got.Files) != 2 || got.Files[0] != want[0] || got.Files[1] != want[1] {
		t.Fatalf("le dossier : %+v", got)
	}

	ps5 := "/ps5/roms/" + storage.RomID("ps5", "Final Fantasy XVI") + "/cheats"
	if recorder := statusCall(t, router, player, http.MethodPost, ps5+"/download", nil); recorder.Code != http.StatusConflict {
		t.Fatalf("une console sans codes = %d %s, attendu 409", recorder.Code, recorder.Body.String())
	}
	if recorder := statusCall(t, router, player, http.MethodPost, "/nes/roms/"+storage.RomID("nes", "Jeu.nes")+"/cheats/download?core=flycast", nil); recorder.Code != http.StatusConflict {
		t.Fatalf("un cœur inerte = %d, attendu 409", recorder.Code)
	}
	if got := statusCall(t, router, "", http.MethodGet, nes, nil).Code; got != http.StatusUnauthorized {
		t.Fatalf("sans jeton = %d, attendu 401", got)
	}
}

// LES CODES HORS D'UNE PARTIE (`#902`), par le vrai routeur : la liste du compte, un code ajouté à son fichier (éteint,
// ce qu'il a allumé reste allumé), les refus (vide, déjà là, une console sans codes), et un code retiré par son seul
// auteur.
func TestTheGameCheatCodesAreAddedAndRemovedOutsideAGame(t *testing.T) {
	server, root := listingServer(t, "roms/ps5/Final Fantasy XVI/eboot.bin", "roms/nes/Jeu.nes")
	server.config.JWTSecret = facadeTestSecret
	router := server.retroRouter()
	ami := statusToken(t, "ami", auth.RoleAdmin+1)
	gino := statusToken(t, "gino", auth.RoleAdmin+1)
	reference := storage.RomID("nes", "Jeu.nes")
	codes := "/nes/roms/" + reference + "/cheats/codes"
	gameKey := metadata.GameKey(filepath.Join(root, "roms", "nes", "Jeu.nes"), reference)
	dir := cheats.Folder(root, "nes", gameKey)
	type list struct {
		Data []cheats.Cheat `json:"data"`
	}
	call := func(token, method, path string, body any, want int) []cheats.Cheat {
		t.Helper()
		recorder := statusCall(t, router, token, method, path, body)
		if recorder.Code != want {
			t.Fatalf("%s %s = %d %s, attendu %d", method, path, recorder.Code, recorder.Body.String(), want)
		}
		var answer list
		_ = json.Unmarshal(recorder.Body.Bytes(), &answer)
		return answer.Data
	}

	if got := call(ami, http.MethodGet, codes, nil, http.StatusOK); got == nil || len(got) != 0 {
		t.Fatalf("un dossier vide : %#v", got)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, cheats.LibretroFile), []byte("cheat0_desc = \"A\"\ncheat0_code = \"AAAA\"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	activation := cheats.ActivationFile(filepath.Join(root, "saves"), "ami", "nes", gameKey)
	if err := cheats.WriteActivation(activation, []string{"AAAA"}); err != nil {
		t.Fatal(err)
	}

	got := call(ami, http.MethodPost, codes, map[string]string{"code": "0001\n0002", "description": "Le mien"}, http.StatusOK)
	if len(got) != 2 || !got[0].Enabled || got[1].Code != "0001+0002" || got[1].Enabled || !got[1].Mine || got[1].Origin != "ami.txt" {
		t.Fatalf("ajouté : %+v", got)
	}
	call(ami, http.MethodPost, codes, map[string]string{"code": "0001+0002"}, http.StatusConflict)
	call(ami, http.MethodPost, codes, map[string]string{"code": "AAAA"}, http.StatusConflict)
	call(ami, http.MethodPost, codes, map[string]string{"code": " \n "}, http.StatusBadRequest)
	call(ami, http.MethodPost, "/ps5/roms/"+storage.RomID("ps5", "Final Fantasy XVI")+"/cheats/codes", map[string]string{"code": "AAAA"}, http.StatusConflict)

	// gino voit le code d'ami, pas à lui, et ne le retire pas ; ami ne retire pas celui de la base.
	if got := call(gino, http.MethodGet, codes, nil, http.StatusOK); len(got) != 2 || got[0].Enabled || got[1].Mine {
		t.Fatalf("gino : %+v", got)
	}
	call(gino, http.MethodDelete, codes+"?code=0001%2B0002", nil, http.StatusNotFound)
	call(ami, http.MethodDelete, codes+"?code=AAAA", nil, http.StatusNotFound)

	got = call(ami, http.MethodDelete, codes+"?code=0001%2B0002", nil, http.StatusOK)
	if len(got) != 1 || got[0].Code != "AAAA" || !got[0].Enabled {
		t.Fatalf("retiré : %+v", got)
	}
	if _, err := os.Stat(filepath.Join(dir, "ami.txt")); !os.IsNotExist(err) {
		t.Fatalf("ami.txt devrait être retiré : %v", err)
	}
	call("", http.MethodGet, codes, nil, http.StatusUnauthorized)
}
