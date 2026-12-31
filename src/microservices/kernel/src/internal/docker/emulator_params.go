package docker

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"gameflex/consoles"
	"gameflex/emuparams"
	"gameflex/kernel/internal/config"
	"gameflex/storage"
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
//
// Rend aussi ces paramètres : ce que la partie a le droit de faire en dépend (l'internet d'un jeu PC, pcInternet).
func emulatorParamsEnv(root string, patchDirs []string, consoleID, core, engine, game string, choices emuparams.Choices) (string, emuparams.Settings, bool) {
	ref, ok := EmulatorParamsRef(consoleID, core)
	if !ok {
		return "", emuparams.Settings{}, false
	}
	// Les choix ont été revalidés avant le lancement (CheckLaunchChoices) : une erreur ici ne peut venir que d'un
	// fichier changé entre-temps, et la partie part avec la fiche seule, comme pour un correctif illisible.
	settings, err := emuparams.Store{Root: root, PatchDirs: patchDirs}.SettingsWith(ref, engine, game, choices)
	if err != nil {
		slog.Warn("choix du préréglage écartés", "console", consoleID, "jeu", game, "erreur", err)
	}
	encoded, err := json.Marshal(settings)
	if err != nil {
		return "", settings, false
	}
	slog.Info("paramètres de l'émulateur transmis", "console", consoleID, "émulateur", ref.Emulator,
		"état", settings.State, "valeurs", len(settings.Entries), "erreur", settings.Error,
		"moteur", settings.Engine, "préréglage du moteur", settings.EnginePreset, "erreur du moteur", settings.EngineError,
		"correctif du jeu", settings.Game, "erreur du jeu", settings.GameError,
		"choix du lancement", len(choices.Values)+len(choices.Mods))

	return "GAMEFLEX_EMULATOR_PARAMS=" + string(encoded), settings, true
}

// pcInternet — la partie PC a-t-elle internet (#933) : l'interrupteur Internet de sa fiche, que seul un administrateur
// allume (emuparams, `admin`). Elle seule reçoit de quoi le faire (pcRights) ; son bac à sable n'ouvre qu'internet.
func pcInternet(settings emuparams.Settings) bool {
	for _, entry := range settings.Entries {
		if entry.Config == "Environment > GAMEFLEX_PC_INTERNET" {
			return entry.Value == "true"
		}
	}

	return false
}

// EmulatorParamsRef — l'émulateur dont un lancement de ce cœur prend les paramètres : celui du cœur choisi, le premier
// de la console pour un port (il rend par notre Kyty). false : la console n'en livre pas.
func EmulatorParamsRef(consoleID, core string) (emuparams.Ref, bool) {
	if _, ok := consoles.PortByCore(core); ok {
		core = ""
	}
	name, ok := StreamexParams(consoleID, core)
	ref := emuparams.Ref{ConsoleID: consoleID, Emulator: name}

	return ref, ok && emuparams.IsShipped(ref)
}

// patchDirs — le dossier des correctifs de chaque disque interne présent, après celui de la bibliothèque.
func (dockerClient *Client) patchDirs(ctx context.Context) []string {
	var dirs []string
	for _, disk := range dockerClient.InternalDisks(ctx) {
		// Un disque absent n'apporte rien.
		if disk.Present {
			dirs = append(dirs, disk.Section("patches"))
		}
	}

	return dirs
}

// CheckLaunchChoices — les choix du préréglage d'un lancement, revalidés avant de lancer quoi que ce soit : ce que le
// préréglage du jeu n'offre pas se refuse (emuparams.RefusedError). Des choix pour une console sans paramètres aussi.
func (dockerClient *Client) CheckLaunchChoices(ctx context.Context, consoleID, core, engine, game string, choices emuparams.Choices) error {
	if len(choices.Values) == 0 && len(choices.Mods) == 0 {
		return nil
	}
	ref, ok := EmulatorParamsRef(consoleID, core)
	if !ok {
		return &emuparams.RefusedError{Reasons: []string{consoleID + ": its emulator has no settings to choose"}}
	}
	_, err := emuparams.Store{Root: config.StorageDir, PatchDirs: dockerClient.patchDirs(ctx)}.SettingsWith(ref, engine, game, choices)

	return err
}

