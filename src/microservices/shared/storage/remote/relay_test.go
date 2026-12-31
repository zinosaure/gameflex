package remote

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"gameflex/storage/gamecopy"
)

// LE RELAIS D'UN JEU : le fichier du pair passe tel quel, sous son nom, entier ou repris (issue #185) ; un refus se rend avant
// le premier octet, avec son statut ; un pair qui coupe en route se dit, pour que le navigateur ne range pas un jeu tronqué.
func TestRelayPasseLeFichierEtDitSesRefus(t *testing.T) {
	denied := false
	game := filepath.Join(t.TempDir(), "Pokémon Rouge.gb")
	if err := os.WriteFile(game, []byte("le jeu entier"), 0o644); err != nil {
		t.Fatal(err)
	}
	peerServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		Announce(w.Header())
		switch {
		case denied:
			w.WriteHeader(http.StatusForbidden)
		case r.URL.Path == "/api/v1/federation/roms/gbc/rouge":
			shelf, err := gamecopy.Local(game)
			if err == nil {
				err = gamecopy.Download(w, r, shelf)
			}
			if err != nil {
				t.Error(err)
			}
		case r.URL.Path == "/api/v1/federation/roms/gbc/coupe":
			w.Header().Set("Content-Length", "100")
			_, _ = w.Write([]byte("le début"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer peerServer.Close()

	peer := Peer{ID: 7, Link: peerServer.URL, Token: "jeton"}
	relay := func(reference string, headers ...string) (*httptest.ResponseRecorder, error) {
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		for index := 0; index < len(headers); index += 2 {
			request.Header.Set(headers[index], headers[index+1])
		}
		response := httptest.NewRecorder()

		return response, Relay(response, request, peer, "gbc", reference)
	}

	whole, err := relay("rouge")
	if err != nil {
		t.Fatal(err)
	}
	if whole.Code != http.StatusOK || whole.Body.String() != "le jeu entier" || whole.Header().Get("Accept-Ranges") != "bytes" ||
		whole.Header().Get("Content-Disposition") != "attachment; filename*=utf-8''Pok%C3%A9mon%20Rouge.gb" {
		t.Fatalf("relais = %d %q, %v", whole.Code, whole.Body.String(), whole.Header())
	}
	rest, err := relay("rouge", "Range", "bytes=7-", "If-Range", whole.Header().Get("ETag"))
	if err != nil {
		t.Fatal(err)
	}
	if rest.Code != http.StatusPartialContent || rest.Body.String() != "entier" || rest.Header().Get("Content-Range") != "bytes 7-12/13" {
		t.Fatalf("reprise = %d %q, %v", rest.Code, rest.Body.String(), rest.Header())
	}
	if again, err := relay("rouge", "Range", "bytes=7-", "If-Range", `"un autre fichier"`); err != nil || again.Code != http.StatusOK || again.Body.String() != "le jeu entier" {
		t.Fatalf("un jeu changé depuis = %v, %d %q, attendu entier", err, again.Code, again.Body.String())
	}

	var refused *StatusError
	if _, err := relay("coupe"); err == nil || errors.As(err, &refused) {
		t.Errorf("un pair qui coupe en route : %v, attendu l'erreur de lecture", err)
	}
	if _, err := relay("absent"); !errors.As(err, &refused) || refused.Status != http.StatusBadGateway {
		t.Errorf("un fichier que le pair ne rend plus : %v, attendu 502", err)
	}
	denied = true
	if _, err := relay("rouge"); !errors.As(err, &refused) || refused.Status != http.StatusForbidden {
		t.Errorf("un pair qui refuse : %v, attendu 403", err)
	}
	if got := Refusal(errors.New("injoignable")); got.Status != http.StatusBadGateway {
		t.Errorf("un pair éteint : %d, attendu 502", got.Status)
	}
	// Une autre version de la fédération : 409, et le côté à mettre à jour.
	if got := Refusal(ErrPeerOutdated); got.Status != http.StatusConflict || got.Code != "peerOutdated" {
		t.Errorf("un pair d'une autre version : %d %q, attendu 409 peerOutdated", got.Status, got.Code)
	}
	if got := Refusal(unknownGame); got.Status != http.StatusNotFound {
		t.Errorf("un refus déjà nommé se rend tel quel : %d, attendu 404", got.Status)
	}
}

// LA FICHE ET UNE IMAGE D'UN JEU D'UN PAIR (chantier 57) passent telles quelles — leur statut, leur type, leur ETag, et
// un 304 quand l'ETag est encore le bon — ; un refus se rend avant le premier octet : 403 pour un jeton refusé, 404
// pour un pair qui ne prête pas cette fiche (une version plus ancienne n'a pas la route), 502 pour un pair muet.
func TestRelayMetadataPasseLaFicheEtDitSesRefus(t *testing.T) {
	answer := http.StatusOK
	peerServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		Announce(w.Header())
		if answer != http.StatusOK {
			w.WriteHeader(answer)

			return
		}
		switch r.URL.RequestURI() {
		case "/api/v1/federation/metadata/ps3/jeu":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"data":{"gameId":"BLES01269"}}`))
		case "/api/v1/federation/metadata/ps3/jeu/images/cover?w=256":
			w.Header().Set("ETag", `"v1"`)
			w.Header().Set("Cache-Control", "private, no-cache")
			if r.Header.Get("If-None-Match") == `"v1"` {
				w.WriteHeader(http.StatusNotModified)

				return
			}
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write([]byte("jpeg"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer peerServer.Close()
	peer := Peer{ID: 3, Link: peerServer.URL, Token: "jeton"}

	sheet := httptest.NewRecorder()
	if err := RelayMetadata(sheet, httptest.NewRequest(http.MethodGet, "/", nil), peer, "ps3", "jeu"); err != nil {
		t.Fatal(err)
	}
	if sheet.Code != http.StatusOK || sheet.Body.String() != `{"success":true,"data":{"gameId":"BLES01269"}}` || sheet.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("la fiche relayée = %d %q %v", sheet.Code, sheet.Body.String(), sheet.Header())
	}
	cover := httptest.NewRecorder()
	if err := RelayImage(cover, httptest.NewRequest(http.MethodGet, "/?w=256", nil), peer, "ps3", "jeu", "cover"); err != nil {
		t.Fatal(err)
	}
	if cover.Code != http.StatusOK || cover.Body.String() != "jpeg" || cover.Header().Get("ETag") != `"v1"` || cover.Header().Get("Cache-Control") != "private, no-cache" {
		t.Fatalf("l'image relayée = %d %q %v", cover.Code, cover.Body.String(), cover.Header())
	}
	revalidating := httptest.NewRequest(http.MethodGet, "/?w=256", nil)
	revalidating.Header.Set("If-None-Match", `"v1"`)
	unchanged := httptest.NewRecorder()
	if err := RelayImage(unchanged, revalidating, peer, "ps3", "jeu", "cover"); err != nil || unchanged.Code != http.StatusNotModified || unchanged.Body.Len() != 0 {
		t.Fatalf("revalidée = %d %q (%v), attendu 304", unchanged.Code, unchanged.Body.String(), err)
	}

	var refused *StatusError
	for status, want := range map[int]int{http.StatusUnauthorized: http.StatusForbidden, http.StatusForbidden: http.StatusForbidden,
		http.StatusNotFound: http.StatusNotFound, http.StatusMethodNotAllowed: http.StatusNotFound, http.StatusInternalServerError: http.StatusBadGateway} {
		answer = status
		if err := RelayMetadata(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil), peer, "ps3", "jeu"); !errors.As(err, &refused) || refused.Status != want {
			t.Errorf("le pair répond %d : %v, attendu %d", status, err, want)
		}
	}
	silent := Peer{ID: 3, Link: "http://127.0.0.1:1", Token: "jeton"}
	if err := RelayImage(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil), silent, "ps3", "jeu", "cover"); !errors.As(err, &refused) || refused.Status != http.StatusBadGateway {
		t.Errorf("un pair éteint : %v, attendu 502", err)
	}
}

// LE RELAIS DE LA FÉDÉRATION (chantier 83) : l'adresse d'un serveur relayé est sous celle du relais, et son
// identifiant, négatif, ne heurte jamais celui d'un pair direct.
func TestARelayedServerLivesUnderItsRelay(t *testing.T) {
	if got := RelayLink("https://ami.example/", 3); got != "https://ami.example/api/v1/federation/relay/3" {
		t.Fatalf("RelayLink = %q", got)
	}
	if got := RelayID(2, 3); got != -2_000_003 {
		t.Fatalf("RelayID = %d", got)
	}
	if RelayID(2, 3) == RelayID(3, 2) {
		t.Fatal("deux serveurs relayés différents ont le même identifiant")
	}
}
