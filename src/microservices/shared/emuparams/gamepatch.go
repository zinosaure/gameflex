package emuparams

// LES RÉGLAGES D'UN JEU SONT DES CORRECTIFS (chantier 43, #630) — « on ne va pas
// rajouter des lignes dans le réglage pour les milliers de jeux qui existent » (le
// porteur, 2026-11-05). Ils vivent où vivent les correctifs :
//
//	patches/<console>/<identifiant>/settings.json
//
// et se listent, se suppriment et se rapatrient comme eux : l'écran Correctifs, la
// fédération, le miroir. Rien ici ne parcourt de liste : un lancement lit le seul
// fichier de son jeu. Sans lui, le jeu suit la fiche de l'émulateur et son moteur.
//
// L'identifiant (CUSA…, PPSA…, 0100D1B006744000 pour la Switch), chaque lanceur le
// lit au jeu (storage.GameTitleID) : un nom de dossier change d'un joueur à l'autre.
// Un jeu PC n'en a pas : c'est sa référence dans la bibliothèque (storage.RomID), et
// son correctif s'écrit à son installation (InstallPatch).

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// gamePatchFile — le fichier d'un correctif qui porte des réglages.
const gamePatchFile = "settings.json"

// gamePattern — la forme d'un identifiant : il devient un nom de dossier. Celui
// d'un jeu PlayStation, les 16 chiffres hexadécimaux d'un titre Switch, ou la
// référence d'un jeu PC.
var gamePattern = regexp.MustCompile(`^(?:[A-Z]{4}[0-9]{5}|[0-9A-F]{16}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`)

func validGame(game string) bool { return gamePattern.MatchString(game) }

// gamePatch — `settings.json`. `name` et `description` sont pour qui le lit : ce
// qui a été mesuré, avec la date.
type gamePatch struct {
	Name        string         `json:"name,omitempty"`
	System      string         `json:"system"`
	Description string         `json:"description,omitempty"`
	Values      map[string]any `json:"values"`
	// Steps — les programmes de l'installation d'un jeu PC, dans leur ordre, quand elle en a plusieurs (`#1103`, InstallPatch).
	Steps []string `json:"steps,omitempty"`
}

// gamePatchOf — le correctif de ce jeu pour cet émulateur : celui de la
// bibliothèque, sinon celui d'un disque interne (PatchDirs). Un fichier d'un
// autre émulateur (`system`) ne le concerne pas. nil : aucun correctif.
func (s Store) gamePatchOf(definition file, consoleID, game string) (*gamePatch, error) {
	for _, dir := range append([]string{filepath.Join(s.Root, "patches")}, s.PatchDirs...) {
		content, err := os.ReadFile(filepath.Join(dir, consoleID, game, gamePatchFile))
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		var patch gamePatch
		if err == nil {
			err = json.Unmarshal(content, &patch)
		}
		if err != nil {
			return nil, fmt.Errorf("game patch %s: unreadable: %w", game, err)
		}
		if !strings.EqualFold(patch.System, definition.System) {
			continue
		}

		return &patch, nil
	}

	return nil, nil
}

// LE CORRECTIF D'UN JEU PC SE FAIT À SON INSTALLATION (le porteur, 2026-12-09 : « chaque jeux PC installés sur Wine ou
// Proton, doit garder l'emulateur par defaut dont on a installé le jeu. […] si on a installé avec Proton alors le jeu
// doit se lancer avec proton et les parametre de prereglage comme avec les parametre de l'installation. On va garder
// les info dans sont fichier correctif ») : son émulateur (`system`), et son préréglage tel que l'installation l'a lancé,
// champ par champ. Une installation suivante le réécrit ; un lancement ne le touche pas, ses choix ne valent que pour lui.

// InstallPatch — écrit dans la bibliothèque le correctif du jeu `game` pour l'émulateur `ref` : `name` (le nom du jeu),
// `description`, chaque champ de son préréglage, les choix de l'installation (`choices`) par-dessus, et ses étapes (`steps`, vide pour un seul programme). Un
// correctif précédent n'y entre pas : l'installation part du fichier de l'émulateur et de son moteur.
func (s Store) InstallPatch(ref Ref, engine, game, name, description string, choices Choices, steps []string) error {
	if !validGame(game) {
		return fmt.Errorf("game patch %q: not a game identifier", game)
	}
	mu.Lock()
	defer mu.Unlock()
	definition, _, err := s.definitionLocked(ref)
	if err != nil {
		return err
	}
	values, _, _ := s.gameValuesLocked(ref, definition, engine, "")
	chosen, err := chosenValues(definition, values, engine, nil, choices)
	if err != nil {
		return err
	}
	patch := gamePatch{Name: name, System: definition.System, Description: description, Values: map[string]any{}, Steps: steps}
	for _, id := range definition.Params.keys {
		if !offered(id, definition.Params.values[id], engine, nil) {
			continue
		}
		if value, ok := chosen[id]; ok {
			patch.Values[id] = value
		} else if values[id] != nil {
			patch.Values[id] = values[id]
		}
	}
	var content bytes.Buffer
	encoder := json.NewEncoder(&content)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "    ")
	if err := encoder.Encode(patch); err != nil {
		return err
	}

	return s.writeFile(filepath.Join(s.Root, "patches", ref.ConsoleID, game, gamePatchFile), content.Bytes())
}

// PatchedEmulator — l'émulateur, parmi `refs` (ceux d'une console), que désigne le correctif du jeu `game` par son
// `system` : celui de l'installation d'un jeu PC (InstallPatch). Le premier correctif trouvé, comme gamePatchOf : celui
// de la bibliothèque, sinon celui d'un disque. false : aucun correctif, illisible, ou d'aucun de ces émulateurs.
func (s Store) PatchedEmulator(game string, refs []Ref) (Ref, bool) {
	if len(refs) == 0 {
		return Ref{}, false
	}
	mu.Lock()
	defer mu.Unlock()
	if patch, ok := s.firstPatchLocked(refs[0].ConsoleID, game); ok {
		for _, ref := range refs {
			if definition, _, err := s.definitionLocked(ref); err == nil && strings.EqualFold(definition.System, patch.System) {
				return ref, true
			}
		}
	}

	return Ref{}, false
}

// InstallSteps — les étapes de la dernière installation du jeu `game` de cette console (InstallPatch) ; aucune quand elle n'a lancé qu'un programme. Un correctif
// vient aussi d'un ami : ce qu'il nomme se vérifie avant de se lancer.
func (s Store) InstallSteps(consoleID, game string) []string {
	mu.Lock()
	defer mu.Unlock()
	patch, _ := s.firstPatchLocked(consoleID, game)

	return patch.Steps
}

// firstPatchLocked — le premier correctif du jeu `game`, quel que soit son émulateur, comme gamePatchOf : celui de la bibliothèque, sinon celui d'un disque.
// Faux sans correctif, ou illisible.
func (s Store) firstPatchLocked(consoleID, game string) (gamePatch, bool) {
	if !validGame(game) {
		return gamePatch{}, false
	}
	for _, dir := range append([]string{filepath.Join(s.Root, "patches")}, s.PatchDirs...) {
		content, err := os.ReadFile(filepath.Join(dir, consoleID, game, gamePatchFile))
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		var patch gamePatch
		if err != nil || json.Unmarshal(content, &patch) != nil {
			return gamePatch{}, false
		}

		return patch, true
	}

	return gamePatch{}, false
}
