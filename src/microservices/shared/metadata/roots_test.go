package metadata

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

// UN DISQUE MONTÉ EN LECTURE SEULE (un dossier monté ainsi dans un conteneur d'essai, jamais un vrai disque :
// GAMEFLEX_READONLY_DISK le désigne) : l'interrupteur allumé, l'écriture y échoue sur EROFS, que le kernel dit tel
// quel (disk_read_only, api/game_metadata.go) ; coupé, la racine est le dossier du serveur, et la même correction
// s'écrit et se lit.
func TestAReadOnlyDiskMount(t *testing.T) {
	disk := os.Getenv("GAMEFLEX_READONLY_DISK")
	if disk == "" {
		t.Skip("GAMEFLEX_READONLY_DISK : un dossier monté en lecture seule")
	}
	game := ps5Game(t, "Final Fantasy VII Rebirth")
	if err := SetManualText(disk, "ps5", game, "ref", rawChanges(t, `{"title":"Essai"}`)); !errors.Is(err, syscall.EROFS) {
		t.Fatalf("allumé, sur le disque en lecture seule : %v (attendu EROFS)", err)
	}
	server := t.TempDir()
	// Le jeu que ce disque ne connaît pas encore va de lui-même au dossier du serveur (`#1042`).
	if root := (Roots{Server: server, Game: disk}).Of("ps5", game, "ref"); root != server {
		t.Fatalf("allumé, un disque en lecture seule : %q, attendu le dossier du serveur", root)
	}
	if err := SetManualText(server, "ps5", game, "ref", rawChanges(t, `{"title":"Essai"}`)); err != nil {
		t.Fatalf("coupé : %v", err)
	}
	if info := Info(context.Background(), Roots{Server: server, Game: server}, nil, "ps5", game, "ref"); info.Title != "Essai" {
		t.Fatalf("coupé, la fiche : %+v", info)
	}
	t.Cleanup(func() { forgetSeries("ps5", "ref") })
}

// UN DISQUE OÙ RIEN NE S'ÉCRIT (`#1042`) : la fiche d'un jeu va au dossier du serveur, sauf quand le disque porte déjà la sienne.
func TestAReadOnlyDiskKeepsItsSheetsAndSendsTheOthersToTheServer(t *testing.T) {
	server, disk := t.TempDir(), t.TempDir()
	known := filepath.Join(disk, "roms", "snes", "connu.sfc")
	unknown := filepath.Join(disk, "roms", "snes", "neuf.sfc")
	for _, game := range []string{known, unknown} {
		if err := os.MkdirAll(filepath.Dir(game), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(game, []byte(game), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(gameDirectory(disk, "snes", known, "ref-1"), 0o755); err != nil {
		t.Fatal(err)
	}
	previous := canWrite
	t.Cleanup(func() { canWrite = previous })
	roots := Roots{Server: server, Game: disk}

	canWrite = func(string) bool { return true }
	if got := roots.Of("snes", unknown, "ref-2"); got != disk {
		t.Errorf("un disque où l'on écrit : %q", got)
	}
	canWrite = func(string) bool { return false }
	if got := roots.Of("snes", unknown, "ref-2"); got != server {
		t.Errorf("un jeu neuf d'un disque en lecture seule : %q, attendu le dossier du serveur", got)
	}
	if got := roots.Of("snes", known, "ref-1"); got != disk {
		t.Errorf("un jeu que le disque connaît déjà : %q, attendu le disque", got)
	}
	if got := (Roots{Server: server, Game: server}).Of("snes", unknown, "ref-2"); got != server {
		t.Errorf("un jeu de la bibliothèque : %q", got)
	}
}
