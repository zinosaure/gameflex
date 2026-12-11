package manager

import (
	"testing"

	"gameflex/kernel/internal/catalog"
)

// UNE PARTIE PC S'APPELLE COMME LE DOSSIER DE SON JEU (`#928`) : sa vraie partie de Final Fantasy VII Remake s'appelait
// « SETUP », le nom de son installateur, dans le menu de la partie comme dans le journal du kernel. Les autres consoles
// gardent le nom que leur catalogue donne.
func TestAPCSessionIsNamedAfterItsGameFolder(t *testing.T) {
	for _, tc := range []struct {
		console string
		game    catalog.Game
		want    string
	}{
		{"pc", catalog.Game{Title: "SETUP", Folder: "Final Fantasy VII Remake", RelPath: "Final Fantasy VII Remake/SETUP.exe"}, "Final Fantasy VII Remake"},
		{"pc", catalog.Game{Title: "Game", Folder: "Bin", RelPath: "Un jeu/Bin/Game.exe"}, "Un jeu"},
		{"pc", catalog.Game{Title: "Godot TPS Demo (ISO)", RelPath: "Godot TPS Demo (ISO).iso"}, "Godot TPS Demo (ISO)"},
		{"pc", catalog.Game{Title: "PC (Windows)"}, "PC (Windows)"},
		{"switch", catalog.Game{Title: "Crash Bandicoot", Folder: "Crash Bandicoot", RelPath: "Crash Bandicoot/Crash Bandicoot.xci"}, "Crash Bandicoot"},
		{"steam", catalog.Game{Title: "Portal 2", RelPath: "appmanifest_620.acf"}, "Portal 2"},
	} {
		if got := sessionTitle(tc.console, tc.game); got != tc.want {
			t.Errorf("sessionTitle(%s, %q) = %q, attendu %q", tc.console, tc.game.RelPath, got, tc.want)
		}
	}
}
