package manager

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/docker"
	"gameflex/storage/installs"
)

// UNE MISE À JOUR DE JEU PC (chantier 99, correctif A) : un programme du dossier updates de sa source, qui s'exécute
// dans son installation — il la faut, achevée et par son installateur ; et jamais un chemin, son nom seul.
func TestAPCUpdateRunsInItsInstallationFromTheUpdatesFolder(t *testing.T) {
	root := t.TempDir()
	place := docker.PCPlace{Root: root}
	write := func(path string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("MZ"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	gamePath := filepath.Join(root, "roms", "pc", "Hades", "setup_hades.exe")
	write(gamePath)
	write(filepath.Join(root, "roms", "pc", "Hades", "updates", "patch_1.1.exe"))
	game := catalog.Game{RelPath: "Hades/setup_hades.exe"}

	if _, err := pcUpdate(game, gamePath, place, "patch_1.1.exe"); !errors.Is(err, ErrUpdateNeedsInstall) {
		t.Fatalf("pas installé : %v", err)
	}
	write(installs.InstalledDir(root, "pc", "Hades", "system.reg"))
	if _, err := pcUpdate(game, gamePath, place, "patch_1.1.exe"); !errors.Is(err, ErrUpdateNeedsInstall) {
		t.Fatalf("une installation inachevée : %v", err)
	}
	write(installs.InstalledDir(root, "pc", "Hades", docker.PCInstalledFile))
	if update, err := pcUpdate(game, gamePath, place, "patch_1.1.exe"); err != nil || update != "Hades/updates/patch_1.1.exe" {
		t.Fatalf("la mise à jour : %q %v", update, err)
	}
	for _, name := range []string{"patch_2.exe", "../setup_hades.exe", "updates/patch_1.1.exe"} {
		if _, err := pcUpdate(game, gamePath, place, name); !errors.Is(err, ErrUpdateNotFound) {
			t.Fatalf("%q : %v", name, err)
		}
	}
	write(installs.InstalledDir(root, "pc", "Hades", docker.PCPortableFile))
	if _, err := pcUpdate(game, gamePath, place, "patch_1.1.exe"); !errors.Is(err, ErrUpdateNeedsInstall) {
		t.Fatalf("un jeu sans installateur se lance depuis sa source : %v", err)
	}

	flat := filepath.Join(root, "roms", "pc", "setup_tool.exe")
	write(flat)
	write(installs.InstalledDir(root, "pc", "setup_tool", docker.PCInstalledFile))
	if _, err := pcUpdate(catalog.Game{RelPath: "setup_tool.exe"}, flat, place, "patch_1.1.exe"); !errors.Is(err, ErrUpdateNotFound) {
		t.Fatalf("une source sans dossier n'a pas de mises à jour : %v", err)
	}
}
