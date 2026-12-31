package consoles

import (
	"slices"
	"testing"
)

// CHAQUE PORT EST UN CŒUR DE « PC (PORTS) », et d'aucune autre (`#1102`) ; les jeux qu'il accepte sont à une console qui a un dossier, sinon ils
// ne se trouvent nulle part.
func TestEachPortIsACoreOfThePortsConsole(t *testing.T) {
	stored := map[string]bool{}
	for _, console := range Stored() {
		stored[console.ID] = true
	}
	cores := []string{}
	for _, port := range Ports() {
		cores = append(cores, port.Core)
		if len(port.Titles) == 0 {
			t.Errorf("le port %q n'accepte aucun jeu", port.Core)
		}
		for _, title := range port.Titles {
			if !stored[title.From] {
				t.Errorf("le port %q lit un jeu de %q, qui n'a pas de dossier", port.Core, title.From)
			}
		}
	}
	if !slices.Equal(cores, CoresFor(PortsID)) {
		t.Errorf("les cœurs de la console des ports : %v, attendu %v", CoresFor(PortsID), cores)
	}
	for _, console := range All() {
		for _, core := range console.Cores {
			if _, port := PortByCore(core); port != (console.ID == PortsID) {
				t.Errorf("%s propose %q", console.ID, core)
			}
		}
	}
}

// LA MANETTE D'UNE PARTIE : celle de la console du jeu. Un jeu PC ou Steam, qui n'en a pas, celle de la PlayStation 5.
func TestAGamePlaysWithThePadOfItsConsole(t *testing.T) {
	for console, want := range map[string]string{"ps5": "ps5", "switch": "switch", "pc": "ps5", "steam": "ps5"} {
		if got := PadOf(console); got != want {
			t.Errorf("PadOf(%q) = %q, want %q", console, got, want)
		}
	}
}

// « PC (PORTS) » MONTRE LES JEUX D'AUTRES CONSOLES (`#1102`), celles que ses ports lisent : elle n'a pas de dossier, et change quand ceux de l'une
// d'elles changent.
func TestThePortsConsoleShowsTheGamesOfOthers(t *testing.T) {
	sources := byID[PortsID].GamesOf
	if len(sources) == 0 || !slices.Equal(sources, PortSources()) || slices.Contains(sources, PortsID) {
		t.Fatalf("la console des ports montre les jeux de %v", sources)
	}
	if !ShowsOthers(PortsID) || ShowsOthers("ps5") || ShowsOthers("un dossier inconnu") {
		t.Error("elle seule montre des jeux qui ne sont pas à elle")
	}
	for _, console := range Stored() {
		if console.ID == PortsID {
			t.Error("la console des ports a un dossier à elle")
		}
	}
	if got := WithShowing([]string{"nes", sources[0]}); !slices.Equal(got, []string{"nes", sources[0], PortsID}) {
		t.Errorf("ce que change %q : %v", sources[0], got)
	}
	if got := WithShowing([]string{"nes", PortsID}); !slices.Equal(got, []string{"nes", PortsID}) {
		t.Errorf("elle-même ne change rien d'autre : %v", got)
	}
}
