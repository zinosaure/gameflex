package gamecopy

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"gameflex/storage"
)

// Shelf — UN JEU CHEZ QUI LE PRÊTE : un fichier ou un dossier de sa bibliothèque ou d'un de ses disques (Local), ou d'une
// ressource externe (FromSource).
type Shelf interface {
	// Name — son nom sur le disque de qui le prête ; `folder` : un dossier, et non un seul fichier.
	Name() (name string, folder bool)
	// Walk — tous ses fichiers, l'un après l'autre. Les cachés (« .… ») n'en sont pas : ni le scanner ni une partie ne les
	// voient.
	Walk(visit func(File) error) error
	// Manifest — les mêmes, d'un coup.
	Manifest() (Manifest, error)
	// Stat — l'un d'eux, d'après son chemin dans le manifeste ; os.ErrNotExist s'il n'en est pas.
	Stat(file string) (File, error)
	// Open — son contenu, à partir de `offset`.
	Open(file string, offset int64) (io.ReadCloser, error)
	// Key — ce qui désigne ce fichier ici, pour retenir son empreinte.
	Key(file string) string
}

// manifestOf — de quoi ce jeu est fait, tel que Walk le parcourt.
func manifestOf(shelf Shelf) (Manifest, error) {
	name, folder := shelf.Name()
	manifest := Manifest{Name: name, Folder: folder, Files: []File{}}
	err := shelf.Walk(func(file File) error {
		manifest.Files, manifest.Size = append(manifest.Files, file), manifest.Size+file.Size

		return nil
	})

	return manifest, err
}

// hidden — un nom caché, à n'importe quel étage du chemin.
func hidden(file string) bool {
	for _, segment := range strings.Split(file, "/") {
		if strings.HasPrefix(segment, ".") {
			return true
		}
	}

	return false
}

// localShelf — `root` : le fichier ou le dossier du jeu ; `name` : le nom sous lequel la bibliothèque le connaît, même quand
// c'est un lien vers un autre disque.
type localShelf struct {
	root, name string
	folder     bool
}

// Local — un jeu du disque : `location`, un fichier ou un dossier.
func Local(location string) (Shelf, error) {
	if location == "" {
		return nil, os.ErrNotExist
	}
	root, err := filepath.EvalSymlinks(location)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(root)
	if err != nil {
		return nil, err
	}

	return localShelf{root: root, name: filepath.Base(location), folder: info.IsDir()}, nil
}

func (shelf localShelf) place(file string) string {
	if !shelf.folder {
		return shelf.root
	}

	return filepath.Join(shelf.root, filepath.FromSlash(file))
}

func (shelf localShelf) Key(file string) string { return shelf.place(file) }

func (shelf localShelf) Open(file string, offset int64) (io.ReadCloser, error) {
	if _, err := shelf.Stat(file); err != nil {
		return nil, err
	}
	body, err := os.Open(shelf.place(file))
	if err != nil {
		return nil, err
	}

	return storage.Forward(body, offset)
}

func (shelf localShelf) Stat(file string) (File, error) {
	if !shelf.folder && file != shelf.name {
		return File{}, os.ErrNotExist
	}
	if shelf.folder && (!safe(file) || hidden(file) || !shelf.inside(shelf.place(file))) {
		return File{}, os.ErrNotExist
	}
	info, err := os.Stat(shelf.place(file))
	if err != nil {
		return File{}, err
	}
	if !info.Mode().IsRegular() {
		return File{}, os.ErrNotExist
	}

	return File{Path: file, Size: info.Size(), Modified: info.ModTime().Unix()}, nil
}

// inside — un lien rangé dans le jeu se suit s'il y reste : il ne fait pas sortir un autre fichier de la machine.
func (shelf localShelf) inside(location string) bool {
	target, err := filepath.EvalSymlinks(location)
	if err != nil {
		return false
	}
	relative, err := filepath.Rel(shelf.root, target)

	return err == nil && filepath.IsLocal(relative)
}

