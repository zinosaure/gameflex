package metadata

// LE NOM D'UNE SAUVEGARDE EST CELUI DE SON JEU (le porteur, 2026-11-16 : « Oui il faut les nom des jeux et la console
// dans mes sauvegardes »). Une console récente range la sauvegarde d'un jeu sous son identifiant de titre (saves.Games :
// `01000EA014150000`, CUSA07010, PPSA10594, BLES00783) — le `<gameid>` que GameKey lit dans le jeu même (son paquet
// Switch, son `sce_sys/`, l'ISO d'un PS3). La sauvegarde prend donc le titre du jeu de la bibliothèque qui porte ce
// gameid ; sinon celui qu'elle se donne (le « maintitle » d'une PS4, le PARAM.SFO d'une PS3, le meta.xml d'une Wii U) ;
// son identifiant en dernier, que la page montre alors.
//
// RIEN NE SE RELIT À CHAQUE REQUÊTE : GameKey garde le gameid de chaque jeu par fichier, taille et date — un `stat` par
// jeu, des seules consoles qui ont une sauvegarde. Seule la première demande après un démarrage lit des en-têtes
// (quelques Ko par paquet Switch : 0,64 s pour les 34 jeux Switch de Gamebox, mesuré le 2026-11-16 ; 0,2 ms ensuite) —
// et les jaquettes de la bibliothèque les ont souvent déjà lus.
//
// LE NOM SE GARDE AVEC LA SAUVEGARDE (chantier 76) : ce que la bibliothèque nomme s'écrit dans `titles.json` du
// rangement (saves.Remember), avec la référence et le chemin du jeu ; une sauvegarde dont le jeu est parti garde ainsi
// son nom. L'ordre : la bibliothèque, puis `titles.json` (ce que la bibliothèque disait), puis ce que la sauvegarde dit
// d'elle-même, puis son identifiant.
//
// Chaque kernel donne ses jeux (le serveur : son catalogue, puis ses disques ; le téléphone : sa bibliothèque, puis les
// siens) : la règle, elle, est ici, une fois.

import (
	"path/filepath"
	"slices"
	"strings"

	"gameflex/libretro/discs"
	"gameflex/storage"
	"gameflex/storage/installs"
	"gameflex/storage/saves"
)

// SaveKey — l'identifiant sous lequel une console range la sauvegarde de ce jeu : son `<gameid>` (GameKey) ; pour le PC,
// le nom de ses dossiers (installs.PCGame, `#900`), celui du profil Windows que la partie monte ; pour un `.nup` de la
// Switch 2, le titre qu'il dit (storage.NUPTitle, `#1081`), son `<gameid>` étant sa référence.
func SaveKey(consoleID string, game LibraryGame) string {
	if consoleID == "pc" {
		return installs.PCGame(strings.TrimPrefix(game.RelPath, consoleID+"/"))
	}
	if consoleID == "switch2" {
		if title := storage.NUPTitle(game.Path); title != "" {
			return title
		}
	}

	return GameKey(game.Path, game.Reference)
}

// LibraryGame — un jeu d'une console, tel qu'un kernel le connaît : le chemin que GameKey lit (le dossier qui est ce
// jeu quand il en a un, sinon son fichier), son chemin depuis le dossier des jeux (« ps5/Astro Bot », celui que garde
// `titles.json`), sa référence (le repli de GameKey, celui de ses métadonnées), son titre, et son disque interne ("" :
// la bibliothèque).
type LibraryGame struct {
	Path      string
	RelPath   string
	Reference string
	Title     string
	Disk      string
}

