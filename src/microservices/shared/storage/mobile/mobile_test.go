package mobile

import (
	"encoding/json"
	"strings"
	"testing"
)

// Ce paquet est la porte entre l'application Android et les règles de la bibliothèque. Ce qu'on vérifie ici est le contrat du
// pont : ce qui entre, ce qui sort, et ce qui se perd en route.

func TestTheSourcesOfTheLibrary(t *testing.T) {
	sources, err := Sources(`[{"name":"appareil","kind":"local","root":"/roms"},{"name":"carte","root":"/carte/roms"}]`)
	if err != nil || len(sources) != 2 || sources[0].Name != "appareil" || sources[1].Root != "/carte/roms" {
		t.Fatalf("sources = %+v (%v)", sources, err)
	}
	if sources, err := Sources("[]"); err != nil || len(sources) != 0 {
		t.Fatalf("aucune source = %+v (%v)", sources, err)
	}
}

// UN PARTAGE N'EST PAS UNE SOURCE DE BIBLIOTHÈQUE (chantier 14), un type inconnu non plus : il se dit, avec le nom de la
// source, la seule façon de corriger une faute de frappe côté application sans lire le Go.
func TestSourcesNameTheKindTheyRefuse(t *testing.T) {
	for _, kind := range []string{"webdav", "kdrive", "smb", "ftp"} {
		_, err := Sources(`[{"name":"salon","kind":"` + kind + `"}]`)
		if err == nil || !strings.Contains(err.Error(), kind) || !strings.Contains(err.Error(), "salon") {
			t.Errorf("%s : %v, attendu une erreur qui nomme la source et son type", kind, err)
		}
	}
}

// Du JSON illisible revient en ERREUR, jamais en bibliothèque vide : une bibliothèque vide sans raison affichée est le pire
// des deux mondes. Un nom vide aussi : c'est le premier segment de tout chemin virtuel, sans lui rien n'est adressable.
func TestSourcesRefuseWhatTheyCannotRead(t *testing.T) {
	for _, input := range []string{"", "{", "pas du json", `{"name":"x"}`, `[{"name":"","kind":"local","root":"/tmp"}]`} {
		if _, err := Sources(input); err == nil {
			t.Errorf("Sources(%q) n'a pas rendu d'erreur", input)
		}
	}
}

// Consoles() sert à grouper la bibliothèque : elle doit rendre un tableau JSON
// non vide, sinon l'application n'a aucun nom de section à afficher.
func TestConsolesRendersTheRegistry(t *testing.T) {
	sortie, err := Consoles()
	if err != nil {
		t.Fatalf("consoles : %v", err)
	}

	var consoles []map[string]any
	if err := json.Unmarshal([]byte(sortie), &consoles); err != nil {
		t.Fatalf("sortie illisible : %v", err)
	}
	if len(consoles) == 0 {
		t.Fatal("le registre des consoles est vide")
	}
}