func (shelf localShelf) Name() (name string, folder bool) { return shelf.name, shelf.folder }

func (shelf localShelf) Manifest() (Manifest, error) { return manifestOf(shelf) }

func (shelf localShelf) Walk(visit func(File) error) error {
	found := func(file string) error {
		stat, err := shelf.Stat(file)
		if err != nil {
			return err
		}

		return visit(stat)
	}
	if !shelf.folder {
		return found(shelf.name)
	}

	return filepath.WalkDir(shelf.root, func(current string, entry fs.DirEntry, err error) error {
		// UN DOSSIER ILLISIBLE ARRÊTE TOUT : un jeu copié sans une partie de ses fichiers ne se lancerait pas, et rien ne
		// dirait pourquoi.
		if err != nil || current == shelf.root {
			return err
		}
		if strings.HasPrefix(entry.Name(), ".") {
			if entry.IsDir() {
				return fs.SkipDir
			}

			return nil
		}
		if entry.IsDir() {
			return nil
		}
		relative, err := filepath.Rel(shelf.root, current)
		if err != nil {
			return err
		}
		// Un lien qui sort du jeu ou ne mène nulle part, une socket : rien qu'on puisse prêter.
		if err := found(filepath.ToSlash(relative)); !errors.Is(err, os.ErrNotExist) {
			return err
		}

		return nil
	})
}

type sourceShelf struct {
	source storage.Source
	opener storage.Opener
	target string
	folder bool
	key    string
}

// FromSource — un jeu d'une ressource externe : `target`, son chemin dans la source, un fichier ou un dossier (`folder`) ;
// `key` désigne la ressource.
func FromSource(source storage.Source, target string, folder bool, key string) (Shelf, error) {
	opener, ok := source.(storage.Opener)
	if !ok {
		return nil, errors.New("this resource cannot be read")
	}

	return sourceShelf{source: source, opener: opener, target: strings.Trim(target, "/"), folder: folder, key: key}, nil
}

func (shelf sourceShelf) place(file string) string {
	if !shelf.folder {
		return shelf.target
	}

	return path.Join(shelf.target, file)
}

func (shelf sourceShelf) Key(file string) string { return shelf.key + "|" + shelf.place(file) }

// Stat — la taille que l'ouverture du fichier annonce ; la liste de son dossier sinon. Lister d'abord coûtait une demi-minute
// par jeu sur un kDrive de dix mille cartouches rangées ensemble.
func (shelf sourceShelf) Stat(file string) (File, error) {
	if !shelf.folder {
		if file != path.Base(shelf.target) {
			return File{}, os.ErrNotExist
		}
	} else if !safe(file) || hidden(file) {
		return File{}, os.ErrNotExist
	}
	place := shelf.place(file)
	if body, err := shelf.opener.Open(place); err == nil {
		size := storage.SizeOf(body)
		body.Close()
		if size >= 0 {
			return File{Path: file, Size: size}, nil
		}
	}
	parent := path.Dir(place)
	if parent == "." {
		parent = ""
	}
	entries, err := shelf.source.List(parent)
	if err != nil {
		return File{}, err
	}
	for _, entry := range entries {
		if entry.Name == path.Base(place) && !entry.Dir {
			return File{Path: file, Size: entry.Size}, nil
		}
	}

	return File{}, os.ErrNotExist
}

// readAhead — UN PARTAGE SE LIT PAR GRANDS MORCEAUX : ce qui part vers le réseau se demande par 32 Ko, un aller-retour chacun
// chez Samba et SFTP, et un partage lointain n'en donnerait qu'un mégaoctet par seconde.
const readAhead = 1 << 20

