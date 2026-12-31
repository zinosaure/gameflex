package federation

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gameflex/storage/gamecopy"
	"gameflex/storage/remote"
)

// cutting — une réponse coupée net après `left` octets : le fil se rompt, l'autre ne reçoit jamais la fin.
type cutting struct {
	http.ResponseWriter
	left int
}

func (w *cutting) Write(data []byte) (int, error) {
	if len(data) > w.left {
		_, _ = w.ResponseWriter.Write(data[:w.left])
		w.ResponseWriter.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	}
	w.left -= len(data)

	return w.ResponseWriter.Write(data)
}

// copied — ce qu'un kernel fait d'un jeu d'un jumeau : lire son manifeste, puis le copier.
func copied(from gamecopy.Origin, target string) error {
	manifest, err := from.Manifest(context.Background())
	if err == nil {
		_, err = gamecopy.Copy(context.Background(), from, manifest, target, gamecopy.Options{Origin: "jumeau"})
	}

	return err
}

// UN JEU D'UN JUMEAU SE COPIE PAR LES VRAIES ROUTES (`#998`), du client à la garde : un nom avec des espaces, un « % » et un
// accent, un sous-dossier, un gros fichier coupé deux fois en route et repris où il en était.
func TestATwinCopiesAGameThroughTheRoutes(t *testing.T) {
	game := filepath.Join(t.TempDir(), "Astro Bot")
	files := map[string][]byte{"eboot.bin": bytes.Repeat([]byte("0123456789abcdef"), 6<<20/16), "données/niveau 100% #1.dat": []byte("niveau")}
	for name, data := range files {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(game, name)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(game, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	cuts, asked := 2, []string{}
	handler := Handler(&fakeHost{game: game})
	peer := httptest.NewServer(http.StripPrefix(Prefix, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/files/eboot.bin") {
			asked = append(asked, r.Header.Get("Range"))
			if cuts > 0 {
				cuts--
				w = &cutting{ResponseWriter: w, left: 1 << 20}
			}
		}
		handler.ServeHTTP(w, r)
	})))
	t.Cleanup(peer.Close)
	client, err := remote.New(peer.URL, twinToken)
	if err != nil {
		t.Fatal(err)
	}

	target := filepath.Join(t.TempDir(), "roms", "ps5", "Astro Bot")
	if err := copied(client.GameOrigin("ps5", "astro"), target); err != nil {
		t.Fatal(err)
	}
	for name, data := range files {
		if got, err := os.ReadFile(filepath.Join(target, name)); err != nil || !bytes.Equal(got, data) {
			t.Errorf("%s : %d octets (%v)", name, len(got), err)
		}
	}
	if len(asked) != 3 || asked[0] != "" || !strings.HasPrefix(asked[1], "bytes=") || asked[1] == asked[2] {
		t.Fatalf("les demandes du gros fichier : %q", asked)
	}
}

// CE QUI NE SE DONNE PAS SE DIT, et arrête la copie tout de suite : un jeu inconnu, un jeu qui se joue chez lui seulement, le
// jeton d'un compte (l'échange est au jumelage), un jeton révoqué.
func TestWhatIsNotLentIsSaid(t *testing.T) {
	host := &fakeHost{game: t.TempDir()}
	peer := httptest.NewServer(http.StripPrefix(Prefix, Handler(host)))
	t.Cleanup(peer.Close)
	for _, check := range []struct {
		token, ref, code string
		status           int
	}{
		{twinToken, "inconnu", "game_not_found", http.StatusNotFound},
		{twinToken, "steam", "not_downloadable", http.StatusForbidden},
		{accountToken, "astro", "exchange_only", http.StatusForbidden},
		{"inconnu", "astro", "token_refused", http.StatusUnauthorized},
	} {
		for _, path := range []string{"", "/manifest", "/files/eboot.bin", "/sums/eboot.bin", "/pack"} {
			method := http.MethodGet
			if path == "/pack" {
				method = http.MethodPost
			}
			if recorder := call(host, method, "/roms/ps5/"+check.ref+path, check.token, `{"files":["eboot.bin"]}`, nil); recorder.Code != check.status || refusal(t, recorder) != check.code {
				t.Errorf("%s%s, jeton %s : %d %s", check.ref, path, check.token, recorder.Code, recorder.Body.String())
			}
		}
		client, err := remote.New(peer.URL, check.token)
		if err != nil {
			t.Fatal(err)
		}
		target := filepath.Join(t.TempDir(), "ps5", "Jeu")
		if err := copied(client.GameOrigin("ps5", check.ref), target); !errors.Is(err, gamecopy.ErrFinal) {
			t.Errorf("%s, jeton %s : %v, attendu un refus définitif", check.ref, check.token, err)
		}
	}
	if recorder := call(host, http.MethodGet, "/roms/ps5/astro/files/..%2F..%2Fetc%2Fpasswd", twinToken, "", nil); recorder.Code != http.StatusNotFound {
		t.Errorf("un chemin qui remonte : %d %s", recorder.Code, recorder.Body.String())
	}
	if recorder := call(host, http.MethodPost, "/roms/ps5/astro/pack", twinToken, `{"files":["../../etc/passwd","/etc/passwd","absent.bin"]}`, nil); recorder.Code != http.StatusOK || recorder.Body.Len() != 0 {
		t.Errorf("un paquet de chemins qui remontent : %d %q", recorder.Code, recorder.Body.String())
	}
	if recorder := call(host, http.MethodPost, "/roms/ps5/astro/pack", twinToken, "pas du JSON", nil); recorder.Code != http.StatusBadRequest || refusal(t, recorder) != "bad_request" {
		t.Errorf("une demande illisible : %d %s", recorder.Code, recorder.Body.String())
	}
}

