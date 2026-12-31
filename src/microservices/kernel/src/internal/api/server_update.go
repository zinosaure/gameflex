package api

// UNE NOUVELLE VERSION DE GAMEFLEX (chantier 111, `#1041` ; le porteur, 2026-12-28 : « tout me convient ») : l'application Android, le PC et
// GameFlex OS le disent ; un serveur Docker, jamais. Or la fédération demande la même version des deux côtés.
//
//	GET /api/v1/retrogaming/storage/server-update   (administration) {version, latest, newer}
//
// LA FICHE PUBLIÉE EST CELLE DE L'APPLICATION DU PC (`gameflex-desktop.json`, le canal des mises à jour qui ne casse jamais) : une
// version de GameFlex est la même pour toutes ses éditions. AU PLUS UNE LECTURE PAR JOUR, et seulement quand un administrateur
// ouvre une page qui la montre ; rien n'est envoyé à personne. L'interrupteur l'éteint (config.Live, `updateCheck`), et un
// serveur de développement, en avance sur ce qui est publié, ne demande rien.

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"gameflex/kernel/internal/config"
)

const (
	publishedVersionURL = "https://github.com/zinosaure/gameflex/releases/latest/download/gameflex-desktop.json"
	// publishedVersionAge — la fiche se relit une fois par jour ; après un échec, une heure plus tard.
	publishedVersionAge   = 24 * time.Hour
	publishedVersionRetry = time.Hour
)

type serverUpdate struct {
	Version string `json:"version"`
	// Latest — la dernière version publiée ; vide : pas lue (éteint, hors ligne, un serveur de développement).
	Latest string `json:"latest,omitempty"`
	Newer  bool   `json:"newer"`
}

// publishedVersion — la dernière lue, et quand la relire.
type publishedVersion struct {
	sync.Mutex
	version string
	next    time.Time
}

// read — la dernière version publiée, lue quand elle a vieilli. Une lecture à la fois : les autres attendent la sienne.
func (published *publishedVersion) read(now time.Time) string {
	published.Lock()
	defer published.Unlock()
	if now.Before(published.next) {
		return published.version
	}
	version, err := fetchPublishedVersion()
	if err != nil {
		slog.Warn("published version unreadable", "error", err)
		published.next = now.Add(publishedVersionRetry)

		return published.version
	}
	published.version, published.next = version, now.Add(publishedVersionAge)

	return version
}

func fetchPublishedVersion() (string, error) {
	address := publishedVersionURL
	// Un essai : une fiche à soi, comme pour l'application du PC (cmd/desktop/update.go).
	if base := strings.TrimRight(os.Getenv("GAMEFLEX_UPDATE_URL"), "/"); base != "" {
		address = base + "/gameflex-desktop.json"
	}
	response, err := (&http.Client{Timeout: 8 * time.Second}).Get(address)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("HTTP %d", response.StatusCode)
	}
	var sheet struct {
		Version string `json:"version"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&sheet); err != nil {
		return "", err
	}
	if _, ok := versionNumbers(sheet.Version); !ok {
		return "", fmt.Errorf("version illisible : %q", sheet.Version)
	}

	return sheet.Version, nil
}

// versionNumbers — « 1.0.3 » en nombres ; faux pour tout ce qui n'est pas trois nombres.
func versionNumbers(version string) (numbers [3]int, ok bool) {
	parts := strings.Split(strings.TrimPrefix(version, "v"), ".")
	if len(parts) != len(numbers) {
		return numbers, false
	}
	for index, part := range parts {
		number, err := strconv.Atoi(part)
		if err != nil || number < 0 {
			return numbers, false
		}
		numbers[index] = number
	}

	return numbers, true
}

// laterVersion — `latest` vient-elle après `current` ? Une version illisible, jamais.
func laterVersion(latest, current string) bool {
	next, known := versionNumbers(latest)
	now, running := versionNumbers(current)
	if !known || !running {
		return false
	}
	for index := range next {
		if next[index] != now[index] {
			return next[index] > now[index]
		}
	}

	return false
}

// handleServerUpdate — GET /api/v1/retrogaming/storage/server-update.
func (server *Server) handleServerUpdate(w http.ResponseWriter, _ *http.Request) {
	answer := serverUpdate{Version: os.Getenv("GAMEFLEX_VERSION")}
	if config.CurrentLive().UpdateCheck && !server.config.Staging {
		answer.Latest = server.published.read(time.Now())
		answer.Newer = laterVersion(answer.Latest, answer.Version)
	}
	writeJSON(w, http.StatusOK, answer)
}
