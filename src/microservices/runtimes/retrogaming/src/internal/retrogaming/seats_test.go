package retrogaming

import "testing"

// LES PLACES D'UNE PARTIE RÉTRO DU SERVEUR (`#968`) : celles que le kernel pose (GAMEFLEX_MAX_PLAYERS, « Manettes par
// partie »), jamais plus que les prises du cœur ; sans elles, les prises du cœur.
func TestASessionTakesTheSeatsTheKernelSets(t *testing.T) {
	cases := []struct {
		env  string
		want int
	}{
		{"", 4},    // rien de posé : le multitap de la PS1
		{"2", 2},   // réglé plus bas
		{"9", 4},   // au-delà : les prises
		{"abc", 4}, // illisible : les prises
	}
	for _, c := range cases {
		t.Setenv("GAMEFLEX_MAX_PLAYERS", c.env)
		if got := sessionSeats("ps1"); got != c.want {
			t.Errorf("GAMEFLEX_MAX_PLAYERS=%q : %d places, attendu %d", c.env, got, c.want)
		}
	}
}
