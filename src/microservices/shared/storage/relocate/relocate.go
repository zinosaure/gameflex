// Package relocate — DÉPLACER UNE INSTALLATION D'UN DISQUE À L'AUTRE (`#1065` ; le porteur, 2026-12-28 : « est-ce que c'est
// possible de changer l'emplacement des jeux installés pour PC ? »).
//
// ELLE EST ENTIÈRE DANS SON DOSSIER (installs.InstalledDir) : le disque C: du jeu, son registre, ce qu'elle lance. Rien n'y dit
// sur quel disque elle est. Elle se copie donc telle quelle, ses droits, ses propriétaires et ses dates compris, et SES LIENS
// COMME DES LIENS : `z:`, le lecteur Z: de Wine, mène à la racine du système ; le suivre copierait tout le serveur.
//
// L'ANCIENNE NE PART QU'UNE FOIS LA NOUVELLE ENTIÈRE : copiée à l'écart (installs.MovingDir), recomptée, posée sur son disque,
// puis nommée. Annulée ou en échec, la copie s'efface et le jeu reste où il était ; interrompue par un arrêt, installs.Purge
// l'efface.
package relocate

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"gameflex/storage"
	"gameflex/storage/installs"
)

// spareRoom — ce qui doit rester libre sur le disque d'arrivée. Une variable, pour les tests.
var spareRoom int64 = 1 << 30

// flushEvery — la copie se pose sur le disque par tranches : un système garde ce qu'on écrit en mémoire, et des dizaines de Go
// d'avance figeraient tout le reste le temps de les poser.
const flushEvery = 64 << 20

var (
	// ErrHere — une installation de ce nom est déjà là.
	ErrHere = errors.New("an installation of this name is already there")
	// ErrNoLinks — ce disque ne garde pas les liens d'une installation (exFAT, NTFS…) : elle n'y marcherait pas.
	ErrNoLinks = errors.New("this disk cannot hold the links of an installation")
	// ErrIncomplete — la copie n'a pas tout ce qu'a l'original : il a changé entre-temps, ou un disque se trompe.
	ErrIncomplete = errors.New("the copy does not match: nothing was moved")
)

// NoRoomError — pas assez de place à l'arrivée : ce qu'il faut, et ce qui est libre.
type NoRoomError struct{ Needed, Free int64 }

func (refused *NoRoomError) Error() string {
	return fmt.Sprintf("not enough space there: %d bytes needed, %d free", refused.Needed, refused.Free)
}

// contents — ce qu'un dossier contient, pour comparer une copie à son original.
type contents struct{ files, links, bytes int64 }

// Installation déplace celle de ce nom, de la racine de bibliothèque `from` à `to`. `step` dit où elle en est, en octets.
func Installation(ctx context.Context, from, to, consoleID, name string, step func(moved, total int64)) error {
	source, target := installs.InstalledDir(from, consoleID, name), installs.InstalledDir(to, consoleID, name)
	if info, err := os.Lstat(source); err != nil || !info.IsDir() {
		return installs.ErrUnknown
	}
	if _, err := os.Lstat(target); err == nil {
		return ErrHere
	}
	console := filepath.Dir(target)
	if err := makeOwned(filepath.Dir(console), console); err != nil {
		return err
	}
	// Le même disque : il change de nom, rien ne se copie.
	if os.Rename(source, target) == nil {
		return nil
	}

	whole, err := measure(source)
	if err != nil {
		return err
	}
	if space := storage.SpaceOf(console); space.TotalBytes > 0 && space.FreeBytes < whole.bytes+spareRoom {
		return &NoRoomError{Needed: whole.bytes + spareRoom, Free: space.FreeBytes}
	}
	if err := HoldsLinks(to); err != nil {
		return err
	}
	arriving := filepath.Join(installs.MovingDir(to), fmt.Sprintf("%d-%s", time.Now().UnixNano(), name))
	if err := os.MkdirAll(arriving, 0o755); err != nil {
		return err
	}
	defer os.RemoveAll(arriving) //nolint:errcheck

	step(0, whole.bytes)
	job := &moving{ctx: ctx, step: step, total: whole.bytes}
	if err := job.tree(source, arriving); err != nil {
		return err
	}
	if copied, err := measure(arriving); err != nil || copied != whole {
		return errors.Join(ErrIncomplete, err)
	}
	storage.Settle(console)
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := os.Rename(arriving, target); err != nil {
		return err
	}

	return installs.Discard(filepath.Join(from, "installs"), source)
}

