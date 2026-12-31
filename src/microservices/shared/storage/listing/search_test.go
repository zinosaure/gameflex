package listing

import (
	"sort"
	"strings"
	"testing"
)

// ranked — les titres qui répondent à une recherche, dans l'ordre où la page les montre : leur rang, puis leur nom.
func ranked(typed string, titles ...string) []string {
	query := NewQuery(typed)
	type hit struct {
		rank  int
		title string
	}
	hits := []hit{}
	for _, title := range titles {
		if rank, found := query.Rank(title); found {
			hits = append(hits, hit{rank, title})
		}
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].rank != hits[j].rank {
			return hits[i].rank < hits[j].rank
		}

		return hits[i].title < hits[j].title
	})
	found := []string{}
	for _, hit := range hits {
		found = append(found, hit.title)
	}

	return found
}

// CE QUI SE TAPE TROUVE LE JEU, comme les vrais noms l'écrivent (No-Intro, GoodTools, les dossiers d'une bibliothèque) :
// sans accents, sans ponctuation, les mots dans n'importe quel ordre, un numéro en chiffres ou en romain, des initiales.
func TestAQueryFindsTheGameAsItIsWritten(t *testing.T) {
	for _, line := range []struct {
		typed, title string
		found        bool
	}{
		{"pokémon", "Pokemon - Version Noire (France) (NDSi Enhanced)", true},
		{"pokemon", "Pokémon Rouge", true},
		{"POKEMON noire france", "Pokemon - Version Noire (France) (NDSi Enhanced)", true},
		{"asterix obelix", "Astérix & Obélix XXL 2 - Mission: WiFix (France)", true},
		{"spiderman", "Marvel's Spider-Man 2", true},
		{"spider man", "Marvel's Spider-Man 2", true},
		{"tony hawks", "Tony Hawk's Pro Skater 2 (USA, Europe)", true},
		{"l'âge de glace", "L'Age de Glace 2 (France)", true},
		{"zelda link", "Zelda II - The Adventure of Link (U)", true},
		{"the legend of zelda", "Legend of Zelda, The - A Link To The Past Four Swords", true},
		{"final fantasy 7", "Final Fantasy VII Remake", true},
		{"final fantasy vii", "Final Fantasy 7 Remake", true},
		{"final fantasy 7", "Final Fantasy XII International [SLPM-66750]", false},
		{"street fighter 2", "Street Fighter II' - Special Champion Edition (USA)", true},
		{"megaman x", "Mega Man X (USA)", true},
		{"ff7", "[PS1] Final Fantasy VII [F] [Disc1of3][SCES-00868]", true},
		{"ff vii", "Final Fantasy VII", true},
		{"gta 5", "Grand Theft Auto V", true},
		{"gta", "Grand Theft Auto - Chinatown Wars (USA)", true},
		{"botw", "The Legend of Zelda - Breath of the Wild", true},
		{"smb3", "Super Mario Bros. 3 (E) [!]", true},
		{"SLES-54185", "Dirge of Cerberus - Final Fantasy VII [E-F-G-I-S] [SLES-54185]", true},
		{"ドラゴン", "ドラゴンクエスト", true},
		{"マリ", "スーパーマリオ", true},
		{"r-type", "R-Type III", true},
		{"r-type", "SD Gundam - Gachapon Senshi 4 - NewType Story (J)", false},
		{"metroid prime", "Metroid - Zero Mission (USA)", false},
		{"kart 9", "Mario Kart 8 Deluxe", false},
		{"mario ka", "Super Mario Kart (USA)", true},
		{"mariokart", "Super Mario Kart (USA)", true},
		{"spider man", "The Amazing Spiderman", true},
	} {
		if _, found := NewQuery(line.typed).Rank(line.title); found != line.found {
			t.Errorf("« %s » et « %s » = %v, attendu %v", line.typed, line.title, found, line.found)
		}
	}
	for typed, short := range map[string]bool{"": true, "z": true, " é ": true, "!!": true, "ze": false, "マリ": false} {
		if got := NewQuery(typed).TooShort(); got != short {
			t.Errorf("« %s » trop court = %v, attendu %v", typed, got, short)
		}
	}
}

// LE PLUS PERTINENT D'ABORD : le titre exact, ceux qui commencent ainsi, ceux dont un mot commence ainsi, les initiales, les
// mots dans l'ordre, les mots épars, l'intérieur d'un mot ; les copies altérées d'un jeu après toutes les autres.
func TestTheMostRelevantTitleComesFirst(t *testing.T) {
	for _, line := range []struct {
		typed string
		order []string
	}{
		{"mario", []string{"Mario (World)", "Mario Kart 64", "Mario Party DS (USA)", "Dr. Mario (E)", "Super Mario Bros. (E) [!]", "Supermario War",
			"Mario Dragon (SMB1 Hack)", "Super Mario Bros. (E) [b1]", "Super Mario Bros. (JU) (PRG0) (Font Hack by V1.0 Clomax Dominion)", "Super Mario Bros. (JU) [hFFE][o1]",
			"Super Mario Bros. 3 (Mega Man (U) Hack)"}},
		{"pirates", []string{"Pirates! (U)", "Pirates of the Caribbean (France)", "Pirates! (U) (Beta)"}},
		{"final fantasy 7", []string{"Final Fantasy VII [F] [Disc1of3][SCES-00868]", "Final Fantasy VII Remake", "Crisis Core - Final Fantasy VII [F] [ULES-01045]",
			"Final Fantasy 7 (FF1 Hack)"}},
		{"ff7", []string{"Final Fantasy VII", "Final Fantasy VII Remake", "Dirge of Cerberus - Final Fantasy VII"}},
		{"gta", []string{"GTA VI", "Grand Theft Auto - Chinatown Wars (USA)", "GT Advance 2 - Rally Racing"}},
		{"sonic 2", []string{"Sonic The Hedgehog 2 (World)", "2 Games in 1 - Sonic Advance & Chu Chu Rocket!", "Sonic The Hedgehog 2 (World) (Beta)"}},
		{"mario ka", []string{"Mario Kart 64", "Super Mario Kart (USA)"}},
		{"tetris", []string{"Tetris (World) (Rev 1)", "Tetris 2 (USA)", "Magical Tetris Challenge (USA)", "Tetris (Beta 2)", "Tetris (U) [T+Fre]", "Magical Tetris Challenge (Kiosk)"}},
	} {
		// Donnés à l'envers : l'ordre vient du rang et du nom, pas de la liste.
		reversed := make([]string, len(line.order))
		for index, title := range line.order {
			reversed[len(line.order)-1-index] = title
		}
		if got := ranked(line.typed, reversed...); strings.Join(got, "\n") != strings.Join(line.order, "\n") {
			t.Errorf("« %s » =\n%s\nattendu\n%s", line.typed, strings.Join(got, "\n"), strings.Join(line.order, "\n"))
		}
	}
}
