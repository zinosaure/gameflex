package emuparams

// LE PRÉRÉGLAGE D'UN JEU, AU LANCEMENT (chantier 95, P4) — le porteur, 2026-12-01 : « il faut que dans préréglage des
// jeux on puisse avoir le formulaire du patch du jeu afin de voir/choisir le mode qu'on veut. Ça sera plus facile pour
// tester. » La fiche d'un jeu de la bibliothèque montre, avant « Jouer » :
//
//   - les paramètres à choix fermé (une liste, un interrupteur) qui ont un sens jeu par jeu (`perGame` dans la liste
//     livrée : la résolution de la console…), et ceux que la fiche du jeu pose ;
//   - les modifications de son correctif de code (un correctif GoldHEN en JSON, `KYTY_GAME_PATCH`), une case chacune.
//
// Chacun prérempli par ce que le jeu lancerait : le fichier de l'émulateur, le préréglage de son moteur, sa fiche. Ce que
// le joueur y change est un CHOIX DE LANCEMENT, comme l'émulateur et le BIOS : rien ne s'enregistre ; le lancement le
// pose par-dessus la fiche (SettingsWith), après l'avoir revalidé. Le texte libre (réglages d'un moteur, correctif
// entier) reste à la fiche, que l'administrateur écrit : un lancement n'y glisse rien.

import (
	"bytes"
	"encoding/json"
	"sort"
	"strings"
)

// GameForm — le préréglage d'un jeu tel que sa fiche le montre.
type GameForm struct {
	Emulator string `json:"emulator"`
	// Game — l'identifiant du jeu (CUSA…, PPSA…) ; Patched — il a une fiche pour cet émulateur, dont Name et
	// Description, ce qui y a été mesuré.
	Game        string `json:"game"`
	Patched     bool   `json:"patched"`
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
	// EngineName — le nom du moteur de ce jeu (« Unreal Engine »), quand il est reconnu : le titre de la section où
	// vont ses paramètres propres (Param.Engine).
	EngineName string `json:"engineName,omitempty"`
	// Params — les champs, leur valeur celle que ce jeu lancerait.
	Params []Param `json:"params"`
	// Mods — les modifications de son correctif de code, dans son ordre.
	Mods []Mod `json:"mods"`
	// Error — la fiche ou le fichier de l'émulateur ne se lit pas : ce qui en est dit.
	Error string `json:"error,omitempty"`
}

// Mod — une modification d'un correctif de code. Name l'identifie (les choix d'un lancement la nomment ainsi) ;
// Translations — son nom dans d'autres langues, par code de langue (`"translations": {"fr": "…"}` dans la fiche), que la
// page montre à la place du nom anglais du correctif.
type Mod struct {
	Name         string            `json:"name"`
	Enabled      bool              `json:"enabled"`
	Translations map[string]string `json:"translations,omitempty"`
}

// Choices — ce qu'un lancement change au préréglage de son jeu : des valeurs de champs (par identifiant de
// paramètre), et des modifications du correctif de code allumées ou éteintes (par leur nom).
type Choices struct {
	Values map[string]any  `json:"values,omitempty"`
	Mods   map[string]bool `json:"mods,omitempty"`
	// ByAdmin — le lancement vient d'un administrateur : lui seul change un paramètre `admin` (#933). Le kernel le pose
	// d'après le compte, jamais la requête.
	ByAdmin bool `json:"-"`
}

func (c Choices) empty() bool { return len(c.Values) == 0 && len(c.Mods) == 0 }

// GameForm — le préréglage de ce jeu (`game`, son identifiant) sur cet émulateur, son moteur (`engine`) compris.
func (s Store) GameForm(ref Ref, engine, game string) GameForm {
	form := GameForm{Emulator: ref.Emulator, Game: game, Params: []Param{}, Mods: []Mod{}}
	mu.Lock()
	defer mu.Unlock()
	definition, _, err := s.definitionLocked(ref)
	if err != nil {
		form.Error = err.Error()

		return form
	}
	definition = withShippedTexts(definition, ref)
	values, fiche, err := s.gameValuesLocked(ref, definition, engine, game)
	if err != nil {
		form.Error = err.Error()
	}
	if fiche != nil {
		form.Patched, form.Name, form.Description = true, fiche.Name, fiche.Description
	}
	if name, known := knownEngine(engine); known {
		form.EngineName = name
	}
	for _, id := range definition.Params.keys {
		p := definition.Params.values[id]
		if offered(id, p, engine, fiche) {
			field := fieldOf(id, p)
			field.Value = values[id]
			form.Params = append(form.Params, field)
		}
	}
	if _, patch, ok := codePatchOf(definition, values); ok {
		for _, item := range patch["mods"].([]any) {
			mod, _ := item.(map[string]any)
			name, _ := mod["name"].(string)
			enabled, _ := mod["enabled"].(bool)
			// Une modification qui suit un paramètre (`when`) n'est pas un choix : ce paramètre la décide.
			if _, follows := mod["when"]; name != "" && !follows {
				item := Mod{Name: name, Enabled: enabled}
				if texts, ok := mod["translations"].(map[string]any); ok {
					item.Translations = map[string]string{}
					for language, text := range texts {
						if text, ok := text.(string); ok && text != "" {
							item.Translations[language] = text
						}
					}
				}
				form.Mods = append(form.Mods, item)
			}
		}
	}

	return form
}

