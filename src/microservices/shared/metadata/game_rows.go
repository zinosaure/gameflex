package metadata

// LES JEUX D'UNE CONSOLE, MIS EN FORME PAR LE SERVEUR QUI LES A (chantier 100, S3).
//
// Le client de la fédération (GameFlex FE) n'a pas de kernel : il ne peut pas faire ce qu'un kernel fait du listing
// d'un pair — le statut de chaque jeu (gamestatus.Resolve), ses disques et sa série (GroupRoms). Le serveur le fait
// donc pour lui, sur sa surface fédérée, avec les mêmes règles et sous les mêmes noms de champs que la liste des jeux
// d'edge (`RomEntry` du kernel, `libraryRows` du téléphone). Réécrire ces règles en JavaScript les aurait fait
// diverger ; et « le launcher ne lit RIEN dans les noms de fichiers » (edge, `libs/games.js`).
//
// Ce que la ligne ne dit pas, c'est d'où elle vient : le client sait chez quel serveur il l'a lue, et préfixe la
// référence comme il veut.

import (
	"strings"

	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
)

// GameRow — un jeu de la liste, tel qu'edge le lit.
type GameRow struct {
	Reference string   `json:"reference"`
	Title     string   `json:"title"`
	Files     []string `json:"files"`
	SizeBytes int64    `json:"sizeBytes"`
	// Folder — un jeu rangé en dossier (une installation, un jeu en plusieurs fichiers).
	Folder  bool             `json:"folder,omitempty"`
	Sources []listing.Source `json:"sources,omitempty"`
	// Status — le statut que ce serveur établit chez lui (chantier 30) : le statut de sa console et ses signalements.
	Status *gamestatus.View `json:"status"`
	Engine string           `json:"engine,omitempty"`
	// InstalledOnly — un jeu PC qui ne reste que par son installation : il se joue, il ne se télécharge pas (chantier 99).
	InstalledOnly bool `json:"installedOnly,omitempty"`
	RomGroups
}

// GameRows — les jeux d'une console d'un listing, mis en forme : `consoleStatus` est le statut de la console
// (`Header.Statuses`), `query` filtre par titre (vide : tous). Jamais nil.
func GameRows(consoleID, consoleStatus string, items []listing.Item, query string) []GameRow {
	needle := strings.ToLower(strings.TrimSpace(query))
	rows := make([]GameRow, 0, len(items))
	for _, item := range items {
		if needle != "" && !strings.Contains(strings.ToLower(item.Name), needle) {
			continue
		}
		// Jamais nil : une liste nulle fait tomber la liste des jeux (le piège « System Volume Information »).
		files := item.Files
		if files == nil {
			files = []string{}
		}
		view := gamestatus.Resolve(consoleID, consoleStatus, item.Reports)
		rows = append(rows, GameRow{
			Reference: item.ID, Title: item.Name, Files: files, SizeBytes: item.Size, Folder: item.Dir,
			Sources: item.Sources, Status: &view, Engine: item.Engine, InstalledOnly: item.InstalledOnly,
		})
	}
	groups := GroupRoms(consoleID, len(rows), func(index int) (string, string) {
		return rows[index].Reference, rows[index].Title
	})
	for index := range rows {
		rows[index].RomGroups = groups[index]
	}

	return rows
}
