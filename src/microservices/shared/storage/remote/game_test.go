package remote_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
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

// UN SERVEUR QUI SE TAIT SANS RIEN DIRE — un Wi-Fi perdu, un intermédiaire qui garde sa connexion devant un kernel arrêté —
// ne bloque plus la copie : la lecture s'arrête, et le fichier reprend où il en est. Son empreinte aussi se redemande.
func TestASilentServerIsAskedAgain(t *testing.T) {
	defer remote.Impatient(150 * time.Millisecond)()
	game := filepath.Join(t.TempDir(), "Astro Bot.pkg")
	data := bytes.Repeat([]byte("0123456789abcdef"), 6<<20/16)
	if err := os.WriteFile(game, data, 0o644); err != nil {
		t.Fatal(err)
	}
	shelf, err := gamecopy.Local(game)
	if err != nil {
		t.Fatal(err)
	}
	sums, asked, silent := gamecopy.Sums{}, []string{}, map[string]bool{"/files/": true, "/sums/": true}
	hang := func(r *http.Request, w http.ResponseWriter) {
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		remote.Announce(w.Header())
		_, route, _ := strings.Cut(r.URL.Path, "/roms/ps4/astro")
		file, _ := shelf.Stat("Astro Bot.pkg")
		switch {
		case route == "/manifest":
			manifest, _ := shelf.Manifest()
			_ = json.NewEncoder(w).Encode(map[string]any{"data": manifest})
		case strings.HasPrefix(route, "/files/"):
			asked = append(asked, r.Header.Get("Range"))
			if silent["/files/"] {
				silent["/files/"] = false
				w.Header().Set("Content-Length", fmt.Sprint(len(data)))
				_, _ = w.Write(data[:1<<20])
				hang(r, w)

				return
			}
			_ = sums.Serve(w, r, shelf, file)
		default:
			if silent["/sums/"] {
				silent["/sums/"] = false
				hang(r, w)

				return
			}
			sum, _ := sums.Of(r.Context(), shelf, file)
			_, _ = io.WriteString(w, "   ")
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]string{"sha256": sum}})
		}
	}))
	t.Cleanup(server.Close)
	client, err := remote.New(server.URL, "jeton")
	if err != nil {
		t.Fatal(err)
	}
	console := filepath.Join(t.TempDir(), "ps4")
	name, _, err := gamecopy.Into(context.Background(), client.GameOrigin("ps4", "astro"), console, gamecopy.Options{Origin: "jumeau"})
	if err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(console, name)); err != nil || !bytes.Equal(got, data) {
		t.Fatalf("%s : %d octets (%v)", name, len(got), err)
	}
	if silent["/files/"] || silent["/sums/"] || len(asked) != 2 || asked[1] != "bytes=1048576-" {
		t.Fatalf("les demandes du fichier : %q, silences restants %v", asked, silent)
	}
}

// POURQUOI UN JEU N'EST PAS ARRIVÉ SE DIT PAR SON CODE : la page sait qu'une copie interrompue se reprend, et qu'un jumelage
// retiré ne se réessaie pas.
func TestWhyAGameDidNotArrive(t *testing.T) {
	for _, check := range []struct {
		err    error
		status int
		code   string
	}{
		{gamecopy.ErrHere, http.StatusConflict, "already_installed"},
		{gamecopy.ErrBusy, http.StatusConflict, "already_copying"},
		{&gamecopy.Interrupted{Cause: errors.New("connection refused")}, http.StatusBadGateway, "copy_interrupted"},
		{fmt.Errorf("%w: %w", gamecopy.ErrFinal, remote.ErrDenied), http.StatusBadGateway, "peer_denied"},
		{fmt.Errorf("%w: 404", gamecopy.ErrFinal), http.StatusNotFound, "game_not_found"},
		{fmt.Errorf("%w: 60.0 GB needed", gamecopy.ErrNoRoom), http.StatusInsufficientStorage, "disk_full"},
		{fmt.Errorf("eboot.bin: %w", gamecopy.ErrDamaged), http.StatusBadGateway, "copy_damaged"},
		{&os.PathError{Op: "mkdir", Path: "roms/ps5", Err: os.ErrPermission}, http.StatusInternalServerError, "storage_failed"},
		{errors.New("réponse illisible"), http.StatusBadGateway, "peer_failed"},
	} {
		if failure := remote.CopyFailure(check.err); failure.Status != check.status || failure.Code != check.code || failure.Message == "" {
			t.Errorf("%v = %+v, attendu %d %s", check.err, failure, check.status, check.code)
		}
	}
}
