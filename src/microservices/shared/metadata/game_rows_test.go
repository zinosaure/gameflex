package metadata

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
)

// LES JEUX MIS EN FORME PAR LE SERVEUR QUI LES A (chantier 100, S3) : le statut d'un jeu signalé passe devant celui
// de sa console, les deux disques d'un jeu forment un groupe, un jeu sans fichiers rend une liste vide (jamais nulle),
// et la recherche filtre par titre. Les noms des champs sont ceux de la liste d'edge.
func TestGameRowsAreShapedLikeTheList(t *testing.T) {
	items := []listing.Item{
		{ID: "a", Name: "Parasite Eve II [F] [Disc1of2][SLES-02559]", Files: []string{"pe2-1.chd"}, Size: 700},
		{ID: "b", Name: "Parasite Eve II [F] [Disc2of2][SLES-12559]", Files: []string{"pe2-2.chd"}, Size: 710},
		{ID: "c", Name: "Crash Team Racing [E] [SCES-02105]", Size: 500, Engine: "unreal",
			Reports: []gamestatus.Report{{Status: gamestatus.Unplayable, Note: "écran noir", By: "marc", At: time.Now()}}},
	}

	rows := GameRows("rows-test", gamestatus.Playable, items, "")
	if len(rows) != 3 {
		t.Fatalf("%d lignes, attendu 3", len(rows))
	}
	if rows[0].DiscGroup == "" || rows[0].DiscGroup != rows[1].DiscGroup || rows[0].Disc != 1 || rows[1].DiscCount != 2 {
		t.Fatalf("les disques : %+v %+v", rows[0].RomGroups, rows[1].RomGroups)
	}
	if rows[0].Status == nil || rows[0].Status.Status != gamestatus.Playable {
		t.Fatalf("le statut de la console : %+v", rows[0].Status)
	}
	if rows[2].Status.Status != gamestatus.Unplayable || rows[2].Files == nil || rows[2].Engine != "unreal" {
		t.Fatalf("le jeu signalé : %+v", rows[2])
	}

	encoded, _ := json.Marshal(rows[0])
	for _, field := range []string{`"reference":"a"`, `"title":`, `"files":["pe2-1.chd"]`, `"sizeBytes":700`, `"status":{`, `"discGroup":`} {
		if !strings.Contains(string(encoded), field) {
			t.Fatalf("champ %s absent : %s", field, encoded)
		}
	}

	if found := GameRows("rows-test", "", items, "crash"); len(found) != 1 || found[0].Reference != "c" {
		t.Fatalf("la recherche : %+v", found)
	}
	if none := GameRows("rows-test", "", nil, ""); none == nil || len(none) != 0 {
		t.Fatalf("sans jeux : %#v", none)
	}
}
