package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/libretro/cheats"
	"gameflex/metadata"
	"gameflex/storage"
)

// cheatsPeer — un pair qui prête les codes de ses jeux (`#884`, `#902`) : « Jeu.nes » dans sa bibliothèque, son dossier
// de codes rempli (la base de libretro, les codes du compte gino, un doublon). Son jeton de catalogue est `catalogue`,
// celui qui n'ouvre que ses consoles `consoles`.
func cheatsPeer(t *testing.T) (surface *httptest.Server, gameKey string) {
	t.Helper()
	peer, root := listingServer(t, "roms/nes/Jeu.nes")
	identity := newFakeIdentity(t, map[string]string{"catalogue": "catalog", "consoles": "devices"}, nil)
	peer.config = config.Config{CredentialURL: identity.URL, InternalSecret: federationTestInternal, JWTSecret: facadeTestSecret}

	gameKey = metadata.GameKey(filepath.Join(root, "roms", "nes", "Jeu.nes"), storage.RomID("nes", "Jeu.nes"))
	for name, text := range map[string]string{
		cheats.LibretroFile: "cheat0_desc = \"Vies\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"Temps\"\ncheat1_code = \"BBBB\"\n",
		"gino.txt":          "cheat0_desc = \"Doublon\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"Le sien\"\ncheat1_code = \"GGGG\"\n",
	} {
		writeUnder(t, cheats.Folder(root, "nes", gameKey), name, text)
	}

	surface = httptest.NewServer(http.StripPrefix("/api/v1/federation", peer.federationRouter()))
	t.Cleanup(surface.Close)

	return surface, gameKey
}

// cheatsClient — le kernel qui télécharge, le pair 3 dans son registre, et son propre « Jeu.nes » (`content` : le même
// jeu que chez le pair, ou un autre) ; ce qui y entre par son routeur, pour un joueur.
func cheatsClient(t *testing.T, link, token, content string) (root string, call func(method, path string) *httptest.ResponseRecorder) {
	t.Helper()
	root = t.TempDir()
	writeUnder(t, root, "roms/nes/Jeu.nes", content)
	client := &Server{storageRoot: root, config: config.Config{JWTSecret: facadeTestSecret}}
	client.serverRegistry.items = []federation.Entry{{ID: 3, Link: link, Token: token, Hostname: "ami"}}
	client.serverRegistry.fetchedAt = time.Now()
	router := client.retroRouter()
	player := statusToken(t, "joueur", auth.RoleAdmin+1)

	return root, func(method, path string) *httptest.ResponseRecorder {
		return statusCall(t, router, player, method, path, nil)
	}
}

