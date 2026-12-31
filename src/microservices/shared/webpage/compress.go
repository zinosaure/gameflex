package webpage

// CE QUI SE COMPRESSE PART COMPRESSÉ (`#1019`) — la page et les réponses de l'API, au frontal d'une installation publique
// comme au téléphone. Le serveur de développement l'a toujours fait (`compress`, webpack.config.js), si bien que personne
// ne l'avait vu manquer : une installation publiée envoyait 3,3 Mo pour `bundle.js` et autant pour la liste des jeux NES,
// au lieu de 730 et 405 Ko. Sur un téléphone en 4G, c'est une seconde et demie de chaque côté.
//
// gzip, et lui seul : les navigateurs n'acceptent brotli qu'en HTTPS, et Go n'en a pas. Un client de la fédération (Go) et
// l'application Android le demandent et le défont d'eux-mêmes, sans rien changer chez eux.

import (
	"compress/gzip"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

const (
	// compressLevel — 45 ms pour les 3,3 Mo de la page (0,7 Mo) ; le niveau 9 en prend 77 pour 1 % de moins.
	compressLevel = 5
	// compressAtLeast — sous un paquet du réseau, il n'y a rien à gagner.
	compressAtLeast = 1 << 10
)

var compressors = sync.Pool{New: func() any {
	writer, _ := gzip.NewWriterLevel(io.Discard, compressLevel)

	return writer
}}

// Compress sert `next` en compressant ses réponses de texte à qui l'accepte. Jamais pour cette machine elle-même
// (l'application du téléphone et celle du PC affichent leur propre serveur), pour une reprise (`Range`), ni pour une
// connexion qui change de protocole (WebSocket).
func Compress(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead || r.Header.Get("Range") != "" || r.Header.Get("Upgrade") != "" || !acceptsGzip(r) || fromThisMachine(r) {
			next.ServeHTTP(w, r)

			return
		}
		writer := &compressedResponse{ResponseWriter: w}
		next.ServeHTTP(writer, r)
		// Pas de `defer` : une réponse interrompue (http.ErrAbortHandler, le service derrière le frontal est tombé) ne doit
		// pas recevoir la fin d'une réponse entière.
		writer.close()
	})
}

func acceptsGzip(r *http.Request) bool {
	for _, encoding := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
		name, quality, _ := strings.Cut(encoding, ";")
		if strings.TrimSpace(name) == "gzip" {
			return strings.ReplaceAll(quality, " ", "") != "q=0"
		}
	}

	return false
}

func fromThisMachine(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	address := net.ParseIP(host)

	return err == nil && address != nil && address.IsLoopback()
}

// compressible — du texte. Une image, une archive ou un jeu ne maigrissent pas ; un fil d'événements n'attend rien.
func compressible(contentType string) bool {
	kind, _, _ := strings.Cut(strings.ToLower(contentType), ";")
	switch kind = strings.TrimSpace(kind); kind {
	case "application/json", "application/manifest+json", "application/javascript", "application/wasm", "image/svg+xml":
		return true
	case "text/event-stream":
		return false
	}

	return strings.HasPrefix(kind, "text/")
}

// compressedResponse décide à ses en-têtes, quand le type et la taille sont connus : compressée, ou telle quelle.
type compressedResponse struct {
	http.ResponseWriter
	decided bool
	gzip    *gzip.Writer
}

func (response *compressedResponse) WriteHeader(status int) {
	header := response.Header()
	// Un 1xx n'est pas la réponse ; un 204 et un 304 n'ont pas de corps. Une réponse qui a son empreinte (`ETag`) la
	// garde : elle désigne ces octets-là.
	if !response.decided && status >= http.StatusOK {
		response.decided = true
		length, err := strconv.Atoi(header.Get("Content-Length"))
		if compressible(header.Get("Content-Type")) && header.Get("Content-Encoding") == "" && header.Get("ETag") == "" &&
			status != http.StatusNoContent && status != http.StatusNotModified && (err != nil || length >= compressAtLeast) {
			response.gzip = compressors.Get().(*gzip.Writer)
			response.gzip.Reset(response.ResponseWriter)
			header.Del("Content-Length")
			header.Del("Accept-Ranges")
			header.Set("Content-Encoding", "gzip")
			header.Add("Vary", "Accept-Encoding")
		}
	}
	response.ResponseWriter.WriteHeader(status)
}

func (response *compressedResponse) Write(content []byte) (int, error) {
	if !response.decided {
		response.WriteHeader(http.StatusOK)
	}
	if response.gzip != nil {
		return response.gzip.Write(content)
	}

	return response.ResponseWriter.Write(content)
}

// ReadFrom — ce qui part tel quel garde le chemin direct du système (un fichier vers le réseau, sans copie).
func (response *compressedResponse) ReadFrom(source io.Reader) (int64, error) {
	if !response.decided {
		response.WriteHeader(http.StatusOK)
	}
	if response.gzip != nil {
		return io.Copy(response.gzip, source)
	}

	return io.Copy(response.ResponseWriter, source)
}

// Flush — ce qui est écrit part aussitôt, compressé ou non : une réponse qui se calcule fait patienter celui qui l'attend
// (federation, patiently).
func (response *compressedResponse) Flush() {
	if !response.decided {
		response.WriteHeader(http.StatusOK)
	}
	if response.gzip != nil {
		_ = response.gzip.Flush()
	}
	_ = http.NewResponseController(response.ResponseWriter).Flush()
}

// Unwrap — le reste de ce qu'une réponse sait faire (http.ResponseController).
func (response *compressedResponse) Unwrap() http.ResponseWriter {
	return response.ResponseWriter
}

func (response *compressedResponse) close() {
	if response.gzip != nil {
		_ = response.gzip.Close()
		compressors.Put(response.gzip)
	}
}
