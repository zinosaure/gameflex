// Package mobile est la façade que l'application Android appelle.
//
// gomobile ne sait exposer qu'un jeu de types très étroit — entiers, chaînes,
// booléens, []byte — et surtout PAS une tranche de structures. Une API
// idiomatique en Go (`[]Game`) ne traverse donc pas le pont.
//
// D'où cette couche : du JSON entre, du JSON sort. C'est laid vu de Go et
// parfaitement naturel vu de Kotlin, et ça garde la vraie logique — la
// convention de rangement, la hiérarchie des descripteurs — dans un paquet
// pur, testable sans téléphone.
//
// La règle qui justifie tout ça : la convention est écrite UNE fois
// (storage.ScanConvention). Ses règles ont coûté quatre bugs trouvés sur une
// vraie bibliothèque de 23 000 jeux ; les réécrire en Java, c'est signer pour
// les retrouver un par un.
package mobile

import (
	"encoding/json"
	"fmt"

	"gameflex/storage"
)

// SourceSpec décrit une source à monter, telle que l'app la connaît.
type SourceSpec struct {
	// Name — le nom de montage, qui devient le premier segment du chemin.
	Name string `json:"name"`
	// Kind — "local" : la bibliothèque n'a plus d'autre source. Les partages (Samba, WebDAV, kDrive, FTP, SFTP) se
	// lisent par un serveur GameFlex qui les prête (ses ressources externes, `#808`), que l'appareil rejoint.
	Kind string `json:"kind"`
	// Root — le chemin racine, pour une source locale.
	Root string `json:"root"`
}

// Sources — les sources de la bibliothèque, que l'application donne en JSON : des dossiers de cet appareil, chacun posé sur
// ses jeux, rangés selon la convention `<consoleid>/<jeu>` (chantier 15).
//
// La bibliothèque n'a que des sources locales : un partage se lit par un serveur qui le prête (`#808`). Un autre
// type est une erreur qui le nomme. Du JSON illisible aussi : « aucun jeu » et « je n'ai pas pu lire » sont deux
// réponses différentes, et les confondre donne une bibliothèque vide sans raison affichée.
func Sources(sourcesJSON string) ([]SourceSpec, error) {
	var specs []SourceSpec
	if err := json.Unmarshal([]byte(sourcesJSON), &specs); err != nil {
		return nil, fmt.Errorf("sources illisibles : %w", err)
	}
	for _, spec := range specs {
		if spec.Kind != "" && spec.Kind != "local" {
			return nil, fmt.Errorf("source %q : type %q inconnu pour une bibliothèque", spec.Name, spec.Kind)
		}
		if spec.Name == "" {
			return nil, storage.ErrEmptyName
		}
	}

	return specs, nil
}

// Consoles rend les consoles connues, en JSON — de quoi grouper la
// bibliothèque et nommer chaque section sans dupliquer le registre.
func Consoles() (string, error) {
	out, err := json.Marshal(storage.KnownConsoles())
	if err != nil {
		return "", err
	}

	return string(out), nil
}
