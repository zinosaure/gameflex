package docker

import (
	"encoding/json"
	"log/slog"

	"gameflex/consoles"
	"gameflex/emuparams"
)

// emulatorParamsEnv — LES PARAMÈTRES DE L'ÉMULATEUR d'une session streamex
// (#347), lus dans `params/<console>/<émulateur>.json` du dossier et
// passés au conteneur : `GAMEFLEX_EMULATOR_PARAMS=<Settings en JSON>`.
//
// Lus ICI parce que le conteneur ne voit pas le dossier — celui de la
// PS3 ne monte que ses jeux, son firmware et ses propres dossiers. streamex
// les écrit dans le fichier de l'émulateur juste avant de le lancer, donc
// APRÈS les `sed` de l'entrypoint : un paramètre gagne.
//
// Toujours passés, même sans fichier ou désactivés : c'est ce qui permet à
// streamex de RENDRE à l'émulateur ce qu'un lancement précédent avait posé.
// Rien pour une console dont GameFlex ne livre pas de paramètres.
//
// CEUX DE L'ÉMULATEUR CHOISI (StreamexParams) : une console peut livrer les
// paramètres de plusieurs émulateurs, la session n'en fait tourner qu'un.
//
// ET CEUX DU MOTEUR DU JEU par-dessus (`engine`, chantier 36), puis LE CORRECTIF
// DU JEU (`game`, chantier 43), de la bibliothèque ou d'un disque interne
// (`patchDirs`) : emuparams.SettingsFor.
//
// UN PORT REND PAR NOTRE KYTY (chantier 89, moteur 0.2.0) : il prend les
// paramètres du premier émulateur de sa console (KytyPS5 pour la PS5) et la
// fiche de ce jeu (`patches/ps5/<titleId>/`), comme une partie de cette
// console : la mémoire unique, les requêtes d'occlusion, le correctif de code
// (`KYTY_GAME_PATCH`, que run-astrohybrid.sh applique au jeu relié).
func emulatorParamsEnv(root string, patchDirs []string, consoleID, core, engine, game string) (string, bool) {
	if _, ok := consoles.PortByCore(core); ok {
		core = ""
	}
	name, ok := StreamexParams(consoleID, core)
	ref := emuparams.Ref{ConsoleID: consoleID, Emulator: name}
	if !ok || !emuparams.IsShipped(ref) {
		return "", false
	}
	settings := emuparams.Store{Root: root, PatchDirs: patchDirs}.SettingsFor(ref, engine, game)
	encoded, err := json.Marshal(settings)
	if err != nil {
		return "", false
	}
	slog.Info("paramètres de l'émulateur transmis", "console", consoleID, "émulateur", ref.Emulator,
		"état", settings.State, "valeurs", len(settings.Entries), "erreur", settings.Error,
		"moteur", settings.Engine, "préréglage du moteur", settings.EnginePreset, "erreur du moteur", settings.EngineError,
		"correctif du jeu", settings.Game, "erreur du jeu", settings.GameError)

	return "GAMEFLEX_EMULATOR_PARAMS=" + string(encoded), true
}
