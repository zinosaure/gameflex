package consoles

import "testing"

// CHAQUE PORT EST UN CŒUR DE LA CONSOLE DONT IL LIT LES JEUX (chantier 91), qui a un dossier : sinon le préréglage ne
// le propose pas, ou ses jeux ne se trouvent nulle part. Il n'y a plus de console `ports`.
func TestEachPortIsACoreOfItsConsole(t *testing.T) {
	if Exists("ports") {
		t.Fatal("la console « ports » est revenue au registre : un port est un cœur de la console du jeu")
	}
	stored := map[string]bool{}
	for _, console := range Stored() {
		stored[console.ID] = true
	}
	for _, port := range Ports() {
		cores := map[string]bool{}
		for _, core := range CoresFor(port.From) {
			cores[core] = true
		}
		if !cores[port.Core] {
			t.Errorf("le port %q n'est pas un cœur de %q (%v)", port.Core, port.From, CoresFor(port.From))
		}
		if !stored[port.From] {
			t.Errorf("le port %q lit %q, qui n'a pas de dossier", port.Core, port.From)
		}
		if len(port.Titles) == 0 {
			t.Errorf("le port %q n'accepte aucun jeu", port.Core)
		}
	}
}

// LA MANETTE D'UN PORT (chantier 72) : celle qu'il déclare — Astro Bot se joue à la DualSense —, sinon celle de la
// console ; une autre console garde la sienne.
func TestAPortPlaysWithThePadItDeclares(t *testing.T) {
	cases := []struct{ console, core, want string }{
		{"ps5", "AstroHybrid (streamex)", "ps5"},
		{"ps5", "KytyPS5 (streamex)", "ps5"},
		{"switch", "Eden (streamex)", "switch"},
	}
	for _, c := range cases {
		if got := PadOf(c.console, c.core); got != c.want {
			t.Errorf("PadOf(%q, %q) = %q, want %q", c.console, c.core, got, c.want)
		}
	}
}

// LE REGISTRE DIT LES PORTS D'UNE CONSOLE (chantier 91) : le préréglage les sépare de ses émulateurs.
func TestTheRegistryListsThePortsOfAConsole(t *testing.T) {
	for _, console := range List() {
		if console.ID != "ps5" {
			if len(console.Ports) != 0 {
				t.Errorf("%s : des ports %v", console.ID, console.Ports)
			}
			continue
		}
		if len(console.Ports) != 1 || console.Ports[0].Core != "AstroHybrid (streamex)" || console.Ports[0].Mobile {
			t.Fatalf("les ports de la PS5 : %+v", console.Ports)
		}
	}
}
