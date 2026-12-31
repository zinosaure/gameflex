package relocate

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"gameflex/storage/installs"
)

func write(t *testing.T, path string, bytes int) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, make([]byte, bytes), 0o644); err != nil {
		t.Fatal(err)
	}
}

// otherDisk — un dossier d'un AUTRE système de fichiers que le dossier temporaire des tests, où un changement de nom ne suffit pas.
func otherDisk(t *testing.T, than string) string {
	t.Helper()
	device := func(path string) uint64 {
		info, err := os.Stat(path)
		if err != nil {
			return 0
		}

		return uint64(info.Sys().(*syscall.Stat_t).Dev) //nolint:unconvert
	}
	for _, place := range []string{"/dev/shm", "/var/tmp", "/tmp", os.Getenv("HOME")} {
		if place == "" || device(place) == 0 || device(place) == device(than) {
			continue
		}
		if dir, err := os.MkdirTemp(place, "gameflex-move-"); err == nil {
			t.Cleanup(func() { _ = os.RemoveAll(dir) })

			return dir
		}
	}
	t.Skip("un seul système de fichiers ici")

	return ""
}

// installed — un jeu installé comme run-pc.sh le laisse : son disque C:, le lecteur Z: qui mène à la racine, un profil au compte.
func installed(t *testing.T, root string) string {
	t.Helper()
	prefix := installs.InstalledDir(root, "pc", "Jeu (GOG)")
	write(t, filepath.Join(prefix, "drive_c", "GOG Games", "Jeu", "jeu.exe"), 5000)
	write(t, filepath.Join(prefix, "drive_c", "vide.txt"), 0)
	write(t, filepath.Join(prefix, "system.reg"), 300)
	write(t, filepath.Join(prefix, ".gameflex-game"), 30)
	if err := os.MkdirAll(filepath.Join(prefix, "dosdevices"), 0o755); err != nil {
		t.Fatal(err)
	}
	for name, link := range map[string]string{"dosdevices/c:": "../drive_c", "dosdevices/z:": "/", "drive_c/users": "/opt/profile"} {
		if err := os.Symlink(link, filepath.Join(prefix, name)); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Chmod(filepath.Join(prefix, "drive_c", "GOG Games", "Jeu", "jeu.exe"), 0o750); err != nil {
		t.Fatal(err)
	}
	then := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	for _, path := range []string{"drive_c/GOG Games/Jeu/jeu.exe", "drive_c/GOG Games/Jeu", ".gameflex-game", ""} {
		if err := os.Chtimes(filepath.Join(prefix, path), then, then); err != nil {
			t.Fatal(err)
		}
	}

	return prefix
}

// littleRoom — le second disque d'un conteneur d'essai n'a que quelques Mo.
func littleRoom(t *testing.T) {
	t.Helper()
	spareRoom = 1 << 20
	t.Cleanup(func() { spareRoom = 1 << 30 })
}

func same(t *testing.T, moved string) {
	t.Helper()
	exe, err := os.Stat(filepath.Join(moved, "drive_c", "GOG Games", "Jeu", "jeu.exe"))
	then := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	if err != nil || exe.Size() != 5000 || exe.Mode().Perm() != 0o750 || !exe.ModTime().Equal(then) {
		t.Fatalf("l'exécutable : %v, %v", exe, err)
	}
	for _, folder := range []string{"drive_c/GOG Games/Jeu", ""} {
		if info, err := os.Stat(filepath.Join(moved, folder)); err != nil || !info.ModTime().Equal(then) {
			t.Fatalf("la date de %q : %v, %v", folder, info, err)
		}
	}
	for name, want := range map[string]string{"dosdevices/c:": "../drive_c", "dosdevices/z:": "/", "drive_c/users": "/opt/profile"} {
		if link, err := os.Readlink(filepath.Join(moved, name)); err != nil || link != want {
			t.Fatalf("le lien %s : %q, %v", name, link, err)
		}
	}
	if size := installs.Size(moved); size != 5330 {
		t.Fatalf("%d octets", size)
	}
}

func TestAnInstallationMovesToAnotherDisk(t *testing.T) {
	littleRoom(t)
	from := t.TempDir()
	to := otherDisk(t, from)
	source := installed(t, from)
	var last, total int64
	if err := Installation(context.Background(), from, to, "pc", "Jeu (GOG)", func(moved, whole int64) { last, total = moved, whole }); err != nil {
		t.Fatal(err)
	}
	same(t, installs.InstalledDir(to, "pc", "Jeu (GOG)"))
	if last != 5330 || total != 5330 {
		t.Fatalf("la progression : %d sur %d", last, total)
	}
	if _, err := os.Lstat(source); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("l'ancienne est restée")
	}
	if left, _ := os.ReadDir(installs.MovingDir(to)); len(left) != 0 {
		t.Fatalf("à l'écart : %v", left)
	}
	if err := Installation(context.Background(), from, to, "pc", "Jeu (GOG)", func(int64, int64) {}); !errors.Is(err, installs.ErrUnknown) {
		t.Fatalf("partie, elle se déplace encore : %v", err)
	}
}

// Le même système de fichiers : un changement de nom, sans rien copier.
func TestAnInstallationMovesOnTheSameDisk(t *testing.T) {
	from, to := t.TempDir(), t.TempDir()
	installed(t, from)
	if err := Installation(context.Background(), from, to, "pc", "Jeu (GOG)", func(int64, int64) { t.Fatal("rien ne se copie") }); err != nil {
		t.Fatal(err)
	}
	same(t, installs.InstalledDir(to, "pc", "Jeu (GOG)"))
}

// ANNULÉE, REFUSÉE OU INTERROMPUE, le jeu reste où il était, entier, et rien ne traîne à l'arrivée.
func TestAMoveThatDoesNotFinishChangesNothing(t *testing.T) {
	from := t.TempDir()
	to := otherDisk(t, from)
	source := installed(t, from)
	spareRoom = 1 << 60
	var refused *NoRoomError
	err := Installation(context.Background(), from, to, "pc", "Jeu (GOG)", func(int64, int64) { t.Fatal("rien ne se copie") })
	if !errors.As(err, &refused) || refused.Needed != 1<<60+5330 || refused.Free <= 0 {
		t.Fatalf("pas assez de place : %v", err)
	}
	same(t, source)
	littleRoom(t)
	ctx, cancel := context.WithCancel(context.Background())
	if err := Installation(ctx, from, to, "pc", "Jeu (GOG)", func(moved, _ int64) {
		if moved > 0 {
			cancel()
		}
	}); !errors.Is(err, context.Canceled) {
		t.Fatalf("annulé : %v", err)
	}
	same(t, source)
	if names := installs.Installed(to, "pc"); len(names) != 0 {
		t.Fatalf("à l'arrivée : %v", names)
	}
	if left, _ := os.ReadDir(installs.MovingDir(to)); len(left) != 0 {
		t.Fatalf("à l'écart : %v", left)
	}

	write(t, installs.InstalledDir(to, "pc", "Jeu (GOG)", "autre.txt"), 1)
	if err := Installation(context.Background(), from, to, "pc", "Jeu (GOG)", func(int64, int64) {}); !errors.Is(err, ErrHere) {
		t.Fatalf("une autre installation est là : %v", err)
	}
	same(t, source)

	// Un arrêt au milieu : Purge efface ce qui arrivait.
	write(t, filepath.Join(installs.MovingDir(to), "1-Jeu", "jeu.exe"), 5)
	installs.Purge(to)
	if _, err := os.Stat(installs.MovingDir(to)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("Purge a laissé ce qui arrivait")
	}
}