func (shelf sourceShelf) Open(file string, offset int64) (io.ReadCloser, error) {
	if shelf.folder && (!safe(file) || hidden(file)) {
		return nil, os.ErrNotExist
	}
	body, err := storage.OpenAt(shelf.opener, shelf.place(file), offset)
	if err != nil {
		return nil, err
	}
	ahead := int64(readAhead)
	if size := storage.SizeOf(body); size >= 0 {
		ahead = min(ahead, size)
	}

	return struct {
		io.Reader
		io.Closer
	}{bufio.NewReaderSize(body, int(ahead)), body}, nil
}

func (shelf sourceShelf) Name() (name string, folder bool) {
	return path.Base(shelf.target), shelf.folder
}

func (shelf sourceShelf) Manifest() (Manifest, error) { return manifestOf(shelf) }

func (shelf sourceShelf) Walk(visit func(File) error) error {
	if !shelf.folder {
		file, err := shelf.Stat(path.Base(shelf.target))
		if err != nil {
			return err
		}

		return visit(file)
	}
	var walk func(dir string) error
	walk = func(dir string) error {
		entries, err := shelf.source.List(path.Join(shelf.target, dir))
		if err != nil {
			return err
		}
		for _, entry := range entries {
			if strings.HasPrefix(entry.Name, ".") {
				continue
			}
			file := path.Join(dir, entry.Name)
			if entry.Dir {
				err = walk(file)
			} else {
				err = visit(File{Path: file, Size: entry.Size})
			}
			if err != nil {
				return err
			}
		}

		return nil
	}

	return walk("")
}

// Sums — LES EMPREINTES DÉJÀ CALCULÉES, retenues tant que la taille et la date du fichier ne changent pas. UN FICHIER SE
// HACHE EN PARTANT : lu d'un bout à l'autre pour l'envoyer, il n'est pas relu pour le vérifier, et rien ne s'attend avant le
// premier octet — hacher d'avance un jeu de 100 Go prendrait des minutes, sur un disque dur bien davantage. Seul un fichier
// repris en route se relit. En mémoire : perdues, elles se recalculent. La valeur zéro sert.
type Sums struct {
	mu    sync.Mutex
	known map[string]string
}

// sumsKept — au-delà, on repart de rien : la mémoire d'un kernel n'est pas un index de la bibliothèque.
const sumsKept = 50_000

func sumKey(shelf Shelf, file File) string {
	return fmt.Sprintf("%s|%d|%d", shelf.Key(file.Path), file.Size, file.Modified)
}

func (sums *Sums) read(key string) string {
	sums.mu.Lock()
	defer sums.mu.Unlock()

	return sums.known[key]
}

func (sums *Sums) keep(key, sum string) {
	sums.mu.Lock()
	defer sums.mu.Unlock()
	if sums.known == nil || len(sums.known) >= sumsKept {
		sums.known = map[string]string{}
	}
	sums.known[key] = sum
}

// Of — l'empreinte d'un fichier : celle qu'on a, sinon calculée en le lisant.
func (sums *Sums) Of(ctx context.Context, shelf Shelf, file File) (string, error) {
	key := sumKey(shelf, file)
	if sum := sums.read(key); sum != "" {
		return sum, nil
	}
	body, err := shelf.Open(file.Path, 0)
	if err != nil {
		return "", err
	}
	defer body.Close()
	digest := sha256.New()
	if _, err := io.Copy(digest, &watched{ctx: ctx, body: body}); err != nil {
		return "", err
	}
	sum := hex.EncodeToString(digest.Sum(nil))
	sums.keep(key, sum)

	return sum, nil
}

// watched — un contenu dont la lecture s'arrête avec la requête : l'empreinte d'un fichier de 60 Go ne se calcule pas pour
// un pair parti.
type watched struct {
	ctx  context.Context
	body io.Reader
}

func (reader *watched) Read(into []byte) (int, error) {
	if err := reader.ctx.Err(); err != nil {
		return 0, err
	}

	return reader.body.Read(into)
}

// smallFile — un petit fichier se hache avant de partir : son empreinte voyage avec lui, sans une seconde demande. Un jeu
// PC en a des milliers.
const smallFile = 4 << 20

