package gamecopy

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"gameflex/storage"
)

// Origin — D'OÙ VIENT LE JEU : un serveur jumelé (remote.GameOrigin), ou une ressource externe d'ici (Shelved).
type Origin interface {
	Manifest(ctx context.Context) (Manifest, error)
	// Open — un fichier, à partir de `offset`. Une origine qui ne sait pas reprendre rend le fichier entier, et le dit
	// (Stream.Offset).
	Open(ctx context.Context, file File, offset int64) (Stream, error)
	// Sum — son empreinte ; vide quand l'origine n'en donne pas : la taille seule vérifie alors le fichier.
	Sum(ctx context.Context, file File) (string, error)
}

// Stream — ce qui descend : le contenu, où il commence, et l'empreinte du fichier entier si elle est venue avec lui.
type Stream struct {
	Body   io.ReadCloser
	Offset int64
	SHA256 string
}

// ErrFinal — un refus que rien ne changera en réessayant : le jumelage retiré, un jeu qui n'est plus là. Une origine en
// enveloppe son erreur ; toute autre est une coupure, et le fichier se reprend.
var ErrFinal = errors.New("refused")

// ErrBusy — ce jeu est déjà en train de se copier.
var ErrBusy = errors.New("this game is already being copied")

// ErrHere — un jeu de ce nom est déjà là : le supprimer d'abord est un geste à part.
var ErrHere = errors.New("this game is already here: delete it first to take it again")

// ErrNoRoom — pas assez de place pour ce qui reste à descendre.
var ErrNoRoom = errors.New("not enough space")

// ErrDamaged — un fichier arrivé deux fois avec une autre empreinte que la sienne.
var ErrDamaged = errors.New("its checksum is wrong twice")

// Interrupted — LA COPIE S'EST ARRÊTÉE EN ROUTE, l'origine ne répond plus : ce qui est descendu reste, et la même copie
// relancée reprend là.
type Interrupted struct{ Cause error }

func (stopped *Interrupted) Error() string {
	return "the copy was interrupted: " + stopped.Cause.Error()
}
func (stopped *Interrupted) Unwrap() error { return stopped.Cause }

// Options — ce que la copie ne devine pas.
type Options struct {
	// Origin — ce qui désigne ce jeu chez son origine : ce qui est descendu d'ailleurs ne se mêle pas à lui.
	Origin string
	// Rename — un nom de fichier tel que ce disque l'accepte (le stockage partagé d'Android) ; nil : tel quel.
	Rename func(name string) string
	// Step — où en est la copie : son étape (`download`, `verify`, `retry`), les octets descendus et ceux du jeu ; un
	// nombre négatif ne dit que l'étape.
	Step func(phase string, received, total int64)
}

// Des variables, pour que les tests les raccourcissent : le pas entre deux essais d'une origine muette, qui double, et le
// temps sans recevoir un octet au bout duquel la copie s'arrête.
var (
	retryFirst = time.Second
	retryMax   = 30 * time.Second
	patience   = 5 * time.Minute
)

// verifyShown — une vérification plus courte ne se dit pas : l'empreinte d'un fichier parti entier est déjà connue de
// l'autre, et la ligne du téléchargement clignoterait à chaque fichier.
const verifyShown = time.Second

// spareSpace — ce qui doit rester libre sur le disque une fois le jeu copié.
const spareSpace = 64 << 20

// flushEvery — ce qui descend se pose sur le disque par tranches de cette taille (steady).
const flushEvery = 64 << 20

const copyFile = "copy.json"

// busy — les jeux en train de se copier, par leur place.
var busy sync.Map

// workspace — LE DOSSIER DE LA COPIE, caché à côté du jeu : le scanner ignore les noms cachés, une copie en route ne montre
// jamais un demi-jeu.
//
//	.<jeu>.part/copy.json   d'où il vient, et son manifeste (copyFile)
//	.<jeu>.part/files/…     les fichiers cochés, sous leur nom
//	.<jeu>.part/parts/…     celui qui descend
func workspace(target string) string {
	return filepath.Join(filepath.Dir(target), "."+filepath.Base(target)+".part")
}