// HoldsLinks — le disque de la bibliothèque `root` garde-t-il ce qu'une installation contient ? Un lien au nom de lecteur
// (`c:`) s'y essaie : un format de Windows refuse l'un ou l'autre. Nil : oui ; ErrNoLinks sinon.
func HoldsLinks(root string) error {
	if err := os.MkdirAll(installs.MovingDir(root), 0o755); err != nil {
		return err
	}
	attempt, err := os.MkdirTemp(installs.MovingDir(root), "links-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(attempt) //nolint:errcheck
	if err := os.Symlink("../drive_c", filepath.Join(attempt, "c:")); err != nil {
		return fmt.Errorf("%w: %w", ErrNoLinks, err)
	}

	return nil
}

// makeOwned — ces dossiers, au propriétaire de la bibliothèque quand ils naissent.
func makeOwned(dirs ...string) error {
	for _, dir := range dirs {
		if _, err := os.Stat(dir); err == nil {
			continue
		}
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		storage.AdoptParentOwner(dir)
	}

	return nil
}

func measure(dir string) (contents, error) {
	found := contents{}
	err := filepath.WalkDir(dir, func(_ string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		switch {
		case entry.Type()&fs.ModeSymlink != 0:
			found.links++
		case entry.Type().IsRegular():
			info, err := entry.Info()
			if err != nil {
				return err
			}
			found.files++
			found.bytes += info.Size()
		}

		return nil
	})

	return found, err
}

// moving — une copie en cours.
type moving struct {
	ctx          context.Context
	step         func(moved, total int64)
	moved, total int64
}

// tree copie `source` dans `target`, qui existe. Les prises et les tubes n'ont rien à garder.
func (job *moving) tree(source, target string) error {
	type folder struct {
		path string
		info fs.FileInfo
	}
	folders := []folder{}
	err := filepath.WalkDir(source, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if err := job.ctx.Err(); err != nil {
			return err
		}
		inside, err := filepath.Rel(source, path)
		if err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		place := filepath.Join(target, inside)
		switch {
		case entry.IsDir():
			if inside != "." {
				if err := os.Mkdir(place, 0o700); err != nil {
					return err
				}
			}
			folders = append(folders, folder{path: place, info: info})

			return nil
		case entry.Type()&fs.ModeSymlink != 0:
			link, err := os.Readlink(path)
			if err != nil {
				return err
			}
			if err := os.Symlink(link, place); err != nil {
				return err
			}
			own(place, info)

			return nil
		case entry.Type().IsRegular():
			if err := job.file(path, place, info); err != nil {
				return err
			}

			return like(place, info)
		}

		return nil
	})
	if err != nil {
		return err
	}
	// Les dossiers à la fin, du plus profond au plus haut : y écrire changeait leur date.
	for index := len(folders) - 1; index >= 0; index-- {
		if err := like(folders[index].path, folders[index].info); err != nil {
			return err
		}
	}

	return nil
}

func (job *moving) file(source, target string, info fs.FileInfo) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	for left := info.Size(); left > 0 && err == nil; {
		var written int64
		written, err = io.CopyN(out, in, min(left, flushEvery))
		left -= written
		job.moved += written
		job.step(job.moved, job.total)
		if err == nil && written == flushEvery {
			err = out.Sync()
		}
		if err == nil {
			err = job.ctx.Err()
		}
	}

	return errors.Join(err, out.Close())
}

// like — les droits, le propriétaire et la date de l'original.
func like(path string, info fs.FileInfo) error {
	own(path, info)
	if err := os.Chmod(path, info.Mode().Perm()); err != nil {
		return err
	}

	return os.Chtimes(path, info.ModTime(), info.ModTime())
}

// own — le propriétaire de l'original : l'utilisateur sans droits qui fait tourner le jeu (run-pc.sh). Un disque qui ne change pas
// de propriétaire garde le sien.
func own(path string, info fs.FileInfo) {
	if stat, ok := info.Sys().(*syscall.Stat_t); ok {
		_ = os.Lchown(path, int(stat.Uid), int(stat.Gid))
	}
}
