package api

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"gameflex/consoles"
	"gameflex/kernel/internal/retro_files"
)

// atItsConsole — UN JEU DE « PC (Ports) » EST À UNE AUTRE CONSOLE (`#1102`), et son fichier, sa fiche, ses images, son correctif et ses
// codes avec lui. Une adresse qui le demande sous « ports » devient celle de sa console, et aucune route n'a à le savoir :
// `/ports/roms/<référence>/…` ici ; `/metadata/ports/<référence>/…` et `/roms/ports/<référence>/…` pour un ami. Pas son statut
// (`…/status`), qui dit comment le port le joue.
func (server *Server) atItsConsole(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if shown, reference := shownGame(r.URL.Path); shown != "" {
			if source, ok := server.consoleOfShown(r.Context(), shown, reference); ok {
				r = r.Clone(r.Context())
				r.URL.Path = strings.Replace(r.URL.Path, "/"+shown+"/", "/"+source+"/", 1)
				r.URL.RawPath = strings.Replace(r.URL.RawPath, "/"+shown+"/", "/"+source+"/", 1)
			}
		}
		next.ServeHTTP(w, r)
	})
}

// shownGame — la console et la référence d'une adresse qui demande un jeu sous une console qui montre ceux d'autres ; vides pour toute autre.
func shownGame(path string) (shown, reference string) {
	parts := strings.Split(strings.TrimPrefix(path, "/"), "/")
	switch {
	case len(parts) < 3 || slices.Contains(parts[3:], "status"):
	case parts[1] == "roms" && consoles.ShowsOthers(parts[0]):
		return parts[0], parts[2]
	case (parts[0] == "metadata" || parts[0] == "roms") && consoles.ShowsOthers(parts[1]):
		return parts[1], parts[2]
	}

	return "", ""
}

// consoleOfShown — la console à qui est ce jeu que `shown` montre, dans la bibliothèque ou sur un disque.
func (server *Server) consoleOfShown(ctx context.Context, shown, reference string) (string, bool) {
	if source, ok := retro_files.CatalogConsole(server.retroRomsRoot(), shown, reference); ok {
		return source, true
	}
	for _, disk := range server.presentDisks(ctx) {
		if source, ok := retro_files.CatalogConsole(disk.RomsDir(), shown, reference); ok {
			return source, true
		}
	}

	return "", false
}
