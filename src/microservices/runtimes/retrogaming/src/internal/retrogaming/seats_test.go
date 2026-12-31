package retrogaming

import (
	"testing"
	"time"

	"gameflex/session"
)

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

// UNE PERSONNE À DEUX MANETTES N'EST PAS DEUX JOUEURS (`#1028`) : elle sauve ses états et touche à ses codes ; un ami qui tient
// une place, non.
func TestTwoPadsOfOnePersonAreOnePlayer(t *testing.T) {
	previous := v4
	t.Cleanup(func() { v4 = previous })
	game := session.New("partie", "retrogaming", "alex", 4, time.Now())
	v4 = &session.HTTPHost{Host: session.NewHost(game, nil)}

	game.Players = []session.Player{{SlotID: 1, Username: "alex", Pad: 1}, {SlotID: 2, Username: "alex", Pad: 2}}
	if got := newTestSession().playersInGame(); got != 1 {
		t.Errorf("deux manettes d'Alex : %d joueur(s)", got)
	}
	game.Players = append(game.Players, session.Player{SlotID: 3, Username: "sam", Pad: 1})
	if got := newTestSession().playersInGame(); got != 2 {
		t.Errorf("avec Sam : %d joueur(s)", got)
	}
}