// LES CODES D'UN JEU SE TÉLÉCHARGENT D'UN SERVEUR FÉDÉRÉ (le porteur, 2026-12-09 : « télécharger depuis (nom de la
// fédération) », et sa réponse : « Tous ses codes ») : toute la liste du pair, chaque code une fois, rangée dans
// `server-3.txt` sans le nom de ses comptes ; un nouveau téléchargement la remplace, libretro.txt n'y est pas touché.
func TestTheGameCheatsAreDownloadedFromAFederatedServer(t *testing.T) {
	surface, gameKey := cheatsPeer(t)
	root, call := cheatsClient(t, surface.URL, "catalogue", "x")
	download := "/nes/roms/" + storage.RomID("nes", "Jeu.nes") + "/cheats/download?source=server:3"

	recorder := call(http.MethodPost, download)
	var answer struct {
		Data cheats.State `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
		t.Fatalf("téléchargé = %d %s", recorder.Code, recorder.Body.String())
	}
	if got := answer.Data; got.Downloaded || got.Count != 3 || len(got.Files) != 1 || got.Files[0] != (cheats.StateFile{Name: "server-3.txt", Count: 3}) {
		t.Fatalf("l'état d'après : %+v", got)
	}
	dir := cheats.Folder(root, "nes", gameKey)
	text, err := os.ReadFile(filepath.Join(dir, "server-3.txt"))
	if err != nil || strings.Contains(string(text), "gino") || !strings.Contains(string(text), "Le sien") {
		t.Fatalf("server-3.txt : %q, %v", text, err)
	}

	// Un libretro.txt déjà là reste tel quel ; le fichier du serveur est remplacé entier.
	writeUnder(t, dir, cheats.LibretroFile, "cheat0_desc = \"Mien\"\ncheat0_code = \"LLLL\"\n")
	writeUnder(t, dir, "server-3.txt", "cheat0_desc = \"Ancien\"\ncheat0_code = \"OOOO\"\n")
	if got := call(http.MethodPost, download); got.Code != http.StatusOK {
		t.Fatalf("retéléchargé = %d %s", got.Code, got.Body.String())
	}
	list, _ := cheats.ReadFolder(dir)
	codes := []string{}
	for _, cheat := range list {
		codes = append(codes, cheat.Origin+":"+cheat.Code)
	}
	if strings.Join(codes, " ") != "libretro.txt:LLLL server-3.txt:AAAA server-3.txt:BBBB server-3.txt:GGGG" {
		t.Fatalf("le dossier d'après : %v", codes)
	}
}

// LES REFUS : un serveur qui n'a pas de codes pour ce jeu (un autre fichier, un autre `gameId`), qui refuse notre jeton,
// qui n'ouvre pas son catalogue, éteint, qui n'a pas la route, ou inconnu du registre. Rien ne s'écrit. Celui d'une autre
// version de la fédération n'est plus un pair (remote.CheckProtocol, à chaque lecture).
func TestTheFederatedCheatsRefusals(t *testing.T) {
	surface, _ := cheatsPeer(t)
	download := "/nes/roms/" + storage.RomID("nes", "Jeu.nes") + "/cheats/download?source=server:"
	older := chi.NewRouter()
	older.Options("/*", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
	olderPeer := httptest.NewServer(announcing(http.StripPrefix("/api/v1/federation", older)))
	t.Cleanup(olderPeer.Close)

	for _, test := range []struct {
		name, link, token, content, server string
		want                               int
		code                               string
	}{
		{"un autre jeu", surface.URL, "catalogue", "un autre contenu", "3", http.StatusNotFound, "peer_no_cheats"},
		{"un jeton qu'il ne connaît pas", surface.URL, "inconnu", "x", "3", http.StatusForbidden, "peer_denied"},
		{"un jeton qui n'ouvre que ses consoles", surface.URL, "consoles", "x", "3", http.StatusForbidden, "peer_denied"},
		{"un pair éteint", "http://127.0.0.1:1", "catalogue", "x", "3", http.StatusBadGateway, "peer_unreachable"},
		{"un pair sans la route", olderPeer.URL, "catalogue", "x", "3", http.StatusNotFound, "peer_cheats_not_lending"},
		{"un serveur inconnu", surface.URL, "catalogue", "x", "9", http.StatusNotFound, ""},
	} {
		root, call := cheatsClient(t, test.link, test.token, test.content)
		got := call(http.MethodPost, download+test.server)
		if got.Code != test.want || !strings.Contains(got.Body.String(), test.code) {
			t.Errorf("%s = %d %s, attendu %d %s", test.name, got.Code, got.Body.String(), test.want, test.code)
		}
		if entries, _ := os.ReadDir(filepath.Join(root, "cheats")); len(entries) != 0 {
			t.Errorf("%s : un dossier de codes écrit", test.name)
		}
	}
}

// LA ROUTE PRÊTÉE ELLE-MÊME : la portée du catalogue, un `gameId` qui ne désigne qu'un dossier, une liste vide pour un
// jeu sans codes.
func TestTheLentCheatsRoute(t *testing.T) {
	surface, gameKey := cheatsPeer(t)
	get := func(token, path string) (int, string) {
		t.Helper()
		request, _ := http.NewRequest(http.MethodGet, surface.URL+"/api/v1/federation/cheats/"+path, nil)
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		body, _ := io.ReadAll(response.Body)

		return response.StatusCode, string(body)
	}

	if code, body := get("catalogue", "nes/"+gameKey); code != http.StatusOK || strings.Contains(body, "gino") || strings.Count(body, `"code"`) != 3 {
		t.Fatalf("les codes prêtés = %d %s", code, body)
	}
	if code, body := get("catalogue", "nes/crc-00000000"); code != http.StatusOK || !strings.Contains(body, `"data":[]`) {
		t.Fatalf("un jeu sans codes = %d %s", code, body)
	}
	for _, test := range []struct {
		token, path string
		want        int
	}{
		{"", "nes/" + gameKey, http.StatusUnauthorized},
		{"consoles", "nes/" + gameKey, http.StatusForbidden},
		{"catalogue", "nes/.cache", http.StatusBadRequest},
		// Le routeur nettoie le chemin (net/http) : `..` n'atteint jamais le handler.
		{"catalogue", "nes/..", http.StatusNotFound},
		{"catalogue", "inconnue/" + gameKey, http.StatusBadRequest},
	} {
		if code, body := get(test.token, test.path); code != test.want {
			t.Errorf("%q %s = %d %s, attendu %d", test.token, test.path, code, body, test.want)
		}
	}
}
