package docker

// DÉPLACER UN JEU PC INSTALLÉ D'UN DISQUE À L'AUTRE (`#1065`). Le 2026-12-06, le porteur n'en voulait pas (« pas besoin d'avoir la
// possibilité de changer l'emplacement ») ; le 2026-12-28, il le demande : « est-ce que c'est possible de changer l'emplacement des
// jeux installés pour PC ? […] À faire avec 1.0.0 ».
//
// La copie est celle de storage/relocate. Ici, ce qui est propre au PC : un jeu sans installateur n'a rien à déplacer, il se
// lance depuis sa source ; un jeu qui part ne se lance pas (PCMoving), et une partie qui l'installe le garde (son verrou). Ses
// sauvegardes, ses réglages et son correctif sont ailleurs, sous son nom : ils le suivent sans bouger.

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"syscall"

	"gameflex/storage/installs"
	"gameflex/storage/relocate"
)

// PCLockFile — le verrou d'un préfixe, que run-pc.sh tient tant qu'une partie le prépare ou y installe.
const PCLockFile = ".gameflex-lock"

var (
	// ErrPCPortable — un jeu sans installateur : il est là où est sa source.
	ErrPCPortable = errors.New("this game has no installer: it runs from its source")
	// ErrPCMoving — l'installation est en train de partir pour un autre disque.
	ErrPCMoving = errors.New("this game is being moved to another disk")
	// ErrPCInUse — une partie prépare ou installe ce jeu.
	ErrPCInUse = errors.New("a game session is using this installation")
)

// pcMoving — les préfixes en train de partir.
var pcMoving sync.Map

// PCMoving — l'installation de ce préfixe est-elle en train de partir ?
func PCMoving(prefix string) bool {
	_, moving := pcMoving.Load(prefix)

	return moving
}

// CanMovePC — l'installation `name` de `from` peut-elle partir pour `to` ? Nil : oui, pour l'instant.
func CanMovePC(from, to PCPlace, name string) error {
	installation, found := readPCInstallation(from, name)
	if !found || !installation.Installed {
		return installs.ErrUnknown
	}
	if installation.Portable {
		return ErrPCPortable
	}
	if _, taken := readPCInstallation(to, name); taken {
		return ErrPCAlreadyInstalled
	}
	if PCMoving(installation.Dir()) {
		return ErrPCMoving
	}

	return relocate.HoldsLinks(to.Root)
}

// MovePC déplace l'installation `name` de `from` à `to` ; `step` dit où elle en est, en octets.
func MovePC(ctx context.Context, from, to PCPlace, name string, step func(moved, total int64)) error {
	if err := CanMovePC(from, to, name); err != nil {
		return err
	}
	prefix := installs.InstalledDir(from.Root, "pc", name)
	if _, moving := pcMoving.LoadOrStore(prefix, true); moving {
		return ErrPCMoving
	}
	defer pcMoving.Delete(prefix)
	// Le verrou de run-pc.sh, sans le créer : au nom de root, l'utilisateur du jeu ne pourrait plus l'ouvrir. Il se libère avec le
	// fichier.
	if lock, err := os.OpenFile(filepath.Join(prefix, PCLockFile), os.O_RDWR, 0); err == nil {
		defer lock.Close()
		if syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
			return ErrPCInUse
		}
	}

	return relocate.Installation(ctx, from.Root, to.Root, "pc", name, step)
}