// PAR UN RELAIS (chantier 83), LE MÊME JEU SE REPREND DE MÊME : la demande de reprise passe, et le 206 revient avec son
// `Content-Range` ; sans eux, une coupure ferait tout redescendre.
func TestARelayedGameResumesToo(t *testing.T) {
	game := filepath.Join(t.TempDir(), "Astro Bot")
	big := bytes.Repeat([]byte("0123456789abcdef"), 5<<20/16)
	if err := os.MkdirAll(game, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(game, "eboot.bin"), big, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(game, "param.json"), []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	origin := httptest.NewServer(http.StripPrefix(Prefix, Handler(&fakeHost{game: game})))
	t.Cleanup(origin.Close)
	there, err := remote.New(origin.URL, twinToken)
	if err != nil {
		t.Fatal(err)
	}
	cuts, packs, resumed := 1, 0, []string{}
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		response, err := there.Forward(r, strings.TrimPrefix(r.URL.EscapedPath(), remote.RelayPrefix+"7"))
		if err != nil {
			t.Errorf("%s : %v", r.URL.Path, err)
			w.WriteHeader(http.StatusBadGateway)

			return
		}
		defer response.Body.Close()
		remote.Announce(w.Header())
		if strings.HasSuffix(r.URL.Path, "/pack") {
			packs++
		}
		if strings.HasSuffix(r.URL.Path, "/files/eboot.bin") {
			resumed = append(resumed, r.Header.Get("Range"))
			if cuts > 0 {
				cuts--
				w = &cutting{ResponseWriter: w, left: 1 << 20}
			}
		}
		remote.PassThrough(w, r, response)
	}))
	t.Cleanup(relay.Close)
	client, err := remote.New(remote.RelayLink(relay.URL, 7), "notre-jeton-chez-le-relais")
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	if err := copied(client.GameOrigin("ps5", "astro"), target); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(target, "eboot.bin")); err != nil || !bytes.Equal(got, big) {
		t.Fatalf("eboot.bin : %d octets (%v)", len(got), err)
	}
	if len(resumed) != 2 || !strings.HasPrefix(resumed[1], "bytes=") {
		t.Fatalf("les demandes au relais : %q", resumed)
	}
	// Ses petits fichiers passent par le relais aussi, en un paquet.
	if got, err := os.ReadFile(filepath.Join(target, "param.json")); err != nil || string(got) != "{}" || packs != 1 {
		t.Fatalf("param.json : %q (%v), %d paquet(s)", got, err, packs)
	}
}

// UNE RÉPONSE QUI SE CALCULE LONGTEMPS NE SE TAIT PAS : des espaces la précèdent, qu'un JSON ignore ; un échec se lit alors dans
// l'enveloppe, et garde son statut quand rien n'est encore parti.
func TestASlowAnswerShowsItIsStillThere(t *testing.T) {
	before := stillThere
	stillThere = 5 * time.Millisecond
	t.Cleanup(func() { stillThere = before })
	answer := func(took time.Duration, err error) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		patiently(recorder, func() (any, error) {
			time.Sleep(took)

			return map[string]string{"sha256": "abc"}, err
		}, lendRefused)

		return recorder
	}
	slow := answer(60*time.Millisecond, nil)
	var envelope struct {
		Data struct {
			SHA256 string `json:"sha256"`
		} `json:"data"`
	}
	if err := json.Unmarshal(slow.Body.Bytes(), &envelope); err != nil || envelope.Data.SHA256 != "abc" || !strings.HasPrefix(slow.Body.String(), "  ") || !slow.Flushed {
		t.Fatalf("réponse lente = %q (%v)", slow.Body.String(), err)
	}
	if quick := answer(0, nil); strings.HasPrefix(quick.Body.String(), " ") || quick.Code != http.StatusOK {
		t.Fatalf("réponse immédiate = %d %q", quick.Code, quick.Body.String())
	}
	if refused := answer(0, os.ErrNotExist); refused.Code != http.StatusNotFound || refusal(t, refused) != "game_not_found" {
		t.Fatalf("refus immédiat = %d %s", refused.Code, refused.Body.String())
	}
	if late := answer(60*time.Millisecond, errors.New("disque débranché")); late.Code != http.StatusOK || refusal(t, late) != "storage_failed" {
		t.Fatalf("échec tardif = %d %s", late.Code, late.Body.String())
	}
}
