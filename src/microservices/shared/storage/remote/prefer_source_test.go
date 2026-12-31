package remote

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// La source choisie (chantier 61) part en `?source=` avec chaque fichier demandé ; sans choix, rien n'est ajouté.
func TestPreferSourceAsksForTheChosenSource(t *testing.T) {
	asked := ""
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = r.URL.RawQuery
		Announce(w.Header())
		_, _ = w.Write([]byte("ROM"))
	}))
	defer peer.Close()
	client, _ := New(peer.URL, "jeton")

	for _, c := range []struct{ source, want string }{{"", ""}, {"3", "source=3"}} {
		rom, err := client.PreferSource(c.source).StreamRom(context.Background(), "nes", "abc", nil)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.ReadAll(rom.Body)
		rom.Body.Close()
		if asked != c.want {
			t.Fatalf("source %q : la requête porte %q, attendu %q", c.source, asked, c.want)
		}
	}
}
