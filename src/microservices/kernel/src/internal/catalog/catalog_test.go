package catalog

import (
	"os"
	"path/filepath"
	"testing"

	"gameflex/storage"
)

// library — un dossier de console d'essai, avec ces fichiers.
func library(t *testing.T, files ...string) string {
	t.Helper()
	dir := t.TempDir()
	for _, file := range files {
		path := filepath.Join(dir, file)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	return dir
}

// UN JEU SE TROUVE PAR CE QUE LA LISTE EN DIT : son titre, sans casse, ou sa référence ; un fichier libre comme un dossier. Ce
// qu'elle ne montre pas ne se lance pas : le nom d'un fichier au fond d'un dossier, une entrée cachée.
func TestAGameIsFoundByWhatTheListSays(t *testing.T) {
	dir := library(t, "Sonic.nsp", "Zelda/Zelda [v0].nsp", "Zelda/Zelda [v1].nsp", ".Mario.nsp", "Autre/lisez-moi.txt")
	games := New("switch", dir)
	for identifier, want := range map[string]string{
		"Sonic": "Sonic.nsp", "sonic": "Sonic.nsp", "Sonic.nsp": "Sonic.nsp", storage.RomID("switch", "Sonic.nsp"): "Sonic.nsp",
		"Zelda": "Zelda/Zelda [v0].nsp", " zelda ": "Zelda/Zelda [v0].nsp", storage.RomID("switch", "Zelda"): "Zelda/Zelda [v0].nsp",
	} {
		if game, err := games.Resolve(identifier); err != nil || game.RelPath != want {
			t.Errorf("Resolve(%q) = %q (%v), attendu %q", identifier, game.RelPath, err, want)
		}
	}
	for _, identifier := range []string{"", "Zelda [v1]", ".Mario", "Autre", storage.RomID("switch", "Sonic"), storage.RomID("ps4", "Zelda")} {
		if game, err := games.Resolve(identifier); err == nil {
			t.Errorf("Resolve(%q) = %q, rien attendu", identifier, game.RelPath)
		}
	}
}

// UN JEU PS5 EN ZARCHIVE (#431) : le dossier garde son paquet, que Kyty ne lit
// pas, et se lance par son `.zar` ; un `.extraction` caché, le temps qu'un jeu
// s'archive, n'est pas un jeu.
func TestAPs5GameLaunchesFromItsZarAndHiddenFoldersAreSkipped(t *testing.T) {
	dir := library(t, "Final Fantasy VII/Final Fantasy VII.pkg", "Final Fantasy VII/Final Fantasy VII.zar",
		"Final Fantasy VII/.extraction/decrypted/eboot.bin", "Richman 11/eboot.bin")
	zar := filepath.Join("Final Fantasy VII", "Final Fantasy VII.zar")
	if games := scan("ps5", dir, "Final Fantasy VII"); len(games) != 1 || games[0].RelPath != zar {
		t.Fatalf("Final Fantasy VII : %+v, attendu %q seul", games, zar)
	}
	for title, want := range map[string]string{"Final Fantasy VII": zar, "Richman 11": "Richman 11"} {
		if game, err := New("ps5", dir).Resolve(title); err != nil || game.RelPath != want {
			t.Errorf("%s : %q (%v), attendu %q", title, game.RelPath, err, want)
		}
	}
}

// UN JEU QUI NE SE LANCE PAS SE RECONNAÎT (#431) : Holds le trouve, dossier ou
// archive, et Formats dit ce qu'il aurait fallu.
func TestAGameWithNothingToLaunchIsStillRecognised(t *testing.T) {
	dir := library(t, "Final Fantasy VII Rebirth/Rebirth.pkg", "Stellar Blade.zip", ".cache/x")
	ps5 := New("ps5", dir)
	if _, err := ps5.Resolve("Final Fantasy VII Rebirth"); err == nil {
		t.Fatal("un paquet PS5 seul ne se lance pas")
	}
	if _, err := ps5.Resolve("Stellar Blade"); err == nil {
		t.Fatal("rien ne déplie une archive")
	}
	if !ps5.Holds("final fantasy vii rebirth") || !ps5.Holds("Stellar Blade") || !ps5.Holds(storage.RomID("ps5", "Stellar Blade.zip")) || ps5.Holds("Absent") || ps5.Holds(".cache") {
		t.Fatal("Holds")
	}
	if got := Formats("ps5"); got != ".elf, .zar" {
		t.Errorf("Formats(ps5) = %q", got)
	}
}

// UNE ISO DE PC EST LE JEU (chantier 97) : posée seule ou rangée dans son dossier, elle se lance elle-même (run-pc.sh
// la monte) ; un dossier de PC ne se lance que par son .exe. Sur Xbox, le dossier qui range l'ISO reste le jeu.
func TestAPCIsoIsTheGameItself(t *testing.T) {
	dir := library(t, "Godot TPS Demo (ISO).iso", "Un jeu libre/Un jeu libre.iso", "Godot TPS Demo/Godot.exe")
	catalog := New("pc", dir)
	for identifier, want := range map[string]string{
		"Godot TPS Demo (ISO)": "Godot TPS Demo (ISO).iso",
		"Un jeu libre":         filepath.Join("Un jeu libre", "Un jeu libre.iso"),
		"Godot TPS Demo":       filepath.Join("Godot TPS Demo", "Godot.exe"),
	} {
		game, err := catalog.Resolve(identifier)
		if err != nil || game.RelPath != want {
			t.Errorf("Resolve(%q) = %q (%v), attendu %q", identifier, game.RelPath, err, want)
		}
	}
	if game, err := New("xbox", dir).Resolve("Un jeu libre"); err != nil || game.RelPath != "Un jeu libre" {
		t.Errorf("Xbox : Resolve(Un jeu libre) = %q (%v), attendu le dossier", game.RelPath, err)
	}
}

// CE QU'UN DOSSIER RANGE SOUS UN AUTRE NOM SE LANCE (`#1068`) : la liste montre ces jeux, « Jouer » les refusait.
func TestAGameFolderLaunchesWhatItHolds(t *testing.T) {
	for _, essai := range []struct {
		console, game, want string
		files               []string
	}{
		{"wiiu", "Mario Kart 8", "Mario Kart 8/code/Turbo.rpx", []string{"Mario Kart 8/code/Turbo.rpx", "Mario Kart 8/content/a.bin", "Mario Kart 8/meta/meta.xml"}},
		{"ps3", "Ridge Racer 7", "Ridge Racer 7", []string{"Ridge Racer 7/PS3_DISC.SFB", "Ridge Racer 7/PS3_GAME/PARAM.SFO", "Ridge Racer 7/PS3_GAME/USRDIR/EBOOT.BIN"}},
		{"ps3", "Flower", "Flower", []string{"Flower/PARAM.SFO", "Flower/USRDIR/EBOOT.BIN"}},
		{"ps3", "Ridge Racer 7", "Ridge Racer 7/BLES00001", []string{"Ridge Racer 7/BLES00001/PS3_GAME/USRDIR/EBOOT.BIN"}},
		{"ps4", "Sonic Mania", "Sonic Mania/CUSA07010", []string{"Sonic Mania/CUSA07010/eboot.bin", "Sonic Mania/CUSA07010-UPDATE/eboot.bin"}},
		{"ps5", "Astro Bot", "Astro Bot/PPSA21564-app", []string{"Astro Bot/PPSA21564-app/eboot.bin", "Astro Bot/PPSA21564-app/sce_sys/param.json"}},
		{"xbox", "Halo", "Halo/Halo (Europe)", []string{"Halo/Halo (Europe)/Halo (Europe).iso"}},
		{"wiiu", "Splatoon", "Splatoon", []string{"Splatoon/disque.iso"}},
		{"xbox360", "Fable II", "Fable II/default.xex", []string{"Fable II/default.xex", "Fable II/data/a.bin"}},
	} {
		if game, err := New(essai.console, library(t, essai.files...)).Resolve(essai.game); err != nil || game.RelPath != filepath.FromSlash(essai.want) {
			t.Errorf("%s · %s : %q (%v), attendu %q", essai.console, essai.game, game.RelPath, err, essai.want)
		}
	}
	// Sur PC, les programmes d'un dossier ne sont pas tous le jeu : aucun ne se choisit à sa place.
	if game, err := New("pc", library(t, "Un jeu/bin/redist.exe")).Resolve("Un jeu"); err == nil {
		t.Errorf("PC : %q, rien attendu", game.RelPath)
	}
}