// SettingsWith — SettingsFor, puis les choix du lancement par-dessus. Un choix que le préréglage du jeu n'offre pas (un
// paramètre absent de son formulaire, une valeur hors de sa liste, une modification que son correctif n'a pas) refuse
// le tout (RefusedError) : le lancement le dit plutôt que de partir avec autre chose que ce qui a été choisi.
func (s Store) SettingsWith(ref Ref, engine, game string, choices Choices) (Settings, error) {
	settings := s.SettingsFor(ref, engine, game)
	if choices.empty() {
		return settings, nil
	}
	mu.Lock()
	defer mu.Unlock()
	definition, _, err := s.definitionLocked(ref)
	if err != nil {
		return settings, err
	}
	definition = withShippedTexts(definition, ref)
	values, fiche, _ := s.gameValuesLocked(ref, definition, engine, game)
	chosen, err := chosenValues(definition, values, engine, fiche, choices)
	if err != nil {
		return settings, err
	}
	layValues(&settings, definition, chosen)
	followMods(&settings, definition)

	return settings, nil
}

// offered — le champ est-il au préréglage d'un jeu : un choix fermé, qui a un sens jeu par jeu ou que la fiche pose, et
// propre au moteur de ce jeu s'il est propre à un moteur.
func offered(id string, p param, engine string, fiche *gamePatch) bool {
	if p.Type != "select" && p.Type != "switch" {
		return false
	}
	if p.Engine != "" && p.Engine != engine {
		return false
	}
	if p.PerGame {
		return true
	}
	if fiche != nil {
		_, set := fiche.Values[id]

		return set
	}

	return false
}

// gameValuesLocked — ce que ce jeu lancerait, paramètre par paramètre : le fichier de l'émulateur, le préréglage de son
// moteur s'il est actif, sa fiche (les valeurs qu'elle pose et que l'émulateur accepte). `fiche` : nil sans fiche ;
// `err` : une fiche illisible (le reste vaut quand même).
func (s Store) gameValuesLocked(ref Ref, definition file, engine, game string) (map[string]any, *gamePatch, error) {
	values := map[string]any{}
	for _, id := range definition.Params.keys {
		values[id] = definition.Params.values[id].Value
	}
	lay := func(over map[string]any) {
		for id, value := range over {
			if p, ok := definition.Params.get(id); ok {
				if accepted, err := p.accept(value); err == nil {
					values[id] = accepted
				}
			}
		}
	}
	if name, known := knownEngine(engine); known && engineConsoles[ref.ConsoleID] {
		if setting := s.engineLocked(ref, definition, engine, name); setting.Error == "" && setting.Enabled && setting.Preset != "" {
			for _, item := range s.presetsLocked(ref, definition) {
				if item.ID == setting.Preset && item.Error == "" {
					lay(item.Values)
				}
			}
		}
	}
	if !validGame(game) {
		return values, nil, nil
	}
	fiche, err := s.gamePatchOf(definition, ref.ConsoleID, game)
	if fiche != nil {
		lay(fiche.Values)
	}

	return values, fiche, err
}

// codePatchOf — le correctif de code que ce jeu lancerait : la valeur d'un paramètre texte qui est un correctif GoldHEN
// en JSON (un objet et ses `mods`) ; son paramètre, et le correctif décodé.
func codePatchOf(definition file, values map[string]any) (string, map[string]any, bool) {
	for _, id := range definition.Params.keys {
		if definition.Params.values[id].Type != "text" {
			continue
		}
		text, ok := values[id].(string)
		if !ok || !strings.HasPrefix(strings.TrimSpace(text), "{") {
			continue
		}
		var patch map[string]any
		if json.Unmarshal([]byte(text), &patch) != nil {
			continue
		}
		if _, ok := patch["mods"].([]any); ok {
			return id, patch, true
		}
	}

	return "", nil, false
}

