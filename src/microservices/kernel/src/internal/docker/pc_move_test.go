package docker

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"

	"gameflex/storage/installs"
)

// pcInstalled — une installation avec ces fichiers (nom → contenu) à `place`.
func pcInstalled(t *testing.T, place PCPlace, name string, files map[string]string) string {
	t.Helper()
	prefix := installs.InstalledDir(place.Root, "pc", name)
	for file, content := range files {
		path := filepath.Join(prefix, file)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	return prefix
}

// UN JEU PC CHANGE DE DISQUE (`#1065`) : la même référence, le même contenu, et l'ancien emplacement ne l'a plus. Un jeu sans
// installateur, un jeu déjà là-bas, une installation inachevée ou en cours ne partent pas.
func TestAnInstalledPCGameChangesDisk(t *testing.T) {
	here, there := PCPlace{Root: t.TempDir()}, PCPlace{Disk: "Gamebox", Root: t.TempDir()}
	quiet := func(int64, int64) {}
	installedFiles := map[string]string{PCSourceFile: "Hades\n", PCInstalledFile: `C:\Games\Hades\Hades.exe`, PCLockFile: "", "drive_c/Games/Hades/Hades.exe": "MZ"}
	prefix := pcInstalled(t, here, "Hades", installedFiles)
	before, _ := PCInstallationOf(here, "Hades")

	lock, err := os.OpenFile(filepath.Join(prefix, PCLockFile), os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	if err := MovePC(context.Background(), here, there, "Hades", quiet); !errors.Is(err, ErrPCInUse) {
		t.Fatalf("une partie l'installe : %v", err)
	}
	_ = lock.Close()

	if err := MovePC(context.Background(), here, there, "Hades", quiet); err != nil {
		t.Fatal(err)
	}
	if _, still := PCInstallationOf(here, "Hades"); still {
		t.Fatal("il est encore à l'ancien emplacement")
	}
	after, found := PCInstallationOf(there, "Hades")
	if !found || !after.Installed || after.Reference() != before.Reference() {
		t.Fatalf("au nouvel emplacement : %+v", after)
	}
	if exe, err := os.ReadFile(filepath.Join(after.Dir(), "drive_c", "Games", "Hades", "Hades.exe")); err != nil || string(exe) != "MZ" {
		t.Fatalf("son contenu : %q, %v", exe, err)
	}
	if PCMoving(prefix) {
		t.Fatal("arrivé, il passe encore pour être en route")
	}

	pcInstalled(t, here, "Hades", installedFiles)
	pcInstalled(t, here, "Portable", map[string]string{PCSourceFile: "Portable\n", PCPortableFile: ""})
	pcInstalled(t, here, "Inachevé", map[string]string{PCSourceFile: "Inachevé\n", PCInstallingFile: ""})
	for name, want := range map[string]error{"Hades": ErrPCAlreadyInstalled, "Portable": ErrPCPortable, "Inachevé": installs.ErrUnknown, "Absent": installs.ErrUnknown} {
		if err := MovePC(context.Background(), here, there, name, quiet); !errors.Is(err, want) {
			t.Errorf("%s : %v, attendu %v", name, err, want)
		}
	}
}
