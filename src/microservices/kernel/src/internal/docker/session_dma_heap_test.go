package docker

import (
	"os"
	"path/filepath"
	"testing"

	"gameflex/kernel/internal/config"
)

// LE TAS DE MÉMOIRE DE LA MÉMOIRE UNIQUE (chantier 41) : donné quand la
// machine l'a, et jamais sinon — un périphérique absent de l'hôte empêcherait
// le conteneur de démarrer.
func TestSessionDmaHeapDevicesOnlyWhenTheHostHasIt(t *testing.T) {
	sys := t.TempDir()
	if devices := sessionDmaHeapDevices(sys); len(devices) != 0 {
		t.Fatalf("sans tas, aucun périphérique attendu : %v", devices)
	}
	if err := os.MkdirAll(filepath.Join(sys, "class", "dma_heap", "system"), 0o755); err != nil {
		t.Fatal(err)
	}
	devices := sessionDmaHeapDevices(sys)
	if len(devices) != 1 || devices[0].PathOnHost != "/dev/dma_heap/system" ||
		devices[0].PathInContainer != "/dev/dma_heap/system" {
		t.Fatalf("le tas system attendu, reçu %v", devices)
	}
}

// CE QU'UN PORT DE LA PS5 MONTE (chantier 91) : les jeux de la PS5 en lecture seule, son dossier par compte, et — le
// port rendu par Kyty — les sauvegardes et les shaders de la PS5 du compte, ceux que l'émulateur monte : la même
// partie et les mêmes shaders d'un côté et de l'autre.
func TestAPS5PortMountsTheSavesAndShadersOfThePS5(t *testing.T) {
	configuration := config.Config{StorageHostDir: "/hote"}
	emulator, ok := streamexEmulatorFor("ps5", "AstroHybrid (streamex)")
	if !ok {
		t.Fatal("le port n'est pas un émulateur de la PS5")
	}
	targets := map[string]string{}
	for _, mounted := range portMounts(configuration, SpawnSpec{Console: "ps5", Username: "gino"}, emulator) {
		targets[mounted.Target] = mounted.Source
	}
	for target, source := range map[string]string{
		"/opt/game":                      gamesHostDir("/hote", "ps5"),
		"/root/.local/share/astrohybrid": "/hote/saves/gino/streamex/ps5/astrohybrid",
		"/opt/savedata":                  "/hote/saves/gino/streamex/ps5/savedata",
		"/opt/shaders":                   "/hote/saves/gino/streamex/ps5/shaders",
	} {
		if targets[target] != source {
			t.Errorf("%s : %q, attendu %q (%v)", target, targets[target], source, targets)
		}
	}
}

// LES PARTIES QUE KYTY REND ont le tas : la PS5, par son émulateur ou son port (chantiers 89, 91).
func TestOnlyKytySessionsGetTheDmaHeap(t *testing.T) {
	for console, want := range map[string]bool{"ps5": true, "ps4": false, "switch": false} {
		if got := sessionRendersWithKyty(console); got != want {
			t.Errorf("%s : %v, attendu %v", console, got, want)
		}
	}
}