// Serve — un fichier du jeu, entier ou repris (`Range`), son empreinte dans SumHeader quand elle est connue. `file` vient de
// Shelf.Stat.
func (sums *Sums) Serve(w http.ResponseWriter, r *http.Request, shelf Shelf, file File) error {
	key := sumKey(shelf, file)
	sum := sums.read(key)
	if sum == "" && file.Size <= smallFile {
		computed, err := sums.Of(r.Context(), shelf, file)
		if err != nil {
			return err
		}
		sum = computed
	}
	content := readingOf(shelf, file)
	defer content.close()
	if sum == "" {
		content.digest, content.whole = sha256.New(), func(sum string) { sums.keep(key, sum) }
	}
	// Ouvrir avant de répondre : un fichier illisible est un refus, pas un corps vide.
	if err := content.seekBody(); err != nil {
		return err
	}
	if sum != "" {
		w.Header().Set(SumHeader, sum)
	}
	serve(w, r, file, content)

	return nil
}

// serve — un fichier, entier ou repris où l'autre le demande (`Range`).
func serve(w http.ResponseWriter, r *http.Request, file File, content io.ReadSeeker) {
	// `ETag` : une reprise (`If-Range`) d'un fichier changé depuis repart du début.
	w.Header().Set("ETag", Tag(file))
	w.Header().Set("Content-Type", "application/octet-stream")
	modified := time.Time{}
	if file.Modified > 0 {
		modified = time.Unix(file.Modified, 0)
	}
	http.ServeContent(w, r, "", modified, content)
}

// Tag — l'`ETag` d'un fichier, tel qu'une reprise le redonne (`If-Range`) : sa taille et sa date.
func Tag(file File) string { return fmt.Sprintf(`"%x-%x"`, file.Size, file.Modified) }

// reading — un contenu qu'http.ServeContent parcourt : sa taille est connue d'avance, il s'ouvre où la lecture commence, et
// il se hache quand il est lu d'un bout à l'autre.
type reading struct {
	open func(offset int64) (io.ReadCloser, error)
	size int64
	// offset — où lit la prochaine lecture ; `at`, où en est `body`.
	offset, at int64
	body       io.ReadCloser
	digest     hash.Hash
	hashed     int64
	whole      func(sum string)
}

func readingOf(shelf Shelf, file File) *reading {
	return &reading{open: func(offset int64) (io.ReadCloser, error) { return shelf.Open(file.Path, offset) }, size: file.Size}
}

func (content *reading) close() {
	if content.body != nil {
		content.body.Close()
		content.body = nil
	}
}

func (content *reading) Seek(offset int64, whence int) (int64, error) {
	switch whence {
	case io.SeekCurrent:
		offset += content.offset
	case io.SeekEnd:
		offset += content.size
	}
	if offset < 0 {
		return 0, errors.New("negative position")
	}
	content.offset = offset

	return offset, nil
}

// seekBody — le contenu ouvert à `offset`, et rouvert quand la lecture change de place.
func (content *reading) seekBody() error {
	if content.body != nil && content.at == content.offset {
		return nil
	}
	content.close()
	body, err := content.open(content.offset)
	if err != nil {
		return err
	}
	content.body, content.at = body, content.offset

	return nil
}

func (content *reading) Read(into []byte) (int, error) {
	if content.offset >= content.size {
		return 0, io.EOF
	}
	if err := content.seekBody(); err != nil {
		return 0, err
	}
	read, err := content.body.Read(into)
	if content.digest != nil && content.hashed == content.offset {
		content.digest.Write(into[:read])
		content.hashed += int64(read)
		if content.hashed == content.size && content.whole != nil {
			content.whole(hex.EncodeToString(content.digest.Sum(nil)))
			content.whole = nil
		}
	}
	content.offset += int64(read)
	content.at += int64(read)

	return read, err
}
