package emuparams

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

const (
	outputResolution = "Environment > KYTY_OUTPUT_RESOLUTION"
	codePatch        = "Environment > KYTY_GAME_PATCH"
)

// Un correctif de code de deux modifications, la seconde éteinte.
const twoMods = `{"id":"PPSA10665","version":"01.003.004","process":"eboot.bin","mods":[` +
	`{"name":"Output 1920x1080","enabled":true,"memory":[{"offset":"0xbd392c","off":"48b8","on":"48b9"}]},` +
	`{"name":"Interface <4K>","enabled":false,"memory":[{"offset":"0x11c1471","off":"7c1c","on":"9090"}]}]}`

func fieldNamed(form GameForm, id string) (Param, bool) {
	for _, field := range form.Params {
		if field.ID == id {
			return field, true
		}
	}

	return Param{}, false
}

// LE FORMULAIRE D'UN JEU : les champs fermés qui valent jeu par jeu, ceux que sa fiche pose, ses modifications ; chaque
// valeur celle que le jeu lancerait. Le texte libre n'y est pas.
func TestTheGameFormShowsWhatTheGameWouldLaunch(t *testing.T) {
	store := Store{Root: t.TempDir()}
	writeGamePatch(t, filepath.Join(store.Root, "patches"), "ps5", "PPSA10665", "KytyPS5", map[string]any{
		"hdrSdrWhite": "150", "outputResolution": "1440", "gamePatch": twoMods,
	})
	form := store.GameForm(kyty, "", "PPSA10665")
	if form.Error != "" || !form.Patched || form.Name != "PPSA10665" {
		t.Fatalf("la fiche : %+v", form)
	}
	if field, ok := fieldNamed(form, "outputResolution"); !ok || field.Value != "1440" || len(field.Options) != 3 {
		t.Fatalf("la résolution de la console, de la fiche : %+v", field)
	}
	if field, ok := fieldNamed(form, "hdrSdrWhite"); !ok || field.Value != "150" {
		t.Fatalf("un champ que la fiche pose : %+v", field)
	}
	if field, ok := fieldNamed(form, "unifiedMemory"); !ok || field.Value != true {
		t.Fatalf("un champ de jeu, à la valeur de l'émulateur : %+v", field)
	}
	for _, id := range []string{"gamePatch", "engineSettings", "sound", "dynarec"} {
		if _, ok := fieldNamed(form, id); ok {
			t.Fatalf("%s n'est pas au formulaire d'un jeu", id)
		}
	}
	if len(form.Mods) != 2 || form.Mods[0].Name != "Output 1920x1080" || !form.Mods[0].Enabled ||
		form.Mods[1].Name != "Interface <4K>" || form.Mods[1].Enabled {
		t.Fatalf("les modifications : %+v", form.Mods)
	}

	plain := store.GameForm(kyty, "", "PPSA00001")
	if plain.Patched || len(plain.Mods) != 0 {
		t.Fatalf("un jeu sans fiche : %+v", plain)
	}
	if _, ok := fieldNamed(plain, "hdrSdrWhite"); ok {
		t.Fatalf("sans fiche, seuls les champs de jeu : %+v", plain.Params)
	}
}