// Paused — UNE COPIE ARRÊTÉE EN ROUTE (issue #185) : ce qui en est descendu, sur ce que pèse le jeu. La même copie relancée
// reprend là.
type Paused struct {
	Received int64 `json:"received"`
	Total    int64 `json:"total"`
}

// PausedIn — celles du dossier d'une console, par ce qui désigne leur jeu chez son origine (Options.Origin). Une copie qui
// descend n'en est pas.
func PausedIn(console string) map[string]Paused {
	paused := map[string]Paused{}
	for target, held := range workspaces(console) {
		if _, running := busy.Load(target); running {
			continue
		}
		received := int64(0)
		for _, kind := range []string{"files", "parts"} {
			_ = filepath.WalkDir(filepath.Join(workspace(target), kind), func(_ string, entry fs.DirEntry, err error) error {
				if err != nil || entry.IsDir() {
					return nil //nolint:nilerr // ce qu'on ne lit pas ne se compte pas
				}
				if info, err := entry.Info(); err == nil {
					received += info.Size()
				}

				return nil
			})
		}
		paused[held.Origin] = Paused{Received: received, Total: held.Manifest.total()}
	}

	return paused
}

// Discard — oublier la copie arrêtée de ce jeu : ce qui en est descendu s'efface. ErrBusy quand elle descend.
func Discard(console, origin string) error {
	for target, held := range workspaces(console) {
		if held.Origin != origin {
			continue
		}
		if _, running := busy.LoadOrStore(target, true); running {
			return ErrBusy
		}
		err := os.RemoveAll(workspace(target))
		busy.Delete(target)
		if err != nil {
			return err
		}
	}

	return nil
}

// workspaces — les copies commencées dans ce dossier et pas finies : la place de leur jeu, et ce qu'elles en savent.
func workspaces(console string) map[string]state {
	found := map[string]state{}
	entries, _ := os.ReadDir(console)
	for _, entry := range entries {
		name, hidden := strings.CutPrefix(entry.Name(), ".")
		name, copying := strings.CutSuffix(name, ".part")
		if !hidden || !copying || !entry.IsDir() {
			continue
		}
		target := filepath.Join(console, name)
		var held state
		if raw, err := os.ReadFile(filepath.Join(workspace(target), copyFile)); err == nil && json.Unmarshal(raw, &held) == nil {
			found[target] = held
		}
	}

	return found
}

// state — ce qui permet de reprendre.
type state struct {
	Origin   string   `json:"origin"`
	Manifest Manifest `json:"manifest"`
}

type copying struct {
	from     Origin
	work     string
	manifest Manifest
	options  Options
	total    int64
	received int64
}

// Into — LE JEU DE CETTE ORIGINE DANS LE DOSSIER DE SA CONSOLE, sous le nom qu'il a chez elle : la console et ce nom composent
// son identifiant, le même des deux côtés. Le nom vient d'un autre serveur : il passe par la règle des noms
// (storage.RomFileName). Rend ce nom, et les octets du jeu.
func Into(ctx context.Context, from Origin, console string, options Options) (name string, written int64, err error) {
	manifest, err := from.Manifest(ctx)
	if err != nil {
		return "", 0, err
	}
	name = manifest.Name
	if options.Rename != nil {
		name = options.Rename(name)
	}
	if name, err = storage.RomFileName(name, nil); err != nil {
		return "", 0, err
	}
	target := filepath.Join(console, name)
	if _, err := os.Stat(target); err == nil {
		return "", 0, ErrHere
	}
	written, err = Copy(ctx, from, manifest, target, options)

	return name, written, err
}

