package storage

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"syscall"
)

// WriteFile — ÉCRIRE CE QUE PERSONNE NE REFERA : une sauvegarde, un réglage, une console appairée (`#1028`).
//
// DEUX PERTES SANS UN MOT, trouvées le 2026-12-27. La prise : Linux garde en mémoire ce qu'on écrit et ne le pose sur le
// disque que plus tard, jusqu'à trente secondes après ; une machine débranchée entre-temps (GameFlex OS éteint à la prise
// après une partie) retrouvait un fichier neuf, le premier état d'un jeu, à zéro octet, après « État sauvegardé ». Mesuré sur
// une image ext4 copiée juste après l'écriture : 0 octet sur 8 Mo à chaque essai, l'écriture à côté puis renommée comprise ;
// celle-ci, tout. Le disque plein : un fichier réécrit sur place commence par être vidé ; la place manquant, il ne restait
// ni l'ancien ni le nouveau.
//
// Le fichier s'écrit donc À CÔTÉ, se pose sur le disque, puis prend la place de l'ancien : une coupure ou un refus laisse
// l'ancien entier, et ce qui rend la main sans erreur est écrit pour de bon. L'écriture attend le disque (une seconde pour
// un gros état sur une carte SD) : jamais sur le fil d'une partie.
//
// Ce qui se refait tout seul (une jaquette, une liste) n'en a pas besoin : son lecteur tient un fichier vide pour absent.
func WriteFile(path string, content []byte, mode os.FileMode) error {
	_, err := WriteFrom(path, bytes.NewReader(content), mode)

	return err
}

// OpenWritten — CE QU'UNE PARTIE A ÉCRIT, ouvert sans suivre un lien. Un émulateur est un programme qu'on ne contrôle pas : un lien posé à
// la place d'une sauvegarde ferait lire au joueur n'importe quel fichier du serveur, ses bases comprises. Ce qui n'est pas un fichier
// n'existe pas ; un tube, qui ferait attendre son lecteur, non plus.
func OpenWritten(path string) (*os.File, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	if info, err := file.Stat(); err != nil || !info.Mode().IsRegular() {
		_ = file.Close()

		return nil, fmt.Errorf("%s: %w", path, os.ErrNotExist)
	}

	return file, nil
}

// WriteFrom — WriteFile depuis un flux (un état reçu d'un ami, la copie d'une sauvegarde) : les octets écrits.
func WriteFrom(path string, content io.Reader, mode os.FileMode) (int64, error) {
	// UN NOM À LUI : deux écritures du même fichier à la fois (deux sauvegardes au même emplacement) ne se mêlent pas.
	partial, err := os.CreateTemp(filepath.Dir(path), ".write-*.part")
	if err != nil {
		return 0, err
	}
	// Sans effet une fois le fichier à sa place.
	defer os.Remove(partial.Name())

	written, err := io.Copy(partial, content)
	if err == nil {
		// Un fichier temporaire naît en 0600. Un disque sans droits (FAT) le refuse, et n'en a pas besoin.
		_ = partial.Chmod(mode)
		err = flush(partial)
	}
	if closeErr := partial.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return written, err
	}
	if err := os.Rename(partial.Name(), path); err != nil {
		return written, err
	}
	// Le nom aussi se pose sur le disque. Un dossier qui ne le permet pas ne défait pas l'écriture.
	if folder, err := os.Open(filepath.Dir(path)); err == nil {
		_ = folder.Sync()
		folder.Close()
	}

	return written, nil
}

// flush — le contenu du fichier est sur le disque. Un système de fichiers qui ne sait pas l'assurer (certains partages
// réseau) n'est pas un échec : le fichier y est écrit comme il l'a toujours été.
func flush(file *os.File) error {
	if err := file.Sync(); err != nil && !errors.Is(err, syscall.EINVAL) && !errors.Is(err, syscall.ENOTSUP) {
		return err
	}

	return nil
}

// IsFull — cette erreur dit que la place manque : le disque plein, ou le quota de son propriétaire.
func IsFull(err error) bool {
	return errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT)
}