// chosenValues — les choix d'un lancement, revalidés, en valeurs à poser : celles des champs, et le correctif de code
// réécrit avec ses modifications allumées ou éteintes.
func chosenValues(definition file, values map[string]any, engine string, fiche *gamePatch, choices Choices) (map[string]any, error) {
	chosen := map[string]any{}
	var refused []string
	for id, value := range choices.Values {
		p, ok := definition.Params.get(id)
		if !ok || !offered(id, p, engine, fiche) {
			refused = append(refused, id+": not offered for a game")

			continue
		}
		accepted, err := p.accept(value)
		if err != nil {
			refused = append(refused, id+": "+err.Error())

			continue
		}
		// Un membre peut renvoyer la valeur du jeu (la page envoie ce qu'elle montre), pas en changer.
		if p.Admin && !choices.ByAdmin && accepted != values[id] {
			refused = append(refused, id+": only an administrator changes it")

			continue
		}
		chosen[id] = accepted
	}
	if len(choices.Mods) > 0 {
		if id, patch, ok := codePatchOf(definition, values); !ok {
			refused = append(refused, "mods: this game has no code patch")
		} else {
			known := map[string]bool{}
			for _, item := range patch["mods"].([]any) {
				mod, _ := item.(map[string]any)
				name, _ := mod["name"].(string)
				if _, follows := mod["when"]; follows {
					continue
				}
				if on, chose := choices.Mods[name]; chose && mod != nil {
					mod["enabled"] = on
				}
				known[name] = true
			}
			for name := range choices.Mods {
				if !known[name] {
					refused = append(refused, "mods: « "+name+" » is not in this game's code patch")
				}
			}
			var encoded bytes.Buffer
			encoder := json.NewEncoder(&encoded)
			encoder.SetEscapeHTML(false)
			if err := encoder.Encode(patch); err != nil {
				refused = append(refused, "mods: "+err.Error())
			}
			chosen[id] = strings.TrimSpace(encoded.String())
		}
	}
	if len(refused) > 0 {
		sort.Strings(refused)

		return nil, &RefusedError{Reasons: refused}
	}

	return chosen, nil
}

// LES MODIFICATIONS QUI SUIVENT UN PARAMÈTRE (le porteur, 2026-12-04 : les interrupteurs « Output 2560x1440 » et
// « Output 1920x1080 » de FF XVI, « on ne comprend pas la différence […] ça devrait juste être un selectbox ») : une
// modification du correctif de code qui porte `"when": {"<paramètre>": "<valeur>", …}` est allumée exactement quand
// chacun de ces paramètres a cette valeur au lancement, éteinte sinon — la sortie 1080p du jeu suit la résolution de la
// console. Le préréglage ne la montre pas et un lancement ne la choisit pas : c'est le paramètre qui se choisit.
// Kyty ignore la clé `when` (une clé inconnue d'une modification GoldHEN).
func followMods(settings *Settings, definition file) {
	entryOf := func(config string) (int, bool) {
		for index := range settings.Entries {
			if settings.Entries[index].Config == config {
				return index, true
			}
		}

		return 0, false
	}
	textOf := func(id string) (string, bool) {
		p, ok := definition.Params.get(id)
		if !ok {
			return "", false
		}
		if index, ok := entryOf(normalConfig(p.Config)); ok {
			return settings.Entries[index].Value, true
		}

		return scalarText(p.Value)
	}
	for _, id := range definition.Params.keys {
		p := definition.Params.values[id]
		if p.Type != "text" {
			continue
		}
		index, ok := entryOf(normalConfig(p.Config))
		if !ok || !strings.HasPrefix(strings.TrimSpace(settings.Entries[index].Value), "{") {
			continue
		}
		var patch map[string]any
		if json.Unmarshal([]byte(settings.Entries[index].Value), &patch) != nil {
			continue
		}
		mods, ok := patch["mods"].([]any)
		if !ok {
			continue
		}
		changed := false
		for _, item := range mods {
			mod, _ := item.(map[string]any)
			when, _ := mod["when"].(map[string]any)
			if len(when) == 0 {
				continue
			}
			on := true
			for param, wanted := range when {
				want, _ := scalarText(wanted)
				if have, known := textOf(param); !known || have != want {
					on = false
				}
			}
			if enabled, _ := mod["enabled"].(bool); enabled != on {
				mod["enabled"] = on
				changed = true
			}
		}
		if !changed {
			continue
		}
		var encoded bytes.Buffer
		encoder := json.NewEncoder(&encoded)
		encoder.SetEscapeHTML(false)
		if encoder.Encode(patch) == nil {
			settings.Entries[index].Value = strings.TrimSpace(encoded.String())
		}
	}
}