// Copy — LE JEU À SA PLACE (`target` : le fichier, ou le dossier, qui n'existe pas encore), ou une erreur qui dit pourquoi.
// `manifest` est celui de l'origine, que l'appelant a lu pour nommer le jeu (Manifest.Name). Interrompue (Interrupted), la
// copie garde ce qui est descendu ; annulée (le contexte), elle l'efface. Rend les octets du jeu.
func Copy(ctx context.Context, from Origin, manifest Manifest, target string, options Options) (int64, error) {
	if _, running := busy.LoadOrStore(target, true); running {
		return 0, ErrBusy
	}
	defer busy.Delete(target)
	if options.Step == nil {
		options.Step = func(string, int64, int64) {}
	}
	if err := manifest.check(); err != nil {
		return 0, err
	}
	job := &copying{from: from, work: workspace(target), manifest: manifest, options: options, total: manifest.total()}

	// LE DOSSIER DE LA CONSOLE NAÎT QUAND IL Y A QUELQUE CHOSE À Y METTRE, et repart s'il est resté vide : un refus laissait
	// un `roms/<console>/` vide dans la bibliothèque.
	console := filepath.Dir(target)
	_, missing := os.Stat(console)
	err := job.run(ctx, target)
	if err != nil && ctx.Err() != nil {
		_ = os.RemoveAll(job.work)
		err = ctx.Err()
	}
	if err != nil {
		if os.IsNotExist(missing) {
			_ = os.Remove(console)
		}

		return 0, err
	}

	return job.total, nil
}

func (job *copying) run(ctx context.Context, target string) error {
	if err := job.resume(); err != nil {
		return err
	}
	if err := job.fits(); err != nil {
		return err
	}
	job.options.Step("download", job.received, job.total)
	if from, ok := job.from.(Packer); ok {
		for _, files := range job.packs() {
			if err := job.insist(ctx, func() error { return job.unpack(ctx, from, files) }); err != nil {
				return err
			}
		}
	}
	for _, file := range job.manifest.Files {
		if job.checked(file) {
			continue
		}
		if err := job.bring(ctx, file); err != nil {
			return err
		}
	}
	finished := filepath.Join(job.work, "files")
	if !job.manifest.Folder {
		finished = job.place("files", job.manifest.Files[0])
	}
	storage.Settle(job.work)
	if err := os.Rename(finished, target); err != nil {
		return err
	}
	storage.AdoptParentOwner(target)

	return os.RemoveAll(job.work)
}

// place — un fichier du jeu, coché (`files`) ou en route (`parts`), sous un nom que ce disque accepte.
func (job *copying) place(kind string, file File) string {
	segments := strings.Split(file.Path, "/")
	if job.options.Rename != nil {
		for index := range segments {
			segments[index] = job.options.Rename(segments[index])
		}
	}

	return filepath.Join(append([]string{job.work, kind}, segments...)...)
}

func (job *copying) checked(file File) bool {
	info, err := os.Stat(job.place("files", file))

	return err == nil && info.Mode().IsRegular() && info.Size() == file.Size
}

// resume — CE QUI EST DÉJÀ DESCENDU de ce jeu, d'une copie arrêtée : ses fichiers cochés, et celui qui était en route. Ce
// qui a changé chez l'origine depuis s'efface ; un autre jeu du même nom, ou le même d'une autre origine, repart de rien.
func (job *copying) resume() error {
	var before state
	if raw, err := os.ReadFile(filepath.Join(job.work, copyFile)); err != nil || json.Unmarshal(raw, &before) != nil ||
		before.Origin != job.options.Origin || before.Manifest.Folder != job.manifest.Folder {
		if err := os.RemoveAll(job.work); err != nil {
			return err
		}
		before = state{}
	}
	now := make(map[string]File, len(job.manifest.Files))
	for _, file := range job.manifest.Files {
		now[file.Path] = file
	}
	for _, file := range before.Manifest.Files {
		if !file.same(now[file.Path]) {
			_ = os.Remove(job.place("files", file))
			_ = os.Remove(job.place("parts", file))
		}
	}
	if err := job.folder(job.work); err != nil {
		return err
	}
	raw, err := json.Marshal(state{Origin: job.options.Origin, Manifest: job.manifest})
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(job.work, copyFile), raw, 0o644); err != nil {
		return err
	}
	storage.AdoptParentOwner(filepath.Join(job.work, copyFile))
	for _, file := range job.manifest.Files {
		if job.checked(file) {
			job.received += file.Size
		} else if info, err := os.Stat(job.place("parts", file)); err == nil {
			job.received += min(info.Size(), file.Size)
		}
	}

	return nil
}

