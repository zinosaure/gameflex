package api

import (
	"archive/zip"
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"gameflex/consoles"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage/listing"
)

// coreArchive — ce que sert le buildbot : un .zip qui contient la bibliothèque.
func coreArchive(t *testing.T, name string) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	entry, err := writer.Create(name)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write([]byte("\x7fELF bibliothèque")); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	return buffer.Bytes()
}

// UN LANCEMENT NE TÉLÉCHARGE RIEN (#143, décidé le 2026-09-17).
//
// Ce test affirmait l'inverse — qu'un cœur absent se descendait au lancement.
// C'est ce comportement qui a rendu GameCube et Wii injouables : `latest` du
// buildbot avait dépassé la libstdc++ de l'image de session, et le binaire
// arrivait pendant une partie. Le cœur manquant doit maintenant produire une
// erreur qui dit où l'installer, et le buildbot ne doit **jamais** être
// contacté par ce chemin — c'est la seule chose que ce test garde de l'ancien :
// un faux buildbot qui compte ses visites, et qui doit en compter zéro.
func TestRequireCoreNeverDownloadsAndReportsWhatIsMissing(t *testing.T) {
	var mutex sync.Mutex
	var requested []string
	buildbot := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mutex.Lock()
		requested = append(requested, path.Base(r.URL.Path))
		mutex.Unlock()
		_, _ = w.Write(coreArchive(t, path.Base(r.URL.Path)))
	}))
	defer buildbot.Close()
	requests := func() []string {
		mutex.Lock()
		defer mutex.Unlock()

		return append([]string(nil), requested...)
	}

	previous := coreBuildbotBase
	coreBuildbotBase = buildbot.URL + "/"
	defer func() { coreBuildbotBase = previous }()

	root := t.TempDir()
	nesCore := consoles.CoresFor("nes")[0]
	nesFile := retro_files.CoreFileName(nesCore)

	// Absent : une erreur, et rien n'est écrit.
	err := requireCore(root, "NES", "")
	if err == nil {
		t.Fatal("un cœur absent doit être signalé, pas silencieusement téléchargé")
	}
	if _, statErr := os.Stat(filepath.Join(root, "nes", nesFile)); statErr == nil {
		t.Error("rien ne doit être installé par un lancement")
	}

	// Présent sous sa console : rien à dire.
	if writeErr := os.WriteFile(filepath.Join(root, "nes", nesFile), []byte("cœur"), 0o644); writeErr != nil {
		if mkErr := os.MkdirAll(filepath.Join(root, "nes"), 0o755); mkErr != nil {
			t.Fatal(mkErr)
		}
		if writeErr = os.WriteFile(filepath.Join(root, "nes", nesFile), []byte("cœur"), 0o644); writeErr != nil {
			t.Fatal(writeErr)
		}
	}
	if err := requireCore(root, "nes", nesCore); err != nil {
		t.Errorf("un cœur rangé sous sa console doit passer : %v", err)
	}

	// Posé à plat pour une autre console : le runtime le trouve, donc rien non plus.
	var otherConsole, otherCore string
	for _, console := range consoles.All() {
		if cores := consoles.CoresFor(console.ID); console.ID != "nes" && len(cores) > 0 {
			otherConsole, otherCore = console.ID, cores[0]
			break
		}
	}
	if otherConsole == "" {
		t.Fatal("aucune autre console avec un cœur dans le registre")
	}
	if err := os.WriteFile(filepath.Join(root, retro_files.CoreFileName(otherCore)), []byte("à plat"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := requireCore(root, otherConsole, ""); err != nil {
		t.Errorf("un cœur posé à plat doit passer : %v", err)
	}

	// Pas déclaré pour cette console : refusé, son nom viendrait de la requête
	// jusqu'au chemin que le runtime charge (revue de sécurité, 2026-10-28).
	for _, core := range []string{"pas-un-coeur-du-registre", "../../saves/marc/x", "/etc/x"} {
		if err := requireCore(root, "nes", core); err == nil {
			t.Errorf("le cœur %q, hors registre, est passé", core)
		}
	}

	if got := requests(); len(got) != 0 {
		t.Errorf("le buildbot a été contacté par un lancement : %v", got)
	}
}

// UN ÉMULATEUR EN CONTENEUR NE SE RÉCLAME PAS COMME UN FICHIER.
//
// Le registre déclare « RPCS3 (streamex) », « xemu (streamex) »… pour six
// consoles. Ce sont des émulateurs qui tournent dans leur propre conteneur, pas
// des bibliothèques libretro : en exiger le `.so` ferait refuser le lancement
// d'une console parfaitement installée. `ListCoreFiles` les écarte déjà sur le
// même signe — l'espace dans le nom — et ce test tient les deux côtés
// d'accord.
func TestRequireCoreIgnoresContainerisedEmulators(t *testing.T) {
	var consoleID, core string
	for _, console := range consoles.All() {
		if cores := consoles.CoresFor(console.ID); len(cores) > 0 && strings.Contains(cores[0], " ") {
			consoleID, core = console.ID, cores[0]
			break
		}
	}
	if consoleID == "" {
		t.Skip("le registre ne déclare plus d'émulateur en conteneur")
	}

	// Un dossier de cœurs VIDE : si la garde manquait, l'absence du fichier
	// ferait échouer le lancement.
	if err := requireCore(t.TempDir(), consoleID, core); err != nil {
		t.Errorf("%s (%s) ne doit pas réclamer de fichier : %v", consoleID, core, err)
	}
}

// LE FIRMWARE EXIGÉ, ET LUI SEUL (#393) : la règle de la page, lue dans le
// listing de ce serveur — un des requis suffit (sans la casse), un requis
// absent est refusé avec ce qui manque, un facultatif n'arrête rien.
func TestRequireBiosFollowsTheRegistry(t *testing.T) {
	previous := listingCacheDir
	listingCacheDir = t.TempDir()
	t.Cleanup(func() { listingCacheDir = previous })

	self := listing.New("server", "ici")
	self.Bios["saturn"] = []listing.Item{{Name: "MPR-17933.BIN"}}
	if err := listing.Save(listingCacheDir, listing.SelfKey, self); err != nil {
		t.Fatal(err)
	}
	server := &Server{}

	if err := server.requireBios("saturn"); err != nil {
		t.Fatalf("Saturn, un de ses requis présent : %v", err)
	}
	if err := server.requireBios("dreamcast"); err == nil || !strings.Contains(err.Error(), "dc_boot.bin") {
		t.Fatalf("Dreamcast sans firmware : %v, attendu un refus qui nomme dc_boot.bin", err)
	}
	if err := server.requireBios("ps1"); err != nil {
		t.Fatalf("PS1, des BIOS facultatifs seulement : %v", err)
	}
}
