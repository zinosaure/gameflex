package listing

import (
	"reflect"
	"testing"
	"time"
)

func TestUpdateWritesOnlyWhatChanged(t *testing.T) {
	dir := t.TempDir()
	first := New(SelfSource, "ici")
	first.SetSection(Roms, map[string][]Item{
		"nes":  {{ID: "2", Name: "Zelda", Files: []string{"Zelda.nes"}, Size: 2}, {ID: "1", Name: "metroid", Files: []string{"metroid.nes"}, Size: 1}},
		"snes": {{ID: "3", Name: "Mario", Files: []string{"Mario.sfc"}, Size: 3}},
	}, t0)
	if err := Save(dir, SelfKey, first); err != nil {
		t.Fatal(err)
	}

	// Les mêmes jeux, dans l'ordre du disque et avec une console vide : rien ne s'écrit, la date ne bouge pas.
	same := map[string][]Item{
		"nes":  {{ID: "2", Name: "Zelda", Files: []string{"Zelda.nes"}, Size: 2}, {ID: "1", Name: "metroid", Files: []string{"metroid.nes"}, Size: 1}},
		"snes": {{ID: "3", Name: "Mario", Files: []string{"Mario.sfc"}, Size: 3}},
		"gba":  {},
	}
	if changed, err := Update(dir, SelfKey, Roms, same, t0.Add(time.Hour)); err != nil || len(changed) != 0 {
		t.Fatalf("rien n'a changé : %v, %v", changed, err)
	}
	if header, _ := LoadHeader(dir, SelfKey); !header.UpdatedAt.Equal(t0) {
		t.Fatalf("la date a avancé : %v", header.UpdatedAt)
	}

	// Un jeu grossit, une console part, une autre arrive.
	next := map[string][]Item{
		"nes": {{ID: "1", Name: "metroid", Files: []string{"metroid.nes"}, Size: 1}, {ID: "2", Name: "Zelda", Files: []string{"Zelda.nes"}, Size: 20}},
		"gba": {{ID: "4", Name: "Advance", Files: []string{"Advance.gba"}, Size: 4}},
	}
	changed, err := Update(dir, SelfKey, Roms, next, t0.Add(time.Hour))
	if err != nil || !reflect.DeepEqual(changed, []string{"gba", "nes", "snes"}) {
		t.Fatalf("changé : %v, %v", changed, err)
	}
	header, _ := LoadHeader(dir, SelfKey)
	if !header.UpdatedAt.Equal(t0.Add(time.Hour)) || !reflect.DeepEqual(header.Sections[Roms].Consoles, map[string]int{"nes": 2, "gba": 1}) {
		t.Fatalf("l'en-tête : %+v", header)
	}

	// Une seule console.
	if moved, err := UpdateConsole(dir, SelfKey, Roms, "gba", next["gba"], t0.Add(2*time.Hour)); err != nil || moved {
		t.Fatalf("gba n'a pas changé : %v, %v", moved, err)
	}
	if moved, err := UpdateConsole(dir, SelfKey, Roms, "gba", nil, t0.Add(2*time.Hour)); err != nil || !moved {
		t.Fatalf("gba s'est vidée : %v, %v", moved, err)
	}
	if items, _ := LoadSection(dir, SelfKey, "gba", Roms); len(items) != 0 {
		t.Fatalf("gba : %v", items)
	}
	if _, err := Update(t.TempDir(), SelfKey, Roms, next, t0); err == nil {
		t.Fatal("sans listing, il n'y a rien à mettre à jour")
	}
}

func TestChangesWakeWhoeverWaits(t *testing.T) {
	var changes Changes
	wake, stop := changes.Watch()
	changes.Mark()
	if len(changes.Read()) != 0 || len(wake) != 0 {
		t.Fatal("rien n'a changé")
	}
	changes.Mark("nes", "gba")
	changes.Mark("nes")
	select {
	case <-wake:
	default:
		t.Fatal("personne n'a été prévenu")
	}
	first := changes.Read()
	if first["nes"] == 0 || first["gba"] == 0 || first["nes"] < first["gba"] {
		t.Fatalf("les instants : %v", first)
	}
	// Deux changements de la même console se distinguent, si proches soient-ils.
	time.Sleep(time.Millisecond)
	changes.Mark("nes")
	if changes.Read()["nes"] == first["nes"] {
		t.Fatal("un changement de plus doit se voir")
	}
	<-wake
	stop()
	changes.Mark("nes")
	if len(wake) != 0 {
		t.Fatal("plus personne n'attend")
	}
}
