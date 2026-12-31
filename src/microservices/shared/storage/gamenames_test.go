package storage

import "testing"

// LA SÉRIE QUE DIT LE NOM, puis le rattachement à une série plus courte de
// la même liste.
func TestSeriesFromName(t *testing.T) {
	for name, want := range map[string]string{
		"[PS1] Final Fantasy IX [F] [Disc1of4][SLES-02966]":                 "Final Fantasy",
		"[PS1] Final Fantasy Anthology - Final Fantasy IV [E] [SCES-03840]": "Final Fantasy Anthology",
		"[PS1] Final Fantasy Origins - Final Fantasy I [E] [SLES-04034]":    "Final Fantasy Origins",
		"[PS1] Command & Conquer [F] [GDI Disc][SLES-00531]":                "Command & Conquer",
		"[PS1] Parasite Eve II [F] [Disc1of2][SLES-02559]":                  "Parasite Eve",
		"[PS1] Tekken 3 [E] [SCES-01237]":                                   "Tekken",
		"[PS1] Tekken [E] [SCES-00005]":                                     "Tekken",
		"[PS1] Ace Combat 3 - Electrosphere [E-F-G-I-S] [SCES-02066]":       "Ace Combat",
		"[PS1] Gran Turismo 2 - GT Mode [E-F-G-I-S] [SCES-12380]":           "Gran Turismo",
		"[PS1] Crash Team Racing [E-F-G-I-N-S] [SCES-02105] [Patched]":      "Crash Team Racing",
		"Legend of Zelda, The (USA)":                                        "The Legend of Zelda",
		"Mega Man 2 (U)":                                                    "Mega Man",
		"Final Fantasy: Crystal Chronicles (Europe)":                        "Final Fantasy",
		"1942 (Japan, USA) (En)":                                            "1942",
	} {
		if got := SeriesFromName(name); got != want {
			t.Errorf("SeriesFromName(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestFoldSeries(t *testing.T) {
	known := map[string]string{
		"final fantasy": "Final Fantasy", "final fantasy anthology": "Final Fantasy Anthology",
		"final fantasy origins": "Final Fantasy Origins", "crash team racing": "Crash Team Racing",
		"crash bandicoot": "Crash Bandicoot", "tekken": "Tekken",
	}
	for series, want := range map[string]string{
		"Final Fantasy Anthology": "Final Fantasy",
		"Final Fantasy Origins":   "Final Fantasy",
		"Final Fantasy":           "Final Fantasy",
		"Crash Team Racing":       "Crash Team Racing",
		"Tekken Tag Tournament":   "Tekken",
	} {
		if got := FoldSeries(series, known); got != want {
			t.Errorf("FoldSeries(%q) = %q, want %q", series, got, want)
		}
	}
}
