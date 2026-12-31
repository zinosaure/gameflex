package manager

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/docker/docker/client"

	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
	"gameflex/storage"
)

// UN JEU DE « PC (Ports) » SE TROUVE CHEZ LA SIENNE (`#1102`), par sa référence ou son titre, avec le port qui le joue ; une autre version du jeu, ou
// un autre port, se refuse, et un jeu que personne n'a n'est pas trouvé.
func TestAPortedGameIsFoundAtItsOwnConsole(t *testing.T) {
	roms := t.TempDir()
	for title, version := range map[string]string{"Astro Bot": "01.019.000", "Astro Bot (1.20)": "01.020.000"} {
		dir := filepath.Join(roms, "ps5", title, "sce_sys")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		for name, content := range map[string]string{
			filepath.Join(dir, "param.json"):      `{"titleId":"PPSA21567","contentVersion":"` + version + `"}`,
			filepath.Join(dir, "..", "eboot.bin"): "x",
		} {
			if err := os.WriteFile(name, []byte(content), 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
	// Aucun disque interne : ce démon ne répond pas.
	daemon, err := client.NewClientWithOpts(client.WithHost("tcp://127.0.0.1:1"))
	if err != nil {
		t.Fatal(err)
	}
	handler, err := docker.New(daemon, config.Config{PortRange: "40000-40009"})
	if err != nil {
		t.Fatal(err)
	}
	manager := &Manager{dockerHandler: handler, catalogs: map[string]*catalog.Catalog{"ps5": catalog.For("ps5", roms)}}

	const port = "AstroHybrid (streamex)"
	for _, asked := range []struct{ identifier, core string }{{storage.RomID("ps5", "Astro Bot"), ""}, {"Astro Bot", port}} {
		found, err := manager.resolvePorted(context.Background(), asked.identifier, "", asked.core)
		if err != nil || found.console != "ps5" || found.core != port || found.path != filepath.Join(roms, "ps5", "Astro Bot") {
			t.Errorf("%q : %+v (%v)", asked.identifier, found, err)
		}
	}
	if _, err := manager.resolvePorted(context.Background(), "Astro Bot (1.20)", "", ""); !errors.Is(err, ErrCopyRefused) {
		t.Errorf("une version que le port ne connaît pas : %v", err)
	}
	if _, err := manager.resolvePorted(context.Background(), "Astro Bot", "", "Un autre (streamex)"); !errors.Is(err, ErrCopyRefused) {
		t.Errorf("un port qui ne joue pas ce jeu : %v", err)
	}
	if _, err := manager.resolvePorted(context.Background(), "Returnal", "", ""); !errors.Is(err, ErrGameNotFound) {
		t.Errorf("un jeu absent : %v", err)
	}
}

// LA PARTIE D'UN PORT TIENT LES SAUVEGARDES DE LA CONSOLE DE SON JEU, et sa manette, retrouvée après un redémarrage du kernel aussi.
func TestAPortedGameUsesTheSavesOfItsConsole(t *testing.T) {
	session := (&Manager{}).sessionFromAdopted(docker.AdoptedSession{SessionID: "s", Console: "ports", GameConsole: "ps5"})
	if !session.Uses("ps5") || !session.Uses("ports") || session.Uses("ps4") || session.Pad != "ps5" {
		t.Errorf("une partie d'un port : %+v", session)
	}
}