// folder — un dossier de la copie, avec ses parents, au propriétaire de la bibliothèque.
func (job *copying) folder(path string) error {
	if info, err := os.Stat(path); err == nil && info.IsDir() {
		return nil
	}
	if parent := filepath.Dir(path); parent != path {
		if err := job.folder(parent); err != nil {
			return err
		}
	}
	if err := os.Mkdir(path, 0o755); err != nil && !os.IsExist(err) {
		return err
	}
	storage.AdoptParentOwner(path)

	return nil
}

// fits — la place de ce qui reste à descendre, demandée avant d'en écrire un octet.
func (job *copying) fits() error {
	var disk syscall.Statfs_t
	if syscall.Statfs(job.work, &disk) != nil {
		return nil
	}
	free, needed := int64(disk.Bavail)*int64(disk.Bsize), job.total-job.received
	if needed+spareSpace > free {
		if job.received == 0 {
			_ = os.RemoveAll(job.work)
		}

		return fmt.Errorf("%w: %.1f GB needed, %.1f GB free", ErrNoRoom, float64(needed)/1e9, float64(free)/1e9)
	}

	return nil
}

var errWrongSum = errors.New("wrong checksum")

// arriving — le fichier en route, et ce qui en est déjà haché : une coupure ne fait pas relire ce qui est descendu avant elle,
// seul un redémarrage le fait.
type arriving struct {
	File
	digest hash.Hash
	hashed int64
}

func (file *arriving) Write(data []byte) (int, error) {
	file.hashed += int64(len(data))

	return file.digest.Write(data)
}

func (file *arriving) reset() {
	file.digest.Reset()
	file.hashed = 0
}

// steady — L'ÉCRITURE FORCÉE PAR TRANCHES (`#364`, *NSMBU* sur le S25) : un système garde ce qu'on écrit en mémoire et le pose
// à son rythme. La progression, comptée à l'écriture, filait à 98 % quand 200 Mo du jeu étaient posés, puis la dernière
// écriture tenait la barre plusieurs minutes sans un mot.
type steady struct {
	file    *os.File
	pending int64
}

func (out *steady) Write(data []byte) (int, error) {
	written, err := out.file.Write(data)
	if out.pending += int64(written); err == nil && out.pending >= flushEvery {
		out.pending, err = 0, out.file.Sync()
	}

	return written, err
}

// bring — un fichier, jusqu'à ce qu'il soit coché ; une empreinte fausse le fait redescendre une fois, puis l'erreur le nomme.
func (job *copying) bring(ctx context.Context, file File) error {
	part, wrong := &arriving{File: file, digest: sha256.New()}, false

	return job.insist(ctx, func() error {
		err := job.fetch(ctx, part)
		if errors.Is(err, errWrongSum) && !wrong {
			wrong = true
			err = job.fetch(ctx, part)
		}
		if errors.Is(err, errWrongSum) {
			err = fmt.Errorf("%s: %w", file.Path, ErrDamaged)
		}

		return err
	})
}

// insist — un essai, refait après une coupure à un pas qui double, tant qu'il descend quelque chose de temps en temps.
func (job *copying) insist(ctx context.Context, try func() error) error {
	wait, heard, before := retryFirst, time.Now(), job.received
	for {
		err := try()
		switch {
		case err == nil:
			return nil
		case ctx.Err() != nil:
			return ctx.Err()
		case errors.Is(err, syscall.ENOSPC):
			return fmt.Errorf("%w: %w", ErrNoRoom, err)
		case errors.Is(err, ErrFinal), errors.Is(err, ErrDamaged), errors.Is(err, os.ErrPermission), errors.Is(err, syscall.EROFS):
			return err
		}
		if job.received != before {
			wait, heard, before = retryFirst, time.Now(), job.received
		}
		if time.Since(heard) >= patience {
			return &Interrupted{Cause: err}
		}
		job.options.Step("retry", -1, 0)
		select {
		case <-time.After(wait):
		case <-ctx.Done():
			return ctx.Err()
		}
		wait = min(wait*2, retryMax)
	}
}