// LES CHOIX D'UN LANCEMENT passent par-dessus la fiche, pour ce lancement seul : une valeur, une modification allumée,
// une autre éteinte ; le correctif réécrit garde le reste tel quel.
func TestLaunchChoicesLayOverTheGamePatch(t *testing.T) {
	store := Store{Root: t.TempDir()}
	writeGamePatch(t, filepath.Join(store.Root, "patches"), "ps5", "PPSA10665", "KytyPS5", map[string]any{
		"outputResolution": "1440", "gamePatch": twoMods,
	})
	settings, err := store.SettingsWith(kyty, "", "PPSA10665", Choices{
		Values: map[string]any{"outputResolution": "1080", "unifiedMemory": false},
		Mods:   map[string]bool{"Output 1920x1080": false, "Interface <4K>": true},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := valueAt(settings, outputResolution); got != "1080" {
		t.Fatalf("la résolution choisie : %q", got)
	}
	patch := valueAt(settings, codePatch)
	if !strings.Contains(patch, `"name":"Output 1920x1080"`) || !strings.Contains(patch, `"name":"Interface <4K>"`) ||
		strings.Count(patch, `"enabled":true`) != 1 || strings.Contains(patch, "\n") || !strings.Contains(patch, `"offset":"0x11c1471"`) {
		t.Fatalf("le correctif réécrit : %s", patch)
	}
	if strings.Index(patch, `"enabled":true`) < strings.Index(patch, "Output 1920x1080") {
		t.Fatalf("c'est la seconde qui s'allume : %s", patch)
	}

	again := store.SettingsFor(kyty, "", "PPSA10665")
	if valueAt(again, outputResolution) != "1440" || valueAt(again, codePatch) != twoMods {
		t.Fatalf("rien ne s'enregistre : %+v", again)
	}
	if none, err := store.SettingsWith(kyty, "", "PPSA10665", Choices{}); err != nil || valueAt(none, outputResolution) != "1440" {
		t.Fatalf("sans choix, la fiche : %v %+v", err, none)
	}
}

// CE QUE LE PRÉRÉGLAGE N'OFFRE PAS SE REFUSE, et rien n'est posé : un champ texte, une valeur hors de la liste, un
// paramètre inconnu, une modification que le correctif n'a pas, des modifications pour un jeu sans correctif.
func TestLaunchChoicesOutsideTheFormAreRefused(t *testing.T) {
	store := Store{Root: t.TempDir()}
	writeGamePatch(t, filepath.Join(store.Root, "patches"), "ps5", "PPSA10665", "KytyPS5", map[string]any{"gamePatch": twoMods})
	for _, choices := range []Choices{
		{Values: map[string]any{"engineSettings": "r.Foo=1"}},
		{Values: map[string]any{"outputResolution": "720"}},
		{Values: map[string]any{"sound": "dummy"}},
		{Values: map[string]any{"nope": true}},
		{Mods: map[string]bool{"Something else": true}},
	} {
		var refused *RefusedError
		if _, err := store.SettingsWith(kyty, "", "PPSA10665", choices); !errors.As(err, &refused) {
			t.Fatalf("%+v : %v", choices, err)
		}
	}
	var refused *RefusedError
	if _, err := store.SettingsWith(kyty, "", "PPSA00001", Choices{Mods: map[string]bool{"Output 1920x1080": true}}); !errors.As(err, &refused) {
		t.Fatalf("un jeu sans correctif : %v", err)
	}
}

// LES MODIFICATIONS QUI SUIVENT LA RÉSOLUTION DE LA CONSOLE (`when`) : allumées exactement quand elle a leur valeur, à la
// fiche comme au choix d'un lancement ; le préréglage ne les montre pas et un lancement ne peut pas les choisir.
func TestModsFollowingAParamAreNotChoices(t *testing.T) {
	const following = `{"id":"PPSA10665","mods":[` +
		`{"name":"Output 2560x1440","enabled":false,"when":{"outputResolution":"1440"},"memory":[]},` +
		`{"name":"Output 1920x1080","enabled":true,"when":{"outputResolution":"1080"},"memory":[]},` +
		`{"name":"Interface in 4K","enabled":true,"translations":{"fr":"Interface en 4K"},"memory":[]}]}`
	store := Store{Root: t.TempDir()}
	writeGamePatch(t, filepath.Join(store.Root, "patches"), "ps5", "PPSA10665", "KytyPS5", map[string]any{
		"outputResolution": "1440", "gamePatch": following,
	})
	form := store.GameForm(kyty, "", "PPSA10665")
	if len(form.Mods) != 1 || form.Mods[0].Name != "Interface in 4K" || form.Mods[0].Translations["fr"] != "Interface en 4K" {
		t.Fatalf("seule la modification libre est au préréglage : %+v", form.Mods)
	}
	enabled := func(patch, name string) bool {
		at := strings.Index(patch, `"name":"`+name+`"`)
		if at < 0 {
			t.Fatalf("%s absente : %s", name, patch)
		}
		object := patch[strings.LastIndex(patch[:at], "{"):]
		object = object[:strings.Index(object, "}")]

		return strings.Contains(object, `"enabled":true`)
	}
	atFiche := valueAt(store.SettingsFor(kyty, "", "PPSA10665"), codePatch)
	if !enabled(atFiche, "Output 2560x1440") || enabled(atFiche, "Output 1920x1080") || !enabled(atFiche, "Interface in 4K") {
		t.Fatalf("en 1440p, la sortie 1440p : %s", atFiche)
	}
	chosen, err := store.SettingsWith(kyty, "", "PPSA10665", Choices{Values: map[string]any{"outputResolution": "2160"}})
	if err != nil {
		t.Fatal(err)
	}
	if patch := valueAt(chosen, codePatch); enabled(patch, "Output 2560x1440") || enabled(patch, "Output 1920x1080") {
		t.Fatalf("en 4K, aucune des deux : %s", patch)
	}
	if _, err := store.SettingsWith(kyty, "", "PPSA10665", Choices{Mods: map[string]bool{"Output 1920x1080": true}}); err == nil {
		t.Fatal("une modification qui suit la résolution ne se choisit pas")
	}
}

// UN PARAMÈTRE PROPRE À UN MOTEUR n'est au préréglage que d'un jeu de ce moteur, qui dit le nom de son moteur.
func TestEngineParamsOnlyForTheirEngine(t *testing.T) {
	store := Store{Root: t.TempDir()}
	if _, ok := fieldNamed(store.GameForm(kyty, "", "PPSA10665"), "renderHeight"); ok {
		t.Fatal("la hauteur de rendu d'Unreal pour un jeu d'un autre moteur")
	}
	form := store.GameForm(kyty, "unreal", "PPSA10665")
	if field, ok := fieldNamed(form, "renderHeight"); !ok || field.Engine != "unreal" || form.EngineName != "Unreal Engine" {
		t.Fatalf("un jeu Unreal : %+v %q", field, form.EngineName)
	}
	if _, err := store.SettingsWith(kyty, "", "PPSA10665", Choices{Values: map[string]any{"renderHeight": "720"}}); err == nil {
		t.Fatal("la hauteur de rendu choisie pour un jeu qui n'est pas Unreal")
	}
}

// L'INTERNET D'UN JEU PC (#933) : éteint par défaut, au préréglage de chaque jeu, et réservé à l'administrateur — un
// membre renvoie la valeur du jeu sans être refusé, mais ne l'allume pas.
func TestTheInternetOfAPCGameIsTheAdministratorsChoice(t *testing.T) {
	store := Store{Root: t.TempDir()}
	for _, ref := range []Ref{{ConsoleID: "pc", Emulator: "wine"}, {ConsoleID: "pc", Emulator: "proton"}} {
		field, ok := fieldNamed(store.GameForm(ref, "", ""), "internet")
		if !ok || field.Type != "switch" || field.Value != false || !field.Admin || !field.PerGame {
			t.Fatalf("%s : l'interrupteur au préréglage : %+v", ref.Emulator, field)
		}
		// Sans fichier, rien n'est posé : run-pc.sh le tient pour éteint.
		if got := valueAt(store.SettingsFor(ref, "", ""), "Environment > GAMEFLEX_PC_INTERNET"); got == "true" {
			t.Fatalf("%s : éteint par défaut : %q", ref.Emulator, got)
		}
		var refused *RefusedError
		if _, err := store.SettingsWith(ref, "", "", Choices{Values: map[string]any{"internet": true}}); !errors.As(err, &refused) {
			t.Fatalf("%s : un membre l'allume : %v", ref.Emulator, err)
		}
		if _, err := store.SettingsWith(ref, "", "", Choices{Values: map[string]any{"internet": false, "windowsVersion": "win7"}}); err != nil {
			t.Fatalf("%s : un membre renvoie la valeur du jeu : %v", ref.Emulator, err)
		}
		settings, err := store.SettingsWith(ref, "", "", Choices{Values: map[string]any{"internet": true}, ByAdmin: true})
		if err != nil || valueAt(settings, "Environment > GAMEFLEX_PC_INTERNET") != "true" {
			t.Fatalf("%s : l'administrateur l'allume : %v %+v", ref.Emulator, err, settings)
		}
	}
}
