package consoles

import "testing"

// LE DROIT « RETRO » OUVRE TOUT LE RÉTRO, ET RIEN D'AUTRE. Une console de
// bureau ou de Remote Play se donne une par une.
func TestRetroOpensEveryRetroConsoleAndNothingElse(t *testing.T) {
	grants := []string{GrantRetro}
	for _, id := range []string{"nes", "ps1", "psp", "dreamcast"} {
		if !Allows(grants, id) {
			t.Errorf("retro devrait ouvrir %s", id)
		}
	}
	for _, id := range []string{"ps3", "switch", "rp-ps5"} {
		if Allows(grants, id) {
			t.Errorf("retro ne devrait pas ouvrir %s", id)
		}
	}
}

// TOUT, C'EST TOUT — consoles à venir comprises. Rien, c'est rien : le
// compte ne joue nulle part, son jeton n'ouvre que le catalogue.
func TestAllAndNothing(t *testing.T) {
	if !Allows([]string{GrantAll}, "ps5") || !Allows([]string{GrantAll}, "rp-ps4") || !Allows([]string{GrantAll}, "nes") {
		t.Fatal("* devrait tout ouvrir")
	}
	if Allows(nil, "nes") || AllowsAny(nil) || AllowsAny(SplitGrants("")) {
		t.Fatal("aucun droit ne devrait rien ouvrir")
	}
}

// UNE CONSOLE DE BUREAU OU DE REMOTE PLAY SE DONNE SEULE.
func TestAStreamexOrRemotePlayConsoleIsGivenAlone(t *testing.T) {
	grants := SplitGrants("ps3,rp-ps5")
	if !Allows(grants, "ps3") || !Allows(grants, "rp-ps5") {
		t.Fatal("ps3 et rp-ps5 sont accordées")
	}
	if Allows(grants, "switch") || Allows(grants, "rp-ps4") || Allows(grants, "nes") {
		t.Fatal("seules ps3 et rp-ps5 sont accordées")
	}
}

// « PC (PORTS) » EST UNE CONSOLE À PART (`#1102`) : qui a la PS5 n'a pas ses ports, et ils se donnent seuls.
func TestThePortsConsoleIsGivenAlone(t *testing.T) {
	if Allows([]string{"ps5"}, PortsID) || !Allows([]string{PortsID}, PortsID) || Allows([]string{PortsID}, "ps5") {
		t.Error("les ports et la PS5 se donnent chacun")
	}
	if got, err := ParseGrants([]string{PortsID}); err != nil || got != PortsID {
		t.Errorf("les ports donnés seuls : %q / %v", got, err)
	}
}

// LA LISTE RANGÉE EST STABLE ; un droit inconnu, ou une console du rétro donnée
// seule, est refusé ; `*` l'emporte.
func TestParseGrants(t *testing.T) {
	got, err := ParseGrants([]string{"switch", " ps3 ", "retro", "ps3", ""})
	if err != nil || got != "ps3,retro,switch" {
		t.Fatalf("ParseGrants = %q / %v, attendu \"ps3,retro,switch\"", got, err)
	}
	if got, err := ParseGrants([]string{"ps3", GrantAll}); err != nil || got != GrantAll {
		t.Fatalf("avec * : %q / %v", got, err)
	}
	if got, err := ParseGrants(nil); err != nil || got != "" {
		t.Fatalf("rien : %q / %v", got, err)
	}
	// Steam se donne comme une console streamex : ses jeux se jouent depuis un serveur ami (chantier 98).
	if got, err := ParseGrants([]string{"steam"}); err != nil || got != "steam" {
		t.Fatalf("steam : %q / %v", got, err)
	}
	for _, bad := range []string{"ps33", "nes", "banc"} {
		if _, err := ParseGrants([]string{bad}); err == nil {
			t.Errorf("%q devrait être refusé", bad)
		}
	}
}

// UNE BOUTIQUE N'A AUCUN DOSSIER (Console.Store, chantier 98) : Steam installe ses jeux dans installs/steam/,
// jamais dans roms/ ; le téléphone ne doit pas lui créer roms/steam, bios/steam ni cores/steam.
func TestStoredLeavesStoresOut(t *testing.T) {
	if !IsStore("steam") || IsStore("pc") {
		t.Fatalf("IsStore : steam %v, pc %v", IsStore("steam"), IsStore("pc"))
	}
	for _, console := range Stored() {
		if console.Store {
			t.Errorf("%s est une boutique, et Stored lui donne des dossiers", console.ID)
		}
	}
}