// fetch — un essai : le fichier repris où il s'était arrêté, haché en descendant, puis vérifié et coché.
func (job *copying) fetch(ctx context.Context, file *arriving) error {
	part := job.place("parts", file.File)
	if err := job.folder(filepath.Dir(part)); err != nil {
		return err
	}
	out, err := os.OpenFile(part, os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return err
	}
	defer out.Close()
	storage.AdoptParentOwner(part)
	info, err := out.Stat()
	if err != nil {
		return err
	}
	offset := info.Size()
	restart := func() error {
		job.received -= min(offset, file.Size)
		offset = 0
		file.reset()

		return out.Truncate(0)
	}
	if offset > file.Size {
		if err := restart(); err != nil {
			return err
		}
	}
	if offset != file.hashed {
		// Ce qui est descendu avant un redémarrage se relit : l'empreinte porte sur le fichier entier.
		file.reset()
		if err := job.verifying(func() error {
			_, err := io.Copy(file, &watched{ctx: ctx, body: out})

			return err
		}); err != nil {
			return err
		}
	}

	expected := file.SHA256
	if offset < file.Size {
		stream, err := job.from.Open(ctx, file.File, offset)
		if err != nil {
			return err
		}
		defer stream.Body.Close()
		if stream.Offset != offset {
			if stream.Offset != 0 {
				return fmt.Errorf("%s: resumed at the wrong place", file.Path)
			}
			if err := restart(); err != nil {
				return err
			}
		}
		if _, err := out.Seek(offset, io.SeekStart); err != nil {
			return err
		}
		if stream.SHA256 != "" {
			expected = stream.SHA256
		}
		job.options.Step("download", job.received, job.total)
		written, err := io.Copy(io.MultiWriter(&steady{file: out}, file, job), io.LimitReader(&watched{ctx: ctx, body: stream.Body}, file.Size-offset))
		offset += written
		if err != nil {
			return err
		}
	}
	if offset != file.Size {
		return fmt.Errorf("%s: %d bytes received, %d expected", file.Path, offset, file.Size)
	}
	if expected == "" {
		if err := job.verifying(func() (err error) {
			expected, err = job.from.Sum(ctx, file.File)

			return err
		}); err != nil {
			return err
		}
	}
	if expected != "" && !strings.EqualFold(expected, hex.EncodeToString(file.digest.Sum(nil))) {
		job.received -= file.Size
		file.reset()
		_ = os.Remove(part)

		return errWrongSum
	}
	if file.Size > smallFile {
		if err := out.Sync(); err != nil {
			return err
		}
	}
	place := job.place("files", file.File)
	if err := job.folder(filepath.Dir(place)); err != nil {
		return err
	}

	return os.Rename(part, place)
}

// verifying — l'étape `verify`, dite quand elle dure (verifyShown).
func (job *copying) verifying(work func() error) error {
	said := time.AfterFunc(verifyShown, func() { job.options.Step("verify", -1, 0) })
	defer said.Stop()

	return work()
}

// Write — les octets descendus, comptés au fil de l'eau (job est un io.Writer de plus dans la copie).
func (job *copying) Write(data []byte) (int, error) {
	job.received += int64(len(data))
	job.options.Step("download", job.received, job.total)

	return len(data), nil
}

// shelved — un jeu d'ici comme origine : une ressource externe que ce kernel lit lui-même. Sans empreinte : la lire une
// seconde fois pour la calculer doublerait la copie, et vérifierait la même lecture.
type shelved struct{ shelf Shelf }

// Shelved — copier un jeu qu'une ressource externe porte (Samba, WebDAV…) dans la bibliothèque.
func Shelved(shelf Shelf) Origin { return shelved{shelf: shelf} }

func (origin shelved) Manifest(context.Context) (Manifest, error) { return origin.shelf.Manifest() }

func (origin shelved) Sum(context.Context, File) (string, error) { return "", nil }

func (origin shelved) Open(_ context.Context, file File, offset int64) (Stream, error) {
	body, err := origin.shelf.Open(file.Path, offset)

	return Stream{Body: body, Offset: offset}, err
}
