// Package retrogaming scans a ROMs folder tree and exposes it as metadata —
// no server-side emulation. The frontend decides how to play a game (WASM
// core via EmulatorJS for retro systems, native streaming for "nextgen"
// systems) once it has the file(s) served by this package.
package retro_files

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"gameflex/consoles"
	"gameflex/metadata"
	"gameflex/storage"
	"gameflex/storage/gamecopy"
	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
)

// ConsoleSummary is one top-level folder under the ROMs root (its name is
// the console id, matching gameflex-consoles' registry).
//
// Le compte ne fait plus le menu, qui liste toutes les consoles actives
// (2026-10-11) : il dit aux écrans de stockage quelles consoles ont des jeux
// (`activeConsoleIds`). `FederatedCount`, qui ne servait qu'au menu, est
// parti avec lui.
type ConsoleSummary struct {
	ID    string `json:"id"`
	Count int    `json:"count"`
}

// RomEntry is one playable game under a console folder. A game that ships as
// multiple files (e.g. a .cue + several .bin tracks) is stored as its own
// subfolder — in that case Title is the FOLDER name, not any file inside
// it, per the convention this package was built around.
//
// Reference is the catalog's stable UUID (see catalog.go's deriveRomID) —
// what gets passed back to ServeRom/handleStart/history as the
// identifier. Title is the human-readable display name (what Reference
// itself used to BE, before the UUID switch) — added so the frontend still
// has something to show a user besides a raw UUID.
type RomEntry struct {
	Reference string   `json:"reference"`
	Title     string   `json:"title"`
	Files     []string `json:"files"`
	SizeBytes int64    `json:"sizeBytes"`
	// Folder dit que ce jeu est un DOSSIER, pas un fichier.
	//
	// `Files` ne le dit pas : il ne liste que la racine, et un jeu PSP ou PS2
	// rangé dans son dossier n'y a qu'un `.iso` — ce que donne aussi un
	// fichier libre. Un navigateur télécharge pourtant le premier ZIPPÉ à la
	// volée (`gamecopy.Download`), et la page le sait par ce champ
	// (2026-10-10).
	Folder bool `json:"folder,omitempty"`

	// ── Origine (chantier 6) ────────────────────────────────────────
	// Vides pour un jeu d'ici, et c'est le cas par défaut : un jeu sans
	// mention est un jeu local. Remplis pour un jeu qui vient d'un autre
	// serveur, afin que la liste puisse le dire — et surtout pour que
	// personne n'essaie de le lancer comme s'il était là.

	// Source est le nom à afficher : le hostname du serveur distant.
	Source string `json:"source,omitempty"`
	// Kind est la nature de cette origine (voir storage.Kind*).
	Kind string `json:"kind,omitempty"`
	// Identity est le nom du jeton, donc sous quel nom CE serveur nous
	// connaît. Sert à reconnaître quel accès fait apparaître ce jeu.
	Identity string `json:"identity,omitempty"`
	// ServerID désigne l'entrée du registre d'où il vient.
	ServerID int64 `json:"serverId,omitempty"`
	// Sources — pour un jeu qu'un serveur fédéré tient de ses ressources externes (`#808`) :
	// ses sources, de la meilleure à la moins bonne ; la page en choisit une (`source`).
	Sources []listing.Source `json:"sources,omitempty"`
	// Here — un jeu d'un serveur fédéré qui est DÉJÀ ICI, par son identifiant
	// (la bibliothèque ou un disque interne ; chantier 53, #674).
	Here bool `json:"here,omitempty"`
	// Paused — sa copie dans la bibliothèque, arrêtée en route (issue #185) :
	// ce qui en est déjà descendu.
	Paused *gamecopy.Paused `json:"paused,omitempty"`
	// MountID désigne le PARTAGE MONTÉ d'où il vient — le pendant de
	// ServerID pour une ressource distante (SMB, WebDAV, kDrive).
	//
	// Il existe parce que `Kind` seul ne suffit pas : il sait dire « ça vient
	// d'un kDrive » sans jamais dire DUQUEL, et deux kDrive enregistrés
	// étaient donc indistinguables côté page (#163). L'identifiant était bien
	// là, mais seulement enfoui dans la référence (`mnt<id>:<chemin>`), que la
	// page ne décode jamais — mesuré le 2026-09-17 : `grep mnt` sur toute la
	// webapp ne rendait rien.
	//
	// Un champ plutôt qu'une chaîne à découper, pour suivre ce que ServerID
	// fait déjà juste au-dessus : la référence reste un LOCALISATEUR opaque
	// (elle sert à aller lire le fichier), l'origine se déclare.
	MountID int64 `json:"mountId,omitempty"`
	// Disk — le disque interne où est ce jeu (chantier 23), vide pour la
	// bibliothèque principale. Un jeu de disque interne est un jeu D'ICI : il
	// n'a ni Kind ni Source, il se joue ici comme les autres ; ce champ ne
	// sert qu'à dire où il est.
	Disk string `json:"disk,omitempty"`

	// Status — le statut du jeu (chantier 30) : le badge de la liste et le
	// détail de la fiche, calculé par gamestatus.Resolve. Absent pour un jeu
	// d'une ressource distante, que personne ne signale.
	Status *gamestatus.View `json:"status,omitempty"`
	// Engine — le moteur du jeu (storage.GameEngine, chantier 36), absent
	// s'il n'est pas reconnu.
	Engine string `json:"engine,omitempty"`
	// InstalledOnly — un jeu PC dont il ne reste que l'installation (listing.Item.InstalledOnly, chantier 99) : il se
	// joue, ne se télécharge pas, et ne se supprime pas d'ici (il se désinstalle depuis Réglages › PC).
	InstalledOnly bool `json:"installedOnly,omitempty"`
	// InstalledWith — le cœur de l'installation d'un jeu PC, que son correctif désigne (docker.PCInstalledCores) : tout
	// lancement le prend, et la fiche le montre verrouillé. Absent : pas de correctif.
	InstalledWith string `json:"installedWith,omitempty"`
	// Console, Ports — pour un jeu de « PC (Ports) » (`#1102`) : la console à qui il est, où sont ses sauvegardes et sa page des
	// réglages, et les ports qui l'acceptent. Absents ailleurs.
	Console string   `json:"console,omitempty"`
	Ports   []string `json:"ports,omitempty"`

	// Les disques et la série (chantier 49, pour le launcher), posés par la
	// liste d'après les noms seulement (api/rom_groups.go). La règle et ses
	// champs sont partagés avec le téléphone : gameflex/metadata (chantier 57).
	metadata.RomGroups
}

