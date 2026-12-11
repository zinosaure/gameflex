package engine

import "testing"

// Les deux moteurs de vibration arrivent séparément ; le second appel rend les
// deux ensemble, pas seulement celui qui vient de changer (repris du serveur).
func TestRumbleCombinesBothMotors(t *testing.T) {
	var gotPort int
	var gotWeak, gotStrong uint16
	e := &Engine{config: Config{OnRumble: func(port int, weak, strong uint16) {
		gotPort, gotWeak, gotStrong = port, weak, strong
	}}}

	// RETRO_RUMBLE_STRONG = 0, RETRO_RUMBLE_WEAK = 1.
	if !e.rumbleState(1, 0, 5000) {
		t.Fatal("STRONG refusé")
	}
	if gotPort != 1 || gotStrong != 5000 || gotWeak != 0 {
		t.Fatalf("après STRONG : port %d faible %d fort %d", gotPort, gotWeak, gotStrong)
	}
	if !e.rumbleState(1, 1, 3000) {
		t.Fatal("WEAK refusé")
	}
	if gotStrong != 5000 || gotWeak != 3000 {
		t.Fatalf("après WEAK : faible %d fort %d, attendu 3000 et 5000", gotWeak, gotStrong)
	}
}

func TestRumbleRejects(t *testing.T) {
	e := &Engine{}
	if e.rumbleState(MaxPorts, 0, 1000) {
		t.Error("un port hors limites est accepté")
	}
	if e.rumbleState(0, 99, 1000) {
		t.Error("un effet inconnu est accepté")
	}
}

// LA CADENCE DU FLUX : une image sur un pas ENTIER, la première tout de suite
// (2026-10-11, pas entier depuis le 2026-12-07). Une part (30 sur 50) montrait
// des pas inégaux du jeu — deux, deux, une image — à intervalle égal : les
// sauts d'images du porteur.
func TestTheStreamKeepsOneFrameInAWholeStride(t *testing.T) {
	for _, cas := range []struct {
		name      string
		fps, want float64
		stride    int
	}{
		{"aucune cadence choisie", 59.94, 0, 1},
		{"60 sur 59,94", 59.94, 60, 1},
		{"120 sur 59,94", 59.94, 120, 1},
		{"60 sur une PAL à 50", 50, 60, 1},
		{"30 sur 59,94", 59.94, 30, 2},
		{"30 sur une NES à 60,1", 60.0988, 30, 2},
		{"30 sur une PAL à 50 : 25, pas 30 inégales", 50, 30, 2},
		{"15 sur 59,94", 59.94, 15, 4},
	} {
		if got := outputStride(cas.fps, cas.want); got != cas.stride {
			t.Errorf("%s : une image sur %d, attendu %d", cas.name, got, cas.stride)
		}
	}

	for _, stride := range []int{1, 2, 4} {
		count, last := 0, -1
		for i := 0; i < 600; i++ {
			if !paceFrame(&count, stride) {
				continue
			}
			if last < 0 && i != 0 {
				t.Fatalf("pas de %d : la première image ne part pas", stride)
			}
			if last >= 0 && i-last != stride {
				t.Fatalf("pas de %d : un écart de %d images à l'image %d", stride, i-last, i)
			}
			last = i
		}
	}
}
