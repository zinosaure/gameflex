package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/retro_files"
	"gameflex/resources"
	"gameflex/storage"
	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// CE QUE L'ON FAIT D'UNE ARCHIVE qui arrive d'un pair : un cœur la refuse ; LE BIOS DE LA NEO-GEO EN EST UNE, et le registre
// l'attend ainsi (`neogeo.zip`) ; un dump de BIOS en dossier se déplie. Un jeu n'en prend plus (`#998`) : un `.zip` est la
// forme normale d'une ROM, que les cœurs lisent telle quelle.
func TestWhatIsDoneWithAnArchive(t *testing.T) {
	for _, check := range []struct {
		section, name string
		want          zipPolicy
	}{
		{"cores", "fceumm", zipRefuse}, {"bios", "neogeo.zip", zipKeep}, {"bios", "NEOGEO.ZIP", zipKeep}, {"bios", "scph10000", zipExpand}, {"bios", "dc_boot.bin", zipExpand},
	} {
		if got := zipPolicyFor(check.section, check.name); got != check.want {
			t.Errorf("zipPolicyFor(%q, %q) = %d, attendu %d", check.section, check.name, got, check.want)
		}
	}
}

// UN JEU D'UN JUMEAU ARRIVE FICHIER PAR FICHIER (`#998`), par les deux vrais routeurs : un dossier avec ses sous-dossiers, un
// jeu d'un fichier qui est un zip, gardé tel quel ; sous le nom qu'ils ont chez lui, donc sous le même identifiant. Déjà là,
// 409 ; inconnu du pair, 404, et rien ne reste derrière.
func TestATwinsGameIsCopiedFileByFile(t *testing.T) {
	peer, root := listingServer(t, "roms/gba/Metroid Fusion (Europe) (En,Fr).zip")
	big := bytes.Repeat([]byte("0123456789abcdef"), 5<<20/16)
	for name, data := range map[string][]byte{"eboot.bin": big, "sce_sys/param.json": []byte("{}")} {
		path := filepath.Join(root, "roms", "ps5", "Astro Bot", name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	identity := newFakeIdentity(t, map[string]string{"catalogue": "catalog"}, nil)
	peer.config = config.Config{CredentialURL: identity.URL, InternalSecret: federationTestInternal, JWTSecret: facadeTestSecret}
	asked := []string{}
	surface := httptest.NewServer(http.StripPrefix("/api/v1/federation", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.Path)
		peer.federationRouter().ServeHTTP(w, r)
	})))
	t.Cleanup(surface.Close)
	client, _ := sheetClient(t, surface.URL, "catalogue")
	router := chi.NewRouter()
	router.Post("/servers/{id}/storage/{section}", client.handleRemoteStorageImport)
	take := func(consoleID, reference string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/servers/3/storage/roms",
			strings.NewReader(fmt.Sprintf(`{"consoleId":%q,"reference":%q,"title":"Un titre"}`, consoleID, reference))))

		return recorder
	}

	astro := storage.RomID("ps5", "Astro Bot")
	if got := take("ps5", astro); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"name":"Astro Bot"`) {
		t.Fatalf("le jeu-dossier = %d %s", got.Code, got.Body.String())
	}
	if data, err := os.ReadFile(filepath.Join(client.storageRoot, "roms/ps5/Astro Bot/eboot.bin")); err != nil || !bytes.Equal(data, big) {
		t.Fatalf("eboot.bin : %d octets (%v)", len(data), err)
	}
	if data, err := os.ReadFile(filepath.Join(client.storageRoot, "roms/ps5/Astro Bot/sce_sys/param.json")); err != nil || string(data) != "{}" {
		t.Fatalf("param.json : %q (%v)", data, err)
	}
	if got := take("gba", storage.RomID("gba", "Metroid Fusion (Europe) (En,Fr).zip")); got.Code != http.StatusOK {
		t.Fatalf("un jeu qui est un zip = %d %s", got.Code, got.Body.String())
	}
	if info, err := os.Stat(filepath.Join(client.storageRoot, "roms/gba/Metroid Fusion (Europe) (En,Fr).zip")); err != nil || info.IsDir() {
		t.Fatalf("il n'est pas resté un fichier : %v", err)
	}
	for _, path := range asked {
		if path == "/roms/ps5/"+astro {
			t.Fatalf("le jeu entier est encore demandé, en archive : %s", path)
		}
	}
	if left, _ := filepath.Glob(filepath.Join(client.storageRoot, "roms/*/.*")); len(left) != 0 {
		t.Fatalf("la copie a laissé %v", left)
	}

	if got := take("ps5", astro); got.Code != http.StatusConflict || !strings.Contains(got.Body.String(), "already_installed") {
		t.Fatalf("un jeu déjà là = %d %s", got.Code, got.Body.String())
	}
	if got := take("snes", storage.RomID("snes", "Inconnu.sfc")); got.Code != http.StatusNotFound || !strings.Contains(got.Body.String(), "game_not_found") {
		t.Fatalf("un jeu que le pair n'a pas = %d %s", got.Code, got.Body.String())
	}
	if _, err := os.Stat(filepath.Join(client.storageRoot, "roms/snes")); !os.IsNotExist(err) {
		t.Fatal("un refus a laissé le dossier de sa console")
	}
}

// UNE COPIE ARRÊTÉE EN ROUTE SE VOIT SUR SON JEU, ET S'EFFACE (issue #185) : la liste du jumeau dit ce qui en est descendu, la
// ligne d'un autre jeu ne dit rien ; effacée, il n'en reste rien sur le disque. Une ressource externe de même.
func TestAStoppedCopyShowsOnItsGame(t *testing.T) {
	peer := newFakePeer(t, "marc", map[string][]listing.Item{"ps5": {{ID: "uuid-astro", Name: "Astro Bot", Dir: true}, {ID: "uuid-autre", Name: "Autre"}}}, nil)
	server := serverWithPeer(t, peer)
	server.storageRoot = t.TempDir()
	withDisks(server)
	withShare(t, server, &shareInMemory{name: "NAS", files: map[string]string{"roms/nes/Zelda.nes": "ZELDA"}})
	_, catalog, _ := server.externalResources()
	views, _ := catalog.Views()
	share, zelda := views[0].ID, storage.RomID("nes", "Zelda.nes")

	stopped := func(consoleID, name, key string) string {
		t.Helper()
		work := filepath.Join(server.storageRoot, "roms", consoleID, "."+name+".part")
		for file, content := range map[string]string{
			"copy.json":       fmt.Sprintf(`{"origin":%q,"manifest":{"name":%q,"files":[{"path":"a","size":10},{"path":"b","size":90}]}}`, key, name),
			"files/a":         "0123456789",
			"parts/données/b": "01234",
		} {
			if err := os.MkdirAll(filepath.Dir(filepath.Join(work, file)), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(work, file), []byte(content), 0o644); err != nil {
				t.Fatal(err)
			}
		}

		return work
	}
	copies := []string{
		stopped("ps5", "Astro Bot", remote.Peer{Link: peer.URL}.GameKey("ps5", "uuid-astro")),
		stopped("nes", "Zelda.nes", resources.GameKey(share, "nes", zelda)),
	}
	entry := server.serverRegistry.items[0]
	paused := func() map[string]*gamecopy.Paused {
		t.Helper()
		found := map[string]*gamecopy.Paused{}
		for _, list := range []func(http.ResponseWriter){
			func(w http.ResponseWriter) {
				server.writePeerRoms(context.Background(), w, entry, "ps5", "", server.pausedCopies("ps5"))
			},
			func(w http.ResponseWriter) {
				server.serveResourceRoms(w, httptest.NewRequest(http.MethodGet, "/", nil), strconv.FormatInt(share, 10), "nes", "")
			},
		} {
			recorder := httptest.NewRecorder()
			list(recorder)
			var answer struct {
				Data []retro_files.RomEntry `json:"data"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || len(answer.Data) == 0 {
				t.Fatalf("la liste = %d %s", recorder.Code, recorder.Body.String())
			}
			for _, rom := range answer.Data {
				found[rom.Title] = rom.Paused
			}
		}

		return found
	}
	before := paused()
	for _, title := range []string{"Astro Bot", "Zelda"} {
		if held := before[title]; held == nil || held.Received != 15 || held.Total != 100 {
			t.Errorf("%s = %+v, attendu 15 sur 100", title, held)
		}
	}
	if before["Autre"] != nil {
		t.Errorf("un jeu qu'on n'a pas commencé = %+v", before["Autre"])
	}

	router := chi.NewRouter()
	router.Delete("/servers/{id}/storage/roms", server.handleRemoteCopyDiscard)
	router.Delete("/resources/{id}/storage/roms", server.handleResourceCopyDiscard)
	for _, target := range []string{
		"/servers/3/storage/roms?consoleId=ps5&reference=uuid-astro",
		fmt.Sprintf("/resources/%d/storage/roms?consoleId=nes&reference=%s", share, url.QueryEscape(resources.Reference(share, zelda))),
	} {
		recorder := httptest.NewRecorder()
		if router.ServeHTTP(recorder, httptest.NewRequest(http.MethodDelete, target, nil)); recorder.Code != http.StatusOK {
			t.Errorf("DELETE %s = %d %s", target, recorder.Code, recorder.Body.String())
		}
	}
	for _, target := range []string{"/servers/3/storage/roms?consoleId=../../etc&reference=x", "/servers/9/storage/roms?consoleId=ps5&reference=x"} {
		recorder := httptest.NewRecorder()
		if router.ServeHTTP(recorder, httptest.NewRequest(http.MethodDelete, target, nil)); recorder.Code == http.StatusOK {
			t.Errorf("DELETE %s = %d, attendu un refus", target, recorder.Code)
		}
	}
	for title, held := range paused() {
		if held != nil {
			t.Errorf("%s, une fois effacé = %+v", title, held)
		}
	}
	for _, work := range copies {
		if _, err := os.Stat(work); !os.IsNotExist(err) {
			t.Errorf("%s est resté (%v)", work, err)
		}
	}
}