func IsHidden(name string) bool {
	return strings.HasPrefix(name, ".")
}

// safeJoin joins root with the given untrusted path segments and rejects
// anything that would escape root (path traversal via ".." or an absolute
// segment) — segments come straight from URL parameters.
func safeJoin(root string, segments ...string) (string, error) {
	joined := filepath.Join(append([]string{root}, segments...)...)
	cleanRoot := filepath.Clean(root)
	if joined != cleanRoot && !strings.HasPrefix(joined, cleanRoot+string(filepath.Separator)) {
		return "", fmt.Errorf("invalid path")
	}
	return joined, nil
}

// readGameFolder reads one multi-file game's folder (e.g. a .cue + several
// .bin tracks). Its size comes apart (Sizes, catalog.go).
func readGameFolder(consoleID, folderPath string) (catalogEntry, error) {
	files, err := os.ReadDir(folderPath)
	if err != nil {
		return catalogEntry{}, err
	}

	// Files starts empty, not nil: an EMPTY folder still serializes as
	// "files": [] — a null list crashes the game list (the bench's
	// "System Volume Information" trap, 2026-09-03).
	game := catalogEntry{Title: filepath.Base(folderPath), Path: filepath.Base(folderPath), Files: []string{}, IsDir: true}
	for _, f := range files {
		// UN JEU PEUT ÊTRE ARBORESCENT : le premier cas réel est un jeu PS5 (2026-09-10), dont `Media/`, `sce_sys/` et
		// `sce_module/` portent l'essentiel. `Files` ne liste que la racine : c'est ce qu'on voit en ouvrant le dossier, ce
		// qui nomme le téléchargement, et ce qui décide de l'icône « un fichier / une collection ».
		if !IsHidden(f.Name()) && !f.IsDir() {
			game.Files = append(game.Files, f.Name())
		}
	}
	sort.Strings(game.Files)
	game.Engine = storage.GameEngine(consoleID, storageEntries(files), func(sub string) ([]storage.Entry, error) {
		entries, err := os.ReadDir(filepath.Join(folderPath, sub))

		return storageEntries(entries), err
	})
	// LES PORTS QUI ACCEPTENT CE JEU (chantiers 40, 72, 91) : un port le reconnaît à son identifiant et à sa version, et « PC (Ports) »
	// le montre alors aussi.
	if slices.Contains(consoles.PortSources(), consoleID) {
		if port, ok := storage.PortOf(consoleID, folderPath); ok {
			game.Ports = []string{port.Core}
		}
	}

	return game, nil
}

// storageEntries — un dossier lu sur le disque, à la forme que la règle
// partagée du moteur lit (storage.Entry : le nom, et dossier ou non).
func storageEntries(entries []os.DirEntry) []storage.Entry {
	out := make([]storage.Entry, 0, len(entries))
	for _, entry := range entries {
		out = append(out, storage.Entry{Name: entry.Name(), Dir: entry.IsDir()})
	}

	return out
}
