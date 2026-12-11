package docker

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"gameflex/storage/installs"
)

// UNE INSTALLATION INTERROMPUE, DITE RÉUSSIE (le porteur, 2026-12-09 : « si c'est bon ça passe en installed ») : le
// raccourci que l'installateur a posé (ici, sur le bureau du compte qui l'a lancé, dans son profil) dit le jeu
// installé, comme à la fin d'une installation de run-pc.sh. testdata/test-game.lnk est un raccourci créé sous Wine par
// un installateur d'essai : il lance C:\Games\TestGame\game.exe.
func TestAConfirmedPCInstallKeepsWhatItsInstallerShortcutStarts(t *testing.T) {
	place, saves := PCPlace{Root: t.TempDir()}, t.TempDir()
	shortcut, err := os.ReadFile(filepath.Join("testdata", "test-game.lnk"))
	if err != nil {
		t.Fatal(err)
	}
	write := func(path string, content []byte, at time.Time) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, content, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
	}
	started := time.Now().Add(-time.Hour)
	prefix := installs.InstalledDir(place.Root, "pc", "Test Game")
	write(filepath.Join(prefix, PCSourceFile), []byte("Test Game\n"), started)
	write(filepath.Join(prefix, PCInstallingFile), nil, started)
	// D'avant l'installation : ignoré. Une désinstallation : écartée.
	write(filepath.Join(prefix, "drive_c", "users", "Public", "Desktop", "Ancien.lnk"), shortcut, started.Add(-time.Hour))
	write(filepath.Join(prefix, "drive_c", "ProgramData", "Microsoft", "Windows", "Start Menu", "Programs", "Test Game", "Uninstall Test Game.lnk"),
		shortcut, started.Add(time.Minute))
	write(filepath.Join(saves, "gino", "streamex", "pc", "profiles", "Test Game", "Desktop", "Test Game.lnk"), shortcut, started.Add(time.Minute))

	target, err := ConfirmPCInstall(place, "Test Game", PCProfiles(saves, "Test Game"))
	if err != nil || target != `C:\Games\TestGame\game.exe` {
		t.Fatalf("ConfirmPCInstall = %q, %v", target, err)
	}
	game, err := os.ReadFile(filepath.Join(prefix, PCInstalledFile))
	if err != nil || string(game) != "C:\\Games\\TestGame\\game.exe\nC:\\Games\\TestGame\n" {
		t.Fatalf("le jeu installé = %q, %v", game, err)
	}
	if _, err := os.Stat(filepath.Join(prefix, PCInstallingFile)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("l'installation est encore en cours : %v", err)
	}
	if installation, ok := readPCInstallation(place, "Test Game"); !ok || !installation.Installed {
		t.Fatalf("l'installation n'est pas un jeu installé : %+v", installation)
	}
	if _, err := ConfirmPCInstall(place, "Test Game", nil); !errors.Is(err, ErrPCAlreadyInstalled) {
		t.Fatalf("une seconde fois = %v, attendu ErrPCAlreadyInstalled", err)
	}
	if _, err := ConfirmPCInstall(place, "Absent", nil); !errors.Is(err, installs.ErrUnknown) {
		t.Fatalf("une installation absente = %v, attendu installs.ErrUnknown", err)
	}

	// Sans raccourci de l'installateur, rien ne dit quel programme lancer : refusé, l'installation reste inachevée.
	bare := installs.InstalledDir(place.Root, "pc", "Sans raccourci")
	write(filepath.Join(bare, PCSourceFile), []byte("Sans raccourci\n"), started)
	write(filepath.Join(bare, PCInstallingFile), nil, started)
	if _, err := ConfirmPCInstall(place, "Sans raccourci", nil); !errors.Is(err, ErrPCNoShortcut) {
		t.Fatalf("sans raccourci = %v, attendu ErrPCNoShortcut", err)
	}
	if _, err := os.Stat(filepath.Join(bare, PCInstalledFile)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("un jeu installé a été écrit sans raccourci")
	}
}

// LES ARGUMENTS D'UN RACCOURCI, coupés comme lnk-target.py les coupe.
func TestShortcutArgumentsSplitLikeRunPC(t *testing.T) {
	got := splitWindowsArguments(`-dx12  "C:\Mon dossier\config.ini" -windowed`)
	want := []string{"-dx12", `C:\Mon dossier\config.ini`, "-windowed"}
	if len(got) != len(want) {
		t.Fatalf("arguments = %q", got)
	}
	for index := range want {
		if got[index] != want[index] {
			t.Fatalf("arguments = %q", got)
		}
	}
}
