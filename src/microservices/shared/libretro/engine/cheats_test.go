package engine

import (
	"strings"
	"testing"
)

// Le cœur ne reçoit que les codes allumés, numérotés à la suite : fceumm allume
// tout code reçu, quel que soit l'état passé (Super Mario Bros. et ses 709 codes
// de libretro-database, tous éteints, restait sur un écran gris).
func TestEnabledCodesKeepsOnlyTheLitOnes(t *testing.T) {
	codes, err := enabledCodes([]Cheat{
		{Code: "000756FF"},
		{Code: "00075A02", Enabled: true},
		{Code: "0007FA04"},
		{Code: "SXIOPO", Enabled: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(codes, ",") != "00075A02,SXIOPO" {
		t.Fatalf("codes envoyés : %q", codes)
	}

	none, err := enabledCodes([]Cheat{{Code: "000756FF"}, {Code: "00075A02"}})
	if err != nil || len(none) != 0 {
		t.Fatalf("une liste éteinte envoie %q (%v)", none, err)
	}
}

// Un code invalide refuse toute la liste, même éteint, numéroté à sa place.
func TestEnabledCodesRefusesAnInvalidCode(t *testing.T) {
	_, err := enabledCodes([]Cheat{{Code: "00075A02", Enabled: true}, {Code: ""}})
	if err == nil || !strings.HasPrefix(err.Error(), "code 2:") {
		t.Fatalf("erreur : %v", err)
	}
}

// PPSSPP n'applique les codes reçus que si « Internal Cheats Support » est allumée, éteinte par défaut : la PSP la
// reçoit allumée, sans quoi aucun code ne prend (chantier 102, lot 5).
func TestThePSPTurnsItsCheatsOn(t *testing.T) {
	if got := forcedVariables["psp"]["ppsspp_cheats"]; got != "enabled" {
		t.Fatalf("ppsspp_cheats pour la PSP : %q, attendu « enabled »", got)
	}
}
