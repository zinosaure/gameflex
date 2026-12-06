package catalog

import (
	"os"
	"path/filepath"
	"testing"

	"gameflex/storage"
)

// writeManifest — un manifeste de Steam, à la forme qu'il écrit.
func writeManifest(t *testing.T, library, id, name, flags, size string) {
	t.Helper()
	text := `"AppState"
{
	"appid"		"` + id + `"
	"universe"		"1"
	"name"		"` + name + `"
	"StateFlags"		"` + flags + `"
	"installdir"		"` + name + `"
	"SizeOnDisk"		"` + size + `"
	"InstalledDepots"
	{
		"` + id + `1"
		{
			"manifest"		"123"
			"size"		"999"
		}
	}
	"UserConfig"
	{
		"language"		"french"
	}
}
`
	if err := os.WriteFile(filepath.Join(library, "appmanifest_"+id+".acf"), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// LES JEUX STEAM (chantier 98, S3) : un par manifeste, entièrement installé, par ordre de nom ; ni un jeu en cours de
// téléchargement, ni les outils de Steam (Proton, ses environnements, les bibliothèques communes) ; aucun sans dossier.
func TestSteamGamesAreTheInstalledManifests(t *testing.T) {
	library := SteamLibrary(t.TempDir())
	if games := SteamGames(library); len(games) != 0 {
		t.Fatalf("sans dossier : %v", games)
	}
	if err := os.MkdirAll(library, 0o755); err != nil {
		t.Fatal(err)
	}
	writeManifest(t, library, "620", "Portal 2", "4", "13000000000")
	writeManifest(t, library, "400", "portal", "6", "4000000000")   // une mise à jour attend : toujours jouable
	writeManifest(t, library, "570", "Dota 2", "1026", "100")       // en cours de téléchargement
	writeManifest(t, library, "2805730", "Proton 9.0", "4", "1000") // un outil
	writeManifest(t, library, "1628350", "Steam Linux Runtime 3.0 (sniper)", "4", "1000")
	writeManifest(t, library, "228980", "Steamworks Common Redistributables", "4", "1000")
	if err := os.WriteFile(filepath.Join(library, "appmanifest_1.acf"), []byte("pas un manifeste"), 0o644); err != nil {
		t.Fatal(err)
	}

	games := SteamGames(library)
	if len(games) != 2 || games[0].Title != "portal" || games[1].Title != "Portal 2" {
		t.Fatalf("jeux = %+v, attendu portal puis Portal 2", games)
	}
	if games[1].RelPath != "appmanifest_620.acf" || games[1].SizeBytes != 13000000000 {
		t.Fatalf("Portal 2 = %+v", games[1])
	}

	// Le lancement le retrouve par son nom (ce que la page envoie) comme par la référence du listing.
	steam := Steam(func() string { return library })
	for _, identifier := range []string{"Portal 2", "portal 2", storage.RomID("steam", "appmanifest_620.acf")} {
		game, err := steam.Resolve(identifier)
		if err != nil || game.RelPath != "appmanifest_620.acf" {
			t.Errorf("Resolve(%q) = %+v, %v", identifier, game, err)
		}
	}
	if _, err := steam.Resolve("Dota 2"); err == nil {
		t.Error("un jeu en cours de téléchargement ne se lance pas")
	}
}
