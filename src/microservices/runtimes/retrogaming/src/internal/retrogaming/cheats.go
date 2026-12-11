package retrogaming

import (
	"fmt"
	"os"

	"gameflex/libretro/cheats"
	"gameflex/libretro/engine"
)

// LES CODES DE TRICHE D'UNE PARTIE (`#884`, chantier 102) : ceux du dossier du jeu, `cheats/<console>/<gameid>/`, que
// le kernel monte seul de `cheats/`, en écriture (GAMEFLEX_CHEATS_DIR), et ce que le compte en a allumé,
// `saves/<compte>/cheats/<console>/<gameid>.txt`. Le paquet partagé les lit et les range (cheats.Load, cheats.Save) :
// les codes ajoutés à la main vont dans `<compte>.txt` du dossier, que tous les comptes voient, et aucun code ne
// s'allume tout seul.
//
// Ils remplacent le fichier du lot 0 (`saves/<compte>/cheats/<référence>.cht`, les codes et leur état ensemble) : aucun
// code n'y était enregistré, ni sur la dev ni sur la release, le 2026-12-08.

// Cheat — un code, tel qu'il voyage entre la page et la partie (le message `setcheats`, son accusé `cheats`, et
// `started`).
type Cheat = cheats.Cheat

// cheatPlaces — le dossier du jeu et le fichier de ce que le compte a allumé. Vides quand le kernel n'a pas nommé le jeu
// (un runtime lancé à la main) : les codes s'appliquent alors sans être gardés.
func cheatPlaces(savesRoot, username, consoleID string) (dir, activation string) {
	dir = os.Getenv("GAMEFLEX_CHEATS_DIR")
	gameKey := os.Getenv("GAMEFLEX_GAME_KEY")
	if dir == "" || gameKey == "" || username == "" {
		return "", ""
	}

	return dir, cheats.ActivationFile(savesRoot, username, consoleID, gameKey)
}

// unsavedCheats — la liste telle qu'elle s'applique sans dossier : chaque code d'une ligne et borné (cheats.Code) ; un
// code vide ou trop long refuse la liste.
func unsavedCheats(wanted []Cheat) ([]Cheat, error) {
	out := make([]Cheat, len(wanted))
	for i, cheat := range wanted {
		code, err := cheats.Code(cheat.Code)
		if err != nil {
			return nil, fmt.Errorf("code %d: %w", i+1, err)
		}
		out[i] = Cheat{Code: code, Enabled: cheat.Enabled, Description: cheat.Description, Origin: cheat.Origin}
	}

	return out, nil
}

// engineCheats — la liste telle que le moteur l'applique : le code et son état, à son index. La description et
// l'origine ne regardent que la page et le disque.
func engineCheats(list []Cheat) []engine.Cheat {
	out := make([]engine.Cheat, len(list))
	for i, cheat := range list {
		out[i] = engine.Cheat{Code: cheat.Code, Enabled: cheat.Enabled}
	}

	return out
}
