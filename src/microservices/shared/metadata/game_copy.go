package metadata

import (
	"archive/zip"
	"log/slog"

	"gameflex/libretro/archive"
	"gameflex/storage/saves"
)

// PlayedCopy — LA COPIE QU'UN COMPTE JOUE D'UNE ARCHIVE QUI EN TIENT PLUSIEURS (`#1057`) : son nom dans l'archive ; vide quand elle n'en
// tient qu'une. GameFlex lançait la plus grosse, donc souvent une copie abîmée ou retouchée à côté de la bonne (787 des 1 666
// archives de Game Boy Advance de la bibliothèque du porteur), et la région venait au hasard.
//
// UN JEU DÉJÀ JOUÉ GARDE LA SIENNE (le porteur, 2026-12-27) : un état ne se relit qu'avec la copie qui l'a écrit. Elle se retient au premier
// lancement avec le nom du jeu de ses sauvegardes (`titles.json`, qui les suit d'un serveur à l'autre). Des sauvegardes sans copie retenue
// sont d'avant : elles viennent de la plus grosse. Sinon, la meilleure pour la langue du joueur (archive.Best).
//
// `tree` : le rangement du compte (saves.Tree) ; `game` : le jeu tel que ses sauvegardes le nomment, demandé seulement pour le retenir.
func PlayedCopy(tree, consoleID, reference, gamePath, language string, game func() saves.KnownGame) string {
	if !archive.Is(gamePath) {
		return ""
	}
	opened, err := zip.OpenReader(gamePath)
	if err != nil {
		return ""
	}
	defer opened.Close()
	copies := archive.Copies(opened.File, consoleID)
	if len(copies) == 0 {
		return ""
	}
	known, _ := saves.Known(tree)(consoleID, reference)
	played := archive.Named(copies, known.Copy)
	switch {
	case played != nil:
		return played.Name
	case saves.HasRetro(tree, consoleID, reference):
		played = archive.Game(opened.File)
	default:
		played = archive.Best(copies, language)
	}
	kept := game()
	kept.Copy = played.Name
	if err := saves.Remember(tree, saves.Named{Console: consoleID, Save: reference, Game: kept}); err != nil {
		slog.Warn("played copy not kept", "console", consoleID, "error", err)
	}

	return played.Name
}
