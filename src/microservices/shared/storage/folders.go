package storage

import (
	"path/filepath"

	"gameflex/consoles"
)

// ConsoleFolders — les dossiers où l'on pose les fichiers de chaque console fournie (consoles.Stored) : ses jeux, ses BIOS,
// ses émulateurs. Le téléphone et le PC les créaient ; le serveur aussi depuis le chantier 111 (`#1038`) : un dossier vide à
// son nom dit où va un jeu.
func ConsoleFolders() []string {
	folders := []string{}
	for _, console := range consoles.Stored() {
		folders = append(folders, filepath.Join("roms", console.ID), filepath.Join("bios", consoles.BiosDir(console.ID)), filepath.Join("cores", console.ID))
	}

	return folders
}