// UN JEU PC SE JOUE AVEC L'ÉMULATEUR DE SON INSTALLATION (le porteur, 2026-12-09 : « si on a installé avec Proton alors
// le jeu doit se lancer avec proton et les parametre de prereglage comme avec les parametre de l'installation », puis
// « Verrouillé ») : son correctif, écrit à l'installation (WritePCInstallPatch), le désigne, et chaque lancement le
// prend (PCInstalledCore). Passer de Proton à Wine retouchait le préfixe de l'installation à chaque fois (run-pc.sh) ;
// changer d'émulateur, c'est réinstaller le jeu.

// pcRefs — les émulateurs de la console PC qui livrent des paramètres, et le cœur de chacun.
func pcRefs() ([]emuparams.Ref, map[emuparams.Ref]string) {
	refs, cores := []emuparams.Ref{}, map[emuparams.Ref]string{}
	for _, core := range StreamexCores("pc") {
		if ref, ok := EmulatorParamsRef("pc", core); ok {
			refs = append(refs, ref)
			cores[ref] = core
		}
	}

	return refs, cores
}

// PCInstalledCore — le cœur de l'installation du jeu PC `reference`, que désigne son correctif. false : il n'en a pas.
func (dockerClient *Client) PCInstalledCore(ctx context.Context, reference string) (string, bool) {
	core, ok := PCInstalledCores(config.StorageDir, dockerClient.patchDirs(ctx), []string{reference})[reference]

	return core, ok
}

// PCInstalledCores — le cœur de l'installation de chaque jeu PC de `references` qui a un correctif (la bibliothèque
// `root`, puis les dossiers de correctifs des disques) ; pour la liste des jeux aussi (RomEntry.InstalledWith), où la
// fiche montre l'émulateur verrouillé.
func PCInstalledCores(root string, patchDirs []string, references []string) map[string]string {
	refs, cores := pcRefs()
	store := emuparams.Store{Root: root, PatchDirs: patchDirs}
	found := map[string]string{}
	for _, reference := range references {
		if ref, ok := store.PatchedEmulator(reference, refs); ok {
			found[reference] = cores[ref]
		}
	}

	return found
}

// WritePCInstallPatch — le correctif du jeu PC `reference` (`title`) à son installation, dans la bibliothèque :
// l'émulateur de `core`, son préréglage avec les choix de l'installation, et ses étapes (`steps`, depuis la source du jeu ; aucune pour un seul programme).
func WritePCInstallPatch(core, engine, reference, title string, choices emuparams.Choices, steps []string) error {
	return writePCInstallPatch(emuparams.Store{Root: config.StorageDir, AfterWrite: storage.AdoptParentOwner}, core, engine,
		reference, title, choices, steps, time.Now())
}

func writePCInstallPatch(store emuparams.Store, core, engine, reference, title string, choices emuparams.Choices, steps []string, at time.Time) error {
	// Sans cœur demandé, la partie prend le premier de la console (streamexEmulatorFor) : le correctif aussi.
	if cores := StreamexCores("pc"); core == "" && len(cores) > 0 {
		core = cores[0]
	}
	ref, ok := EmulatorParamsRef("pc", core)
	if !ok {
		return fmt.Errorf("%s: this emulator has no settings", core)
	}
	description := fmt.Sprintf("Installed with %s on %s: every launch of this game uses this emulator and these settings; "+
		"installing it again rewrites them.", core, at.Format("2006-01-02"))

	return store.InstallPatch(ref, engine, reference, title, description, choices, steps)
}