// NameSaves — chaque sauvegarde du rangement `tree` avec le titre, la référence, le disque et le chemin du jeu de
// `library` qui porte son identifiant, ou celui que la sauvegarde dit de son jeu (saves.Game.Key, la Wii U : son code
// produit) ; le premier l'emporte (la bibliothèque, puis les disques, dans l'ordre que le
// kernel les donne). Sans jeu, ce que `titles.json` en a gardé ; sans rien, elle garde son titre. `library` n'est
// demandée qu'une fois par console qui a une sauvegarde — jamais pour la Xbox, dont la sauvegarde est le disque de
// toute la console. La liste ne tombe pas pour un nom qu'elle n'a pas pu garder.
func NameSaves(tree string, games []saves.Game, library func(consoleID string) []LibraryGame) []saves.Game {
	byConsole := map[string]map[string]LibraryGame{}
	known := saves.Known(tree)
	named := []saves.Named{}

	own := map[string][]LibraryGame{}

	for index, game := range games {
		if game.ID == saves.XboxDisk {
			continue
		}
		if saves.Retro(game.Console) {
			if _, read := own[game.Console]; !read {
				own[game.Console] = library(game.Console)
			}
			kept, _ := known(game.Console, game.ID)
			games[index] = nameOwn(game, kept, own[game.Console])
			if title := games[index].Title; title != "" {
				named = append(named, saves.Named{Console: game.Console, Save: game.ID,
					Game: saves.KnownGame{Title: title, ID: games[index].Reference, Path: games[index].Path, Copy: kept.Copy}})
			}

			continue
		}
		found, read := byConsole[game.Console]

		if !read {
			found = map[string]LibraryGame{}

			for _, entry := range library(game.Console) {
				// La référence en repli, comme chaque appel de GameKey : le gameid gardé pour ce fichier est celui
				// que ses métadonnées lisent aussi.
				key := SaveKey(game.Console, entry)

				if _, taken := found[key]; !taken && entry.Title != "" {
					found[key] = entry
				}
			}
			byConsole[game.Console] = found
		}

		entry, here := found[game.ID]
		if !here && game.Key != "" {
			entry, here = found[game.Key]
		}
		if here {
			games[index].Title, games[index].Reference, games[index].Disk, games[index].Path = entry.Title, entry.Reference, entry.Disk, entry.RelPath
			named = append(named, saves.Named{Console: game.Console, Save: game.ID,
				Game: saves.KnownGame{Title: entry.Title, ID: entry.Reference, Path: entry.RelPath}})
		} else if kept, ok := known(game.Console, game.ID); ok {
			games[index].Title, games[index].Path = kept.Title, kept.Path
		} else if kept, ok := known(game.Console, game.Key); ok && game.Key != "" {
			// Le lancement le retient sous SaveKey (rememberLaunched) : le code produit d'un jeu Wii U.
			games[index].Title, games[index].Path = kept.Title, kept.Path
		}
	}
	_ = saves.Remember(tree, named...)

	return games
}

// nameOwn — LE JEU DE CE QU'UN JEU RÉTRO A SAUVEGARDÉ LUI-MÊME (`#1012`, saves/retro.go) : celui que range sa référence, ou qu'une partie a
// retenu (saves.NameWritten) ; sinon, pour une sauvegarde d'avant, celui dont le fichier porte son nom ou son identifiant (carries). Sans jeu
// d'ici, le nom que le rangement ou la sauvegarde en garde.
func nameOwn(save saves.Game, kept saves.KnownGame, library []LibraryGame) saves.Game {
	save.Copy = kept.Copy
	if save.Reference == "" {
		save.Reference = kept.ID
	}
	at := slices.IndexFunc(library, func(game LibraryGame) bool { return save.Reference != "" && game.Reference == save.Reference })
	if at < 0 && save.Reference == "" {
		at = slices.IndexFunc(library, func(game LibraryGame) bool { return carries(game, save.ID) })
	}
	switch {
	case at >= 0:
		save.Title, save.Reference, save.Disk, save.Path = library[at].Title, library[at].Reference, library[at].Disk, library[at].RelPath
	case kept.Title != "":
		save.Title, save.Path = kept.Title, kept.Path
	}

	return save
}

// carries — le fichier de ce jeu porte-t-il cet identifiant : son propre nom (« Sonic.dsv » et « Sonic.nds »), le numéro d'un jeu PSP
// (« [ULES-01045] »), le code d'un jeu GameCube ou Wii (« [RMCP01] ») ?
func carries(game LibraryGame, id string) bool {
	name := strings.TrimSuffix(filepath.Base(game.RelPath), filepath.Ext(game.RelPath))

	return name == id || strings.Contains(name, "["+id) || slices.Contains(discs.SerialsIn(name), id)
}
