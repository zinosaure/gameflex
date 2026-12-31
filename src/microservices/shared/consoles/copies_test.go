package consoles

import (
	"slices"
	"testing"
)

// LA COPIE À JOUER, sur de vraies archives de la bibliothèque : la première de chaque liste est attendue, pour chaque langue.
func TestTheBestCopyOfAGame(t *testing.T) {
	for _, test := range []struct {
		language string
		wanted   string
		copies   []string
	}{
		{"fr", "Army Men - Operation Green (U) (M5) [!].gba", []string{"Army Men - Operation Green (U) (M5) [b1].gba", "Army Men - Operation Green (U) (M5) [!].gba", "Army Men - Operation Green (U) (M5) [hI].gba"}},
		{"fr", "Astro Warrior (U) [!].sms", []string{"Astro Warrior (U) [b1][o1].sms", "Astro Warrior (J).sms", "Astro Warrior (U) [!].sms", "Astro Warrior (U) [b1].sms"}},
		{"fr", "Jeu (F).gba", []string{"Jeu (U) [!].gba", "Jeu (E) (M5) [!].gba", "Jeu (F).gba", "Jeu (J) [!].gba"}},
		{"fr", "Jeu (E) (M5) [!].gba", []string{"Jeu (U) [!].gba", "Jeu (E) (M5) [!].gba", "Jeu (E).gba", "Jeu (J) [!].gba", "Jeu (G) [!].gba"}},
		{"en", "Jeu (U) [!].gba", []string{"Jeu (E) (M5) [!].gba", "Jeu (U) [!].gba", "Jeu (U).gba", "Jeu (J) [!].gba"}},
		{"fr", "Jeu (E).gba", []string{"Jeu (E).gba", "Jeu (J) [!].gba", "Jeu (E) [f_2].gba", "Jeu (E) [t1].gba", "Jeu (E) [T+Fre].gba"}},
		{"en", "Jeu (U) (V1.1).gba", []string{"Jeu (U) (V1.0) [!].gba", "Jeu (U) (V1.1).gba", "Jeu (U) (V1.1) [h1C].gba"}},
		{"fr", "Jeu (Europe) (En,Fr,De) (Rev 1).gba", []string{"Jeu (Europe) (En,Fr,De).gba", "Jeu (Europe) (En) (Rev 2).gba", "Jeu (Europe) (En,Fr,De) (Rev 1).gba", "Jeu (USA).gba"}},
		{"fr", "Jeu (USA, Europe).md", []string{"Jeu (Japan).md", "Jeu (USA, Europe).md", "Jeu (USA).md"}},
		{"en", "Jeu (J).gba", []string{"Jeu (J).gba", "Jeu (U) (Beta).gba", "Jeu (J) [b1].gba"}},
		{"fr", "Jeu (Rev B).md", []string{"Jeu.md", "Jeu (Rev A).md", "Jeu (Rev B).md"}},
	} {
		best := slices.MinFunc(test.copies, func(one, other string) int { return CompareCopies(one, other, test.language) })
		if best != test.wanted {
			t.Errorf("%s : %q, attendu %q", test.language, best, test.wanted)
		}
	}
}

// UN NOM QUI NE DIT RIEN NE CHOISIT RIEN, et une mention qui n'est pas une altération n'en est pas une.
func TestNamesThatSayNothing(t *testing.T) {
	if order := CompareCopies("jeu.gba", "autre.gba", "fr"); order != 0 {
		t.Errorf("deux noms sans mention : %d, attendu 0", order)
	}
	for name, altered := range map[string]bool{
		"Pokemon - Yellow (U) [C][!].gbc": false, "Jeu [F].nes": false, "Jeu (USA) [beta].md": false, "Jeu (M5).gba": false,
		"Jeu [b1].gba": true, "Jeu [f_4].gba": true, "Jeu [hIR00].gba": true, "Jeu [h1C].gbc": true, "Jeu [T-Chi1.0_ABC].gba": true, "Jeu [b].md": true,
	} {
		if AlteredCopy(name) != altered {
			t.Errorf("AlteredCopy(%q) = %v", name, !altered)
		}
	}
}
