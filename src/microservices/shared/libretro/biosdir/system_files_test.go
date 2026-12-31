package biosdir

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// libretro — un faux dépôt des fichiers d'émulateurs ; rend ce qu'on lui a demandé.
func libretro(t *testing.T, answer http.HandlerFunc) *[]string {
	t.Helper()
	asked := &[]string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*asked = append(*asked, r.URL.Path)
		answer(w, r)
	}))
	base := SystemFilesBase
	SystemFilesBase = server.URL + "/"
	t.Cleanup(func() {
		SystemFilesBase = base
		server.Close()
	})

	return asked
}

func archiveOf(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var data bytes.Buffer
	writer := zip.NewWriter(&data)
	for name, content := range files {
		entry, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = entry.Write([]byte(content))
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	return data.Bytes()
}

func silent(string, int64, int64) {}

// UN ÉMULATEUR ARRIVE AVEC SES FICHIERS : ceux de son dossier et rien d'autre, par-dessus les anciens, sans toucher à ce que la
// personne y a mis.
func TestAnEmulatorComesWithItsFiles(t *testing.T) {
	root := t.TempDir()
	for name, content := range map[string]string{"dolphin-emu/Sys/totaldb.dsy": "ancien", "dolphin-emu/Sys/Load/mien.txt": "à moi", "ps1/scph5501.bin": "mon BIOS"} {
		path := filepath.Join(root, name)
		_ = os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	asked := libretro(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(archiveOf(t, map[string]string{
			"dolphin-emu/Sys/totaldb.dsy":        "neuf",
			"dolphin-emu/Sys/Wii/setting.txt":    "Wii",
			"dolphin-emu/":                       "",
			"ps1/scph5501.bin":                   "un autre dossier de la bibliothèque",
			"dolphin-emu/../ps1/scph5501.bin":    "par un détour",
			"../dehors.txt":                      "hors de la bibliothèque",
			"dolphin-emulateur/pas-le-mien.txt":  "un voisin au nom proche",
			"dolphin-emu/../../dehors-aussi.txt": "encore",
		}))
	})

	steps := []string{}
	var last [2]int64
	folder, err := InstallSystemFiles(context.Background(), "dolphin", root, func(phase string, done, total int64) {
		if len(steps) == 0 || steps[len(steps)-1] != phase {
			steps = append(steps, phase)
		}
		last = [2]int64{done, total}
	})
	if err != nil {
		t.Fatal(err)
	}
	if folder != filepath.Join(root, "dolphin-emu") || strings.Join(*asked, " ") != "/Dolphin.zip" {
		t.Errorf("dossier %q, demandé %v", folder, *asked)
	}
	if strings.Join(steps, " ") != "download unpack" || last[0] != last[1] || last[1] != int64(len("neuf")+len("Wii")) {
		t.Errorf("étapes %v, fin à %v", steps, last)
	}
	found := map[string]string{}
	_ = filepath.Walk(filepath.Dir(root), func(path string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			name, _ := filepath.Rel(root, path)
			content, _ := os.ReadFile(path)
			found[name] = string(content)
		}

		return nil
	})
	want := map[string]string{
		"dolphin-emu/Sys/totaldb.dsy": "neuf", "dolphin-emu/Sys/Wii/setting.txt": "Wii", "dolphin-emu/Sys/Load/mien.txt": "à moi", "ps1/scph5501.bin": "mon BIOS",
	}
	for name, content := range want {
		if found[name] != content {
			t.Errorf("%s : %q, attendu %q", name, found[name], content)
		}
		delete(found, name)
	}
	if len(found) > 0 {
		t.Errorf("écrits en trop : %v", found)
	}
}

// Les autres émulateurs n'ont pas de fichiers à eux : rien ne se demande.
func TestMostEmulatorsHaveNoFilesOfTheirOwn(t *testing.T) {
	asked := libretro(t, http.NotFound)
	folder, err := InstallSystemFiles(context.Background(), "snes9x", t.TempDir(), silent)
	if err != nil || folder != "" || len(*asked) > 0 {
		t.Errorf("dossier %q, erreur %v, demandé %v", folder, err, *asked)
	}
}

// Une archive retirée par libretro n'empêche pas d'installer l'émulateur : une version de GameFlex déjà publiée ne pourrait plus
// jamais le proposer. Une panne, si : elle passe, et le geste se refait.
func TestOnlyAMissingArchiveIsForgiven(t *testing.T) {
	root := t.TempDir()
	libretro(t, http.NotFound)
	if folder, err := InstallSystemFiles(context.Background(), "ppsspp", root, silent); err != nil || folder != "" {
		t.Errorf("archive absente : dossier %q, erreur %v", folder, err)
	}
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	whole := archiveOf(t, map[string]string{"PPSSPP/ppge_atlas.zim": "police"})
	for name, attempt := range map[string]struct {
		ctx    context.Context
		answer http.HandlerFunc
	}{
		"panne":  {context.Background(), func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusBadGateway) }},
		"coupée": {context.Background(), func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(whole[:len(whole)/2]) }},
		"une autre": {context.Background(), func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write(archiveOf(t, map[string]string{"a/b": "c"}))
		}},
		"geste annulé":   {cancelled, func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(whole) }},
		"page d'accueil": {context.Background(), func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("<html>")) }},
	} {
		libretro(t, attempt.answer)
		if _, err := InstallSystemFiles(attempt.ctx, "ppsspp", root, silent); err == nil {
			t.Errorf("%s : acceptée", name)
		}
	}
	if left, _ := os.ReadDir(root); len(left) > 0 {
		t.Errorf("laissé dans la bibliothèque : %v", left)
	}
}

// UNE CONSOLE DONT LE CŒUR LIT SON DOSSIER GARDE LA RACINE, même si un fichier a été choisi : mis en scène seul, il cachait ce dossier,
// et une Wii n'affichait plus rien.
func TestAChoiceNeverHidesTheFilesOfTheEmulator(t *testing.T) {
	root := t.TempDir()
	for _, consoleID := range []string{"gc", "wii", "psp"} {
		if err := os.MkdirAll(filepath.Join(root, consoleID), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, consoleID, "ancien.bin"), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
		dir, staged, _, err := Resolve(root, t.TempDir(), t.TempDir(), consoleID, "ancien.bin")
		if err != nil || dir != root || staged != "" || Staged(consoleID, "ancien.bin") || !OwnFolder(consoleID) {
			t.Errorf("%s : dossier système %q (mis en scène : %q), erreur %v", consoleID, dir, staged, err)
		}
	}
	if OwnFolder("ps2") || OwnFolder("snes") || OwnFolder("inconnue") {
		t.Error("un dossier à lui pour un cœur qui n'en a pas")
	}
}
