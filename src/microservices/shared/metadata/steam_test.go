package metadata

import (
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

// steamGame — un jeu que Steam a installé : son manifeste, et les images que Steam en garde, au chemin donné sous le
// dossier de son identifiant.
func steamGame(t *testing.T, id, name string, pictures map[string]image.Image) string {
	t.Helper()
	home := t.TempDir()
	manifest := filepath.Join(home, "steamapps", "appmanifest_"+id+".acf")
	if err := os.MkdirAll(filepath.Dir(manifest), 0o755); err != nil {
		t.Fatal(err)
	}
	writeSteamManifest(t, manifest, id, name, "1")
	for path, picture := range pictures {
		path = filepath.Join(home, "appcache", "librarycache", id, path)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		file, err := os.Create(path)
		if err != nil {
			t.Fatal(err)
		}
		if filepath.Ext(path) == ".png" {
			err = png.Encode(file, picture)
		} else {
			err = jpeg.Encode(file, picture, nil)
		}
		if err != nil {
			t.Fatal(err)
		}
		file.Close()
	}

	return manifest
}

func writeSteamManifest(t *testing.T, path, id, name, played string) {
	t.Helper()
	content := `"AppState" { "appid" "` + id + `" "name" "` + name + `" "StateFlags" "4" "LastPlayed" "` + played + `" }`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// LA FICHE D'UN JEU STEAM : son nom et son identifiant viennent de son manifeste. Steam le récrit à chaque partie : son
// dossier de métadonnées n'en change pas.
func TestASteamGameIsKnownByItsIdentifier(t *testing.T) {
	manifest := steamGame(t, "620", "Portal 2", nil)

	if name := GameName(manifest); name != "Portal 2" {
		t.Fatalf("nom = %q, want Portal 2", name)
	}
	if key, known := KnownGameKey(manifest, "référence"); key != "steam-620" || !known {
		t.Fatalf("gameid = %q (connu : %v), want steam-620 sans rien lire", key, known)
	}
	writeSteamManifest(t, manifest, "620", "Portal 2", "2")
	if key := GameKey(manifest, "référence"); key != "steam-620" {
		t.Fatalf("gameid = %q après une partie, want steam-620", key)
	}
}

// SES IMAGES SONT CELLES QUE STEAM GARDE, à la racine de son dossier ou dans un dossier au nom de leur empreinte : la
// jaquette, le fond et le logo ; son icône de 32 px n'en est pas une.
func TestASteamGameCarriesSteamsPictures(t *testing.T) {
	manifest := steamGame(t, "620", "Portal 2", map[string]image.Image{
		"library_600x900.jpg":      filled(600, 900, color.White),
		"ab12/library_hero.jpg":    filled(1920, 620, color.White),
		"cd34/logo.png":            filled(640, 360, color.NRGBA{200, 10, 10, 128}),
		"0123456789abcdef0123.jpg": filled(32, 32, color.White),
	})
	root := t.TempDir()

	for kind, want := range map[string]string{KindCover: "cover-512.jpg", KindBackground: "background-512.jpg", KindLogo: "logo-512.png"} {
		path, err := Embedded(root, "steam", manifest, kind, 512)
		if err != nil {
			t.Fatalf("%s : %v", kind, err)
		}
		if path != filepath.Join(root, "steam", "steam-620", "embedded", want) {
			t.Errorf("%s = %s", kind, path)
		}
	}
	if _, err := Embedded(root, "steam", manifest, KindIcon, 256); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("icône = %v, want aucune", err)
	}
	if _, err := Embedded(root, "steam", steamGame(t, "400", "Portal", nil), KindCover, 512); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("un jeu dont Steam n'a rien gardé = %v, want aucune image", err)
	}
}
