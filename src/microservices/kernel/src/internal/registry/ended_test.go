package registry

import "testing"

// LA FIN D'UNE PARTIE SE DIT (chantier 109) : une partie retirée de la liste appelle OnEnded, une seule fois ; une
// partie inconnue, retirée deux fois, ne l'appelle pas.
func TestTheEndOfASessionIsTold(t *testing.T) {
	pool := NewPool()
	ended := []string{}
	pool.OnEnded(func(id string) { ended = append(ended, id) })
	pool.Register(Session{ID: "retro-nes-001", Platform: "retrogaming", Initiator: "marc"})

	pool.Unregister("retro-nes-001")
	pool.Unregister("retro-nes-001")
	pool.Unregister("inconnue")

	if len(ended) != 1 || ended[0] != "retro-nes-001" {
		t.Fatalf("les fins dites = %v, attendu la seule partie retirée", ended)
	}
}
