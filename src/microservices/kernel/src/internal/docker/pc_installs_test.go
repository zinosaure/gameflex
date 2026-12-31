package docker

import (
	"os"
	"path/filepath"
	"testing"

	"gameflex/storage"
	"gameflex/storage/installs"
)

// pcPrefix — un préfixe de jeu PC à `place` : sa source, et achevé ou non.
func pcPrefix(t *testing.T, place PCPlace, name, source string, installed bool) {
	t.Helper()
	prefix := installs.InstalledDir(place.Root, "pc", name)
	if err := os.MkdirAll(prefix, 0o755); err != nil {
		t.Fatal(err)
	}
	if source != "" {
		_ = os.WriteFile(filepath.Join(prefix, PCSourceFile), []byte(source+"\n"), 0o644)
	}
	if installed {
		_ = os.WriteFile(filepath.Join(prefix, PCInstalledFile), []byte("C:\\Game\\game.exe\n"), 0o644)
	}
}

// UN JEU PC INSTALLÉ SE LANCE DEPUIS LE PREMIER EMPLACEMENT QUI L'A (chantier 99) : ce serveur, puis les disques dans
// leur ordre ; une installation inachevée ne compte pas. Sa source partie, il se trouve par le nom que la liste montre,
// sa référence ou le nom de sa source ; son RelPath est sa source, qui redonne le même préfixe. Sans source, rien ne se
// monte en lecture (ni ISO, ni loop).
func TestAnInstalledPCGameLaunchesFromTheFirstPlaceThatHasIt(t *testing.T) {
	server, nuxbox, gamebox := PCPlace{Root: t.TempDir()}, PCPlace{Disk: "Nuxbox", Root: t.TempDir()}, PCPlace{Disk: "Gamebox", Root: t.TempDir()}
	places := []PCPlace{server, nuxbox, gamebox}
	pcPrefix(t, server, "setup_audacity", "setup_audacity.exe", false) // inachevée ici
	pcPrefix(t, gamebox, "setup_audacity", "setup_audacity.exe", true)
	pcPrefix(t, nuxbox, "setup_audacity", "setup_audacity.exe", true)
	pcPrefix(t, gamebox, "Gone", "Gone", true)
	pcPrefix(t, nuxbox, "Unknown", "", true)

	installation, found := FindPCInstallation(places, "setup_audacity.exe")
	if !found || installation.Place.Disk != "Nuxbox" || installation.Portable {
		t.Fatalf("le premier emplacement qui l'a : %+v %v", installation, found)
	}
	// La copie que la page montrait passe devant (`#1067`) ; un emplacement où elle n'est pas, ou inconnu, ne change rien.
	for shown, want := range map[string]string{"Gamebox": "Gamebox", "Nuxbox": "Nuxbox", "": "Nuxbox", "parti": "Nuxbox"} {
		if installation, found := FindPCInstallation(PCPlaceFirst(places, shown), "setup_audacity.exe"); !found || installation.Place.Disk != want {
			t.Errorf("montré sur %q : %+v %v, attendu %q", shown, installation, found, want)
		}
	}
	if _, found := FindPCInstallation([]PCPlace{server}, "setup_audacity.exe"); found {
		t.Fatal("une installation inachevée compte")
	}
	for _, identifier := range []string{"gone", "Gone", storage.RomID("pc", "Gone")} {
		game, installation, ok := InstalledPCGame(places, identifier)
		if !ok || game.RelPath != "Gone" || installation.Place.Disk != "Gamebox" {
			t.Errorf("%q : %+v %+v %v", identifier, game, installation, ok)
		}
	}
	for _, identifier := range []string{"Unknown", ""} {
		if _, _, ok := InstalledPCGame(places, identifier); ok {
			t.Errorf("%q se lance sans source", identifier)
		}
	}
	if pcGameIsISO(SpawnSpec{Console: "pc", GameRelPath: "Un jeu.iso", WithoutSource: true}) {
		t.Error("sans source, une ISO se monterait")
	}
	if got := InstallsRootOn("/gameflex", "Nuxbox"); got != filepath.Join(internalDisksDir, "Nuxbox") {
		t.Errorf("un disque : %q", got)
	}
	if got := InstallsRootOn("/gameflex", ""); got != "/gameflex" {
		t.Errorf("ce serveur : %q", got)
	}
}

// UN JEU SANS INSTALLATEUR (chantier 99) : marqué installé à l'emplacement choisi, sans partie ; une seconde fois au
// même endroit, refusé ; ailleurs, une seconde installation.
func TestAGameWithoutInstallerIsMarkedInstalled(t *testing.T) {
	server, nuxbox := PCPlace{Root: t.TempDir()}, PCPlace{Disk: "Nuxbox", Root: t.TempDir()}
	installation, err := MarkPCPortable(nuxbox, "Godot/Godot.exe")
	if err != nil || installation.Name != "Godot" || installation.Source != "Godot" || !installation.Portable {
		t.Fatalf("%+v %v", installation, err)
	}
	read, ok := PCInstallationOf(nuxbox, "Godot/Godot.exe")
	if !ok || !read.Installed || !read.Portable || read.Reference() != storage.RomID("pc", "Godot") {
		t.Fatalf("relu : %+v %v", read, ok)
	}
	if _, err := MarkPCPortable(nuxbox, "Godot/Godot.exe"); err != ErrPCAlreadyInstalled {
		t.Fatalf("deux fois au même endroit : %v", err)
	}
	if _, err := MarkPCPortable(server, "Godot"); err != nil {
		t.Fatalf("ailleurs : %v", err)
	}
	if found := PCInstallations(nuxbox); len(found) != 1 || found[0].Place.Disk != "Nuxbox" {
		t.Fatalf("listées : %+v", found)
	}
}
