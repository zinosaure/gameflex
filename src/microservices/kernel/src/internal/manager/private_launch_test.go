package manager

import (
	"testing"

	"gameflex/kernel/internal/docker"
)

// `#838` : ce qu'un administrateur ouvre depuis les Réglages pour y travailler est une partie privée — le client d'une
// boutique sans jeu, l'installation d'un jeu PC, sa mise à jour. Un jeu qu'on joue ne l'est pas ; et une partie
// retrouvée après un redémarrage du kernel garde sa marque.
func TestASettingsLaunchIsPrivateAndStaysSoWhenAdopted(t *testing.T) {
	cases := []struct {
		name        string
		storeClient bool
		spec        docker.SpawnSpec
		want        bool
	}{
		{"Steam sans jeu", true, docker.SpawnSpec{Console: "steam"}, true},
		{"un jeu Steam", false, docker.SpawnSpec{Console: "steam", Reference: "620"}, false},
		{"l'installation d'un jeu PC", false, docker.SpawnSpec{Console: "pc", PCInstall: true}, true},
		{"la mise à jour d'un jeu PC", false, docker.SpawnSpec{Console: "pc", PCUpdate: "Hades/updates/patch_1.1.exe"}, true},
		{"un jeu PC qu'on joue", false, docker.SpawnSpec{Console: "pc"}, false},
	}
	for _, c := range cases {
		if got := privateLaunch(c.storeClient, c.spec); got != c.want {
			t.Errorf("%s : privée %v, attendu %v", c.name, got, c.want)
		}
	}

	manager := &Manager{}
	if !manager.sessionFromAdopted(docker.AdoptedSession{SessionID: "s", Console: "pc", Private: true}).Private {
		t.Fatal("une partie privée retrouvée après un redémarrage du kernel devrait le rester")
	}
	if manager.sessionFromAdopted(docker.AdoptedSession{SessionID: "s", Console: "pc"}).Private {
		t.Fatal("une partie publique retrouvée ne devrait pas devenir privée")
	}
}
