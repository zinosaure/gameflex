package webpage

import (
	"bufio"
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// UNE RÉPONSE DE TEXTE PART COMPRESSÉE À QUI L'ACCEPTE, et elle seule : ni une image, ni une petite réponse, ni un fil
// d'événements, ni une reprise, ni une réponse à empreinte, ni ce que cette machine se demande à elle-même.
func TestCompressServesTextCompressed(t *testing.T) {
	long := strings.Repeat("un long texte, ", 500)
	serve := func(contentType, body string, headers ...string) http.Handler {
		return Compress(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", contentType)
			for index := 0; index+1 < len(headers); index += 2 {
				w.Header().Set(headers[index], headers[index+1])
			}
			_, _ = io.WriteString(w, body)
		}))
	}
	asked := func(edit func(*http.Request)) *http.Request {
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		request.Header.Set("Accept-Encoding", "gzip, deflate, br")
		if edit != nil {
			edit(request)
		}

		return request
	}
	for name, line := range map[string]struct {
		handler    http.Handler
		request    *http.Request
		compressed bool
	}{
		"du JSON":             {serve("application/json", long), asked(nil), true},
		"du JavaScript":       {serve("text/javascript; charset=utf-8", long), asked(nil), true},
		"sa taille annoncée":  {serve("text/css", long, "Content-Length", "7500"), asked(nil), true},
		"une image":           {serve("image/webp", long), asked(nil), false},
		"une archive":         {serve("application/zip", long), asked(nil), false},
		"un fil d'événements": {serve("text/event-stream", long), asked(nil), false},
		"une petite réponse":  {serve("application/json", "{}", "Content-Length", "2"), asked(nil), false},
		"déjà compressée":     {serve("application/json", long, "Content-Encoding", "br"), asked(nil), false},
		"son empreinte":       {serve("image/svg+xml", long, "ETag", `"a-1"`), asked(nil), false},
		"une reprise":         {serve("text/plain", long), asked(func(r *http.Request) { r.Header.Set("Range", "bytes=10-") }), false},
		"un WebSocket":        {serve("text/plain", long), asked(func(r *http.Request) { r.Header.Set("Upgrade", "websocket") }), false},
		"sans gzip":           {serve("application/json", long), asked(func(r *http.Request) { r.Header.Set("Accept-Encoding", "br, gzip;q=0") }), false},
		"sans rien demander":  {serve("application/json", long), asked(func(r *http.Request) { r.Header.Del("Accept-Encoding") }), false},
		"cette machine":       {serve("application/json", long), asked(func(r *http.Request) { r.RemoteAddr = "127.0.0.1:4321" }), false},
		"cette machine (v6)":  {serve("application/json", long), asked(func(r *http.Request) { r.RemoteAddr = "[::1]:4321" }), false},
	} {
		recorder := httptest.NewRecorder()
		line.handler.ServeHTTP(recorder, line.request)
		compressed := recorder.Header().Get("Content-Encoding") == "gzip"
		if compressed != line.compressed {
			t.Errorf("%s : compressée = %v, attendu %v (%v)", name, compressed, line.compressed, recorder.Header())
			continue
		}
		if !compressed {
			continue
		}
		if recorder.Header().Get("Content-Length") != "" || recorder.Header().Get("Vary") != "Accept-Encoding" || recorder.Body.Len() > len(long)/4 {
			t.Errorf("%s : %d octets, %v", name, recorder.Body.Len(), recorder.Header())
		}
		reader, err := gzip.NewReader(recorder.Body)
		if err != nil {
			t.Errorf("%s : %v", name, err)
			continue
		}
		if body, err := io.ReadAll(reader); err != nil || string(body) != long {
			t.Errorf("%s : %d octets relus sur %d (%v)", name, len(body), len(long), err)
		}
	}
}

// LES FICHIERS DE LA PAGE, relus tels quels par un vrai client ; un 304 reste un 304, sans corps ni compression.
func TestCompressServesThePage(t *testing.T) {
	root := t.TempDir()
	bundle := strings.Repeat("const page = () => {};\n", 2000)
	writeFiles(t, root, map[string]string{"index.html": "<html>page</html>", "bundle.js": bundle})
	handler := Compress(Handler(root))
	get := func(since string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/bundle.js", nil)
		request.Header.Set("Accept-Encoding", "gzip")
		if since != "" {
			request.Header.Set("If-Modified-Since", since)
		}
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)

		return recorder
	}
	first := get("")
	reader, err := gzip.NewReader(first.Body)
	if err != nil || first.Code != http.StatusOK || first.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("la page = %d %v %v", first.Code, first.Header(), err)
	}
	if body, err := io.ReadAll(reader); err != nil || string(body) != bundle {
		t.Fatalf("la page relue : %d octets sur %d (%v)", len(body), len(bundle), err)
	}
	if again := get(first.Header().Get("Last-Modified")); again.Code != http.StatusNotModified || again.Body.Len() != 0 || again.Header().Get("Content-Encoding") != "" {
		t.Fatalf("déjà lue = %d, %d octets, %v", again.Code, again.Body.Len(), again.Header())
	}
}

// UNE RÉPONSE QUI SE CALCULE PART AU FIL DE L'EAU : ce qui est écrit puis poussé (Flush) se lit avant la fin. Une réponse
// interrompue n'a pas l'air entière.
func TestCompressKeepsAStreamFlowing(t *testing.T) {
	next, broken := make(chan struct{}), false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Le client de l'épreuve est sur cette machine : une autre adresse, pour que la réponse se compresse.
		r.RemoteAddr = "192.0.2.1:4321"
		Compress(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, "un pas\n")
			w.(http.Flusher).Flush()
			<-next
			_, _ = io.WriteString(w, "la fin\n")
			if broken {
				panic(http.ErrAbortHandler)
			}
		})).ServeHTTP(w, r)
	}))
	defer server.Close()
	for _, line := range []struct{ broken bool }{{false}, {true}} {
		broken = line.broken
		request, _ := http.NewRequest(http.MethodGet, server.URL, nil)
		request.Header.Set("Accept-Encoding", "gzip")
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		unzipped, err := gzip.NewReader(response.Body)
		if err != nil {
			t.Fatal(err)
		}
		reader := bufio.NewReader(unzipped)
		if step, err := reader.ReadString('\n'); err != nil || step != "un pas\n" {
			t.Fatalf("le premier pas = %q (%v)", step, err)
		}
		next <- struct{}{}
		rest, err := io.ReadAll(reader)
		if line.broken && err == nil {
			t.Errorf("une réponse interrompue se lit comme entière : %q", rest)
		}
		if !line.broken && (err != nil || string(rest) != "la fin\n") {
			t.Errorf("la suite = %q (%v)", rest, err)
		}
		_ = response.Body.Close()
	}
}
