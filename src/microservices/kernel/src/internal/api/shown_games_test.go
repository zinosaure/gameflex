package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"gameflex/storage"
)

// UN JEU DE « PC (Ports) » S'OUVRE CHEZ LA SIENNE (`#1102`) : ce qu'une page demande sous « ports » — sa fiche, ses images, d'ici ou pour un ami —
// arrive aux routes sous la console du jeu ; son statut, le fond de la console et un jeu qu'elle ne montre pas restent où ils sont demandés.
func TestAGameOfThePortsIsServedByItsOwnConsole(t *testing.T) {
	server, root := listingServer(t, "roms/ps5/Astro Bot/eboot.bin", "roms/ps5/Returnal/eboot.bin", "roms/ps5/Astro Bot/sce_sys/param.json")
	param := []byte(`{"titleId":"PPSA21567","contentVersion":"01.019.000"}`)
	if err := os.WriteFile(filepath.Join(root, "roms", "ps5", "Astro Bot", "sce_sys", "param.json"), param, 0o644); err != nil {
		t.Fatal(err)
	}
	ported, other := storage.RomID("ps5", "Astro Bot"), storage.RomID("ps5", "Returnal")

	asked := ""
	routes := server.atItsConsole(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { asked = r.URL.EscapedPath() }))
	for path, want := range map[string]string{
		"/ports/roms/" + ported:                             "/ps5/roms/" + ported,
		"/ports/roms/" + ported + "/images/cover":           "/ps5/roms/" + ported + "/images/cover",
		"/ports/roms/" + ported + "/metadata/images/search": "/ps5/roms/" + ported + "/metadata/images/search",
		"/metadata/ports/" + ported:                         "/metadata/ps5/" + ported,
		"/metadata/ports/" + ported + "/images/a%2Fb":       "/metadata/ps5/" + ported + "/images/a%2Fb",
		"/roms/ports/" + ported + "/manifest":               "/roms/ps5/" + ported + "/manifest",
		"/ports/roms/" + ported + "/status":                 "/ports/roms/" + ported + "/status",
		"/ports/roms/" + other + "/metadata":                "/ports/roms/" + other + "/metadata",
		"/ports/roms":                                       "/ports/roms",
		"/metadata/ports/backgrounds/1.jpg":                 "/metadata/ports/backgrounds/1.jpg",
		"/ps5/roms/" + ported + "/metadata":                 "/ps5/roms/" + ported + "/metadata",
		"/consoles/ports/backgrounds/" + ported:             "/consoles/ports/backgrounds/" + ported,
	} {
		routes.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
		if asked != want {
			t.Errorf("%s : %s, attendu %s", path, asked, want)
		}
	}
}
