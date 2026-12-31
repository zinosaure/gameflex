package saves

import (
	"io/fs"
	"path/filepath"
)

// Usage — la place qu'occupent les sauvegardes d'un compte, ce que montre sa page (Membres › un compte › Ses
// sauvegardes), au serveur comme au téléphone. Vide : il n'en a pas.
type Usage struct {
	Files     int   `json:"files"`
	SizeBytes int64 `json:"sizeBytes"`
	// Deleting — un effacement tourne en fond pour ce compte (le serveur). Sans ce mot, l'écran montrerait une taille
	// intacte pendant les minutes que dure la suppression, et on cliquerait une seconde fois en croyant que rien ne s'est
	// passé.
	Deleting bool `json:"deleting,omitempty"`
}

// UsageOf mesure le dossier d'UN compte. La route mesurait ceux de tous pour n'en montrer qu'un (`#1024`) : 510 000
// fichiers relus, 2,6 s, pour les douze d'un membre.
func UsageOf(dir string) Usage {
	usage := Usage{}
	_ = filepath.WalkDir(dir, func(_ string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return nil //nolint:nilerr
		}
		if info, err := entry.Info(); err == nil {
			usage.Files++
			usage.SizeBytes += info.Size()
		}

		return nil
	})

	return usage
}
