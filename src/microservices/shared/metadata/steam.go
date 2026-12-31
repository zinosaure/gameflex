package metadata

import (
	"path/filepath"

	"gameflex/storage"
)

// LA FICHE D'UN JEU STEAM (chantier 98). Son fichier est son manifeste, `steamapps/appmanifest_<identifiant>.acf` : il en
// donne l'identifiant et le nom, celui sous lequel IGDB et SteamGridDB le cherchent. SES IMAGES SONT CELLES QUE STEAM
// GARDE de lui, dans `appcache/librarycache/<identifiant>/` : ce que porte le jeu (`embedded`), sans compte ni réseau.

// steamImages — le nom de chaque image chez Steam, dans l'ordre de préférence. Un jeu ajouté récemment les range chacune
// dans un dossier au nom de leur empreinte ; les autres, à la racine du sien (vus tous les deux le 2026-12-27). Le fond est
// le bandeau de la bibliothèque de Steam, 1920 × 620 ; son icône, 32 px de côté, ne sert pas.
var steamImages = map[string][]string{
	KindCover:      {"library_600x900.jpg", "library_capsule.jpg"},
	KindBackground: {"library_hero.jpg"},
	KindLogo:       {"logo.png"},
}

// steamKey — le `<gameid>` d'un jeu Steam ; vide pour tout autre jeu.
func steamKey(gamePath string) string {
	if id := storage.SteamAppID(gamePath); id != "" {
		return "steam-" + id
	}

	return ""
}

// steamName — le nom que Steam donne au jeu ; vide pour tout autre jeu.
func steamName(gamePath string) string {
	if storage.SteamAppID(gamePath) == "" {
		return ""
	}

	return storage.SteamManifest(gamePath)["name"]
}

// steamSources — les images `kind` que Steam garde du jeu dont `manifest` est le manifeste.
func steamSources(manifest, kind string) []embeddedSource {
	folder := filepath.Join(filepath.Dir(filepath.Dir(manifest)), "appcache", "librarycache", storage.SteamAppID(manifest))
	sources := []embeddedSource{}
	for _, name := range steamImages[kind] {
		sources = append(sources, fileSource(filepath.Join(folder, name))...)
		nested, _ := filepath.Glob(filepath.Join(folder, "*", name))
		for _, path := range nested {
			sources = append(sources, fileSource(path)...)
		}
	}

	return sources
}
