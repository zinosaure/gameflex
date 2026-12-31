// Package gamecopy — COPIER UN JEU D'UNE BIBLIOTHÈQUE À L'AUTRE, FICHIER PAR FICHIER (`#998` ; le porteur, 2026-12-23 :
// « refaire le téléchargement des jeux en federation, éviter de mettre dans un zip car pour les jeux PS5 ça prend trop de
// temps et ça 2 fois plus de place et aussi impossible de reprendre le téléchargement »).
//
// QUI PRÊTE (lend.go) dit de quoi le jeu est fait, le MANIFESTE : ses fichiers, leur chemin et leur taille ; puis il sert
// chacun, repris où l'on veut (`Range`), et son empreinte SHA-256. Un jeu d'un seul fichier a un manifeste d'une ligne : un
// seul chemin pour tous les jeux.
//
// QUI COPIE (copy.go) descend chaque fichier dans un dossier caché à côté du jeu, le vérifie (sa taille, puis son
// empreinte), et le COCHE en lui donnant son nom. Un fichier coché ne se redescend jamais ; un fichier interrompu reprend où
// il s'est arrêté, même après un redémarrage ; tout coché, le dossier prend le nom du jeu. La place du jeu, et rien de plus.
//
// Le même code pour les deux kernels : le serveur, le téléphone, l'AppImage et GameFlex OS (modules `gameflex/federation`
// pour les routes, `gameflex/storage/remote` pour le client).
package gamecopy

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"
)

// SumHeader — l'empreinte d'un fichier, dans la réponse qui le sert, quand qui prête la connaît déjà : il ne reste rien à
// demander après.
const SumHeader = "X-GameFlex-SHA256"

// File — un fichier d'un jeu : son chemin dans le jeu (des « / », jamais « .. »), sa taille en octets, sa date de
// modification (en secondes ; 0 quand la source ne la dit pas), et son empreinte si elle est déjà connue.
type File struct {
	Path     string `json:"path"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified,omitempty"`
	SHA256   string `json:"sha256,omitempty"`
}

// same — le même fichier, pas changé chez qui le prête : ce qui en est déjà descendu vaut encore.
func (file File) same(other File) bool {
	return file.Path == other.Path && file.Size == other.Size && file.Modified == other.Modified
}

// Manifest — DE QUOI UN JEU EST FAIT : son nom sur le disque de qui le prête, un dossier ou un fichier, son poids, et ses
// fichiers.
type Manifest struct {
	Name   string `json:"name"`
	Folder bool   `json:"folder"`
	Size   int64  `json:"size"`
	Files  []File `json:"files"`
}

// safe — un chemin de manifeste que l'on peut écrire : il vient d'un autre serveur, et « ../../databases » y passerait
// sans cette garde.
func safe(path string) bool {
	return path != "" && !strings.Contains(path, `\`) && filepath.IsLocal(filepath.FromSlash(path))
}

// check — le manifeste reçu se laisse-t-il copier : au moins un fichier, des chemins qui restent dans le jeu, une seule fois
// chacun, et un seul fichier quand le jeu n'est pas un dossier.
func (manifest Manifest) check() error {
	if len(manifest.Files) == 0 {
		return errors.New("this game has no file")
	}
	if !manifest.Folder && len(manifest.Files) > 1 {
		return errors.New("this game has several files and is not a folder")
	}
	seen := make(map[string]bool, len(manifest.Files))
	for _, file := range manifest.Files {
		if !safe(file.Path) || file.Size < 0 || seen[file.Path] {
			return fmt.Errorf("unusable file in the manifest: %q", file.Path)
		}
		seen[file.Path] = true
	}

	return nil
}

func (manifest Manifest) total() int64 {
	var total int64
	for _, file := range manifest.Files {
		total += file.Size
	}

	return total
}
