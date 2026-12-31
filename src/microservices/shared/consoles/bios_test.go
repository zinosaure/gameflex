package consoles

import (
	"reflect"
	"testing"
)

// La règle de la page (`missingRequiredBios`), pour les deux kernels : un
// requis suffit, sans la casse ; un facultatif n'arrête rien (#393).
func TestMissingRequiredBios(t *testing.T) {
	cases := []struct {
		name    string
		console string
		present []string
		want    []string
	}{
		{"aucun requis présent", "saturn", nil, BiosRequiredFor("saturn")},
		{"un seul des requis suffit", "saturn", []string{"MPR-17933.BIN"}, nil},
		{"un facultatif n'est pas un requis", "saturn", []string{"autre.bin"}, BiosRequiredFor("saturn")},
		{"des facultatifs seulement : rien n'arrête", "ps1", nil, nil},
		{"une console sans BIOS", "nes", nil, nil},
		{"une console inconnue", "pas-une-console", nil, nil},
		{"les clés de la Switch", "switch", []string{"title.keys"}, []string{"prod.keys"}},
	}
	for _, c := range cases {
		if got := MissingRequiredBios(c.console, c.present); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s : MissingRequiredBios(%q, %v) = %v, attendu %v", c.name, c.console, c.present, got, c.want)
		}
	}
}

// UN BIOS SOUS N'IMPORTE QUEL NOM (`#1062`) : la PS2 en exige un, et n'importe lequel convient. Son dossier vide, elle le dit avant de
// lancer ; un fichier dedans, elle part. Il reste hors de la liste des noms attendus, que l'écran montre un par un.
func TestThePS2WantsAnyBios(t *testing.T) {
	if missing := MissingRequiredBios("ps2", nil); len(missing) != 1 {
		t.Errorf("sans BIOS : %v", missing)
	}
	if missing := MissingRequiredBios("ps2", []string{"SCPH-70004_BIOS_V12_EUR_200.BIN"}); len(missing) != 0 {
		t.Errorf("avec un BIOS : %v", missing)
	}
	if named := BiosFor("ps2"); len(named) != 0 {
		t.Errorf("des noms attendus : %v", named)
	}
	for _, id := range []string{"snes", "psp", "ps1"} {
		if missing := MissingRequiredBios(id, nil); len(missing) != 0 {
			t.Errorf("%s se passe de BIOS : %v", id, missing)
		}
	}
}
