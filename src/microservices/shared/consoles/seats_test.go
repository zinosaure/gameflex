package consoles

import "testing"

// LES MANETTES D'UNE PARTIE RÉTRO (`#968`) : le réglage, de 1 aux prises du cœur ; sans réglage ou au-delà, les prises.
func TestRetroSeatsStayWithinTheCorePorts(t *testing.T) {
	cases := []struct {
		console   string
		set, want int
	}{
		{"ps1", 0, 4},  // rien de réglé : le multitap
		{"ps1", 2, 2},  // réglé plus bas
		{"ps1", 4, 4},  // les prises mêmes
		{"ps1", 6, 4},  // au-delà : les prises
		{"nes", 1, 1},  // une seule manette
		{"nes", -1, 2}, // un réglage faux : les prises
		{"psp", 3, 1},  // la PSP n'en a qu'une
	}
	for _, c := range cases {
		if got := RetroSeats(c.console, c.set); got != c.want {
			t.Errorf("RetroSeats(%q, %d) = %d, attendu %d", c.console, c.set, got, c.want)
		}
	}
}
