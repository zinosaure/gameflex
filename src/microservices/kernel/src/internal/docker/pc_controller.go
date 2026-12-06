package docker

import (
	"gameflex/consoles"
	"gameflex/emuparams"
	"gameflex/kernel/internal/config"
)

// LA MANETTE D'UN JEU PC (chantier 97). Le porteur, 2026-12-05 : « ok on met Xbox, mais je n'avais pas demandé DualSense
// mais manette de PlayStation », puis : « il faut qu'on choisit la disposition qu'on souhaite (Xbox, Nintendo Switch
// (switch 2) ou PlayStation (dualsense)) et ensuite on fait le mapping », et Xbox par défaut.
//
// Le jeu voit TOUJOURS une manette Xbox 360 (celle de l'image, en XInput : la seule que Wine lui passe bien — une
// DualSense faite par Wine depuis un nœud `event` n'atteint pas le jeu, journal 965). Le réglage `controller` de la
// fiche Wine (shipped/pc/wine.json) ne choisit que la manette DESSINÉE : la `Pad` de la partie, une console dont la page
// connaît la manette, et le profil monté (profiles/<Pad>.json), qui envoie chaque bouton sur la Xbox 360 :
//
//   - Xbox (« xbox360 ») : tel quel ;
//   - Nintendo Switch 2 (« switch2 ») : par étiquette (le A de droite est le A de la Xbox) ;
//   - PlayStation (« ps5 », la DualSense) : ✕ ○ □ △ sur A B X Y, Create, Options et PS sur Back, Start et Guide.
//
// Ce que chaque bouton envoie au jeu se change dans le préréglage, retenu par le navigateur pour ce jeu
// (pad-mapping.js de la page) : le kernel n'en sait rien.
var pcControllerPads = map[string]string{
	"xbox":        "xbox360",
	"switch":      "switch2",
	"playstation": "ps5",
}

// pcControllerAddress — l'adresse du réglage `controller` dans la fiche Wine.
const pcControllerAddress = "Environment > GAMEFLEX_PC_CONTROLLER"

// SessionPad — la manette d'une partie : pour un jeu PC, celle que dessinent sa fiche et le préréglage du lancement ;
// pour Steam (chantier 98), la Xbox 360 que son image présente, comme le défaut de la console PC ; sinon consoles.PadOf
// (la sienne, ou celle qu'un port déclare).
func SessionPad(console, core string, choices emuparams.Choices) string {
	if console == "steam" {
		return pcControllerPads["xbox"]
	}
	if console != "pc" {
		return consoles.PadOf(console, core)
	}
	pad := pcControllerPads["xbox"]
	ref, ok := EmulatorParamsRef("pc", core)
	if !ok {
		return pad
	}
	// Un jeu PC n'a pas d'identifiant : pas de correctif à lire. Des choix refusés : la partie part avec la fiche seule
	// (emulatorParamsEnv), la manette aussi ; une valeur inconnue garde la Xbox.
	settings, _ := emuparams.Store{Root: config.StorageDir}.SettingsWith(ref, "", "", choices)
	for _, entry := range settings.Entries {
		if chosen, known := pcControllerPads[entry.Value]; known && entry.Config == pcControllerAddress {
			pad = chosen
		}
	}

	return pad
}
