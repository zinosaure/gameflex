package resources

import (
	"errors"
	"io"
	"net/http"
	"os"
	"path"
	"strconv"
	"time"

	"gameflex/storage"
	"gameflex/storage/gamecopy"
)

// SERVIR UN ÉLÉMENT DEPUIS SES SOURCES (repris de gameflex-federation, api/disks.go). Un jeu, un BIOS, un cœur, un paquet
// ou un correctif qu'aucune bibliothèque d'ici n'a passe par les copies de l'élément, de la meilleure à la moins bonne
// (rank.go) : `?source=<id>` en tête si l'appareil en a choisi une. La première qui répond sert ; une source qui ne
// s'ouvre pas est marquée indisponible et la suivante prend le relais ; chaque transfert réussi donne son débit à la
// mesure de sa source. Un transfert déjà commencé ne peut plus changer de source : ses en-têtes sont partis.

// PreferredSource — la source qu'un appareil a choisie (`?source=`), 0 sinon.
func PreferredSource(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.URL.Query().Get("source"), 10, 64)

	return id
}

// LocatorPath — le fichier d'une copie : son emplacement dans la source.
func LocatorPath(copy Copy) string { return copy.Where.Path }

// Serve — sert l'élément depuis la première de ses copies qui répond ; faux s'il n'en a aucune (l'appelant répond
// « introuvable » à sa façon). `file` rend le chemin du fichier à servir dans la source ; `fail` écrit une erreur au
// format de l'appelant quand aucune copie n'a pu servir. Un fichier se reprend (`Range`), un dossier part en archive
// (gamecopy.Download).
func (c *Catalog) Serve(w http.ResponseWriter, r *http.Request, copies []Copy, file func(Copy) string, fail func(status int, code, message string)) bool {
	if len(copies) == 0 {
		return false
	}
	var lastErr error
	for _, copy := range copies {
		target := file(copy)
		if target == "" {
			continue
		}
		w.Header().Set("X-GameFlex-Source", strconv.FormatInt(copy.Source, 10))
		if r.Method == http.MethodHead {
			announce(w, copy, target)

			return true
		}
		if lastErr = c.send(w, r, copy, target); lastErr == nil {
			return true
		}
		c.Failed(copy.Source, lastErr)
	}
	w.Header().Del("X-GameFlex-Source")
	message := "no source could serve it"
	if lastErr != nil {
		message += ": " + lastErr.Error()
	}
	fail(http.StatusBadGateway, "resource_unavailable", message)

	return true
}

// announce — ce qu'on dit d'une copie sans la joindre (HEAD) : son nom, et sa taille d'après la dernière lecture de sa source.
func announce(w http.ResponseWriter, copy Copy, target string) {
	name := path.Base(target)
	if copy.folder(target) {
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", gamecopy.Attached(name+".zip"))

		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", gamecopy.Attached(name))
	if copy.Where.Size > 0 && copy.Where.Android == "" {
		w.Header().Set("Content-Length", strconv.FormatInt(copy.Where.Size, 10))
	}
}

// folder — `target`, le dossier de cette copie, et non un de ses fichiers.
func (copy Copy) folder(target string) bool { return copy.Where.Dir && target == copy.Where.Path }

func (c *Catalog) send(w http.ResponseWriter, r *http.Request, copy Copy, target string) error {
	source, err := copy.Open()
	if err != nil {
		return err
	}
	shelf, err := c.lent(source, copy, target)
	if err != nil {
		return err
	}

	return gamecopy.Download(w, r, shelf)
}

// lent — `target`, chez la source ouverte de cette copie : prêt à partir, son transfert mesuré.
func (c *Catalog) lent(source storage.Source, copy Copy, target string) (measuredShelf, error) {
	shelf, err := gamecopy.FromSource(source, target, copy.folder(target), "res:"+strconv.FormatInt(copy.Source, 10))

	return measuredShelf{Shelf: shelf, catalog: c, source: copy.Source}, err
}

// Shelf — UN JEU D'UNE RESSOURCE, FICHIER PAR FICHIER (gamecopy, `#998`) : la première de ses copies qui répond, celle de la
// source `preferred` d'abord ; `only` : celle-là seule (l'import depuis une ressource précise). os.ErrNotExist quand aucune ne
// le porte.
func (c *Catalog) Shelf(consoleID, key string, preferred int64, only bool) (gamecopy.Shelf, error) {
	err := os.ErrNotExist
	for _, copy := range c.Candidates("roms", consoleID, key, preferred) {
		if only && copy.Source != preferred {
			continue
		}
		shelf, opening := c.shelfOf(copy)
		if opening == nil {
			return shelf, nil
		}
		c.Failed(copy.Source, opening)
		err = opening
	}

	return nil, err
}

// answeredLately — une source entendue depuis moins longtemps se passe d'essai : une copie demande ses fichiers un par un.
const answeredLately = time.Minute

// shelfOf — cette copie du jeu, si sa source répond : l'ouvrir ne la joint pas toujours (WebDAV, kDrive et FTP ne se
// connectent qu'à la première demande), et la suivante ne prendrait pas le relais.
func (c *Catalog) shelfOf(copy Copy) (gamecopy.Shelf, error) {
	source, err := copy.Open()
	if err != nil {
		return nil, err
	}
	shelf, err := c.lent(source, copy, copy.Where.Path)
	if err != nil {
		return nil, err
	}
	if c.answering(copy.Source) {
		return shelf, nil
	}
	if copy.Where.Dir {
		_, err = source.List(copy.Where.Path)
	} else {
		_, err = shelf.Shelf.Stat(path.Base(copy.Where.Path))
	}
	if err != nil {
		return nil, err
	}
	c.answers(copy.Source)

	return shelf, nil
}

func (c *Catalog) answering(source int64) bool {
	c.mu.Lock()
	defer c.mu.Unlock()

	return time.Since(c.heard[source]) < answeredLately
}

func (c *Catalog) answers(source int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.heard[source] = time.Now()
}

// measuredShelf — CE QUE LA COPIE D'UN JEU APPREND DE SA SOURCE, comme tout transfert : le débit d'un gros fichier (Served),
// une demande ou une lecture qui casse (Failed) : la suivante prend alors le relais. Pas de mesure à chaque petit fichier : le
// catalogue se réécrit à chacune, et un jeu en a des milliers.
type measuredShelf struct {
	gamecopy.Shelf
	catalog *Catalog
	source  int64
}

// note — ce que la source vient de répondre ; un fichier qui n'existe pas n'est pas une panne.
func (shelf measuredShelf) note(err error) error {
	if err == nil {
		shelf.catalog.answers(shelf.source)
	} else if !errors.Is(err, os.ErrNotExist) {
		shelf.catalog.Failed(shelf.source, err)
	}

	return err
}

func (shelf measuredShelf) Manifest() (gamecopy.Manifest, error) {
	manifest, err := shelf.Shelf.Manifest()

	return manifest, shelf.note(err)
}

func (shelf measuredShelf) Stat(file string) (gamecopy.File, error) {
	found, err := shelf.Shelf.Stat(file)

	return found, shelf.note(err)
}

func (shelf measuredShelf) Open(file string, offset int64) (io.ReadCloser, error) {
	body, err := shelf.Shelf.Open(file, offset)
	if shelf.note(err) != nil {
		return nil, err
	}

	return &measured{ReadCloser: body, shelf: shelf, started: time.Now()}, nil
}

type measured struct {
	io.ReadCloser
	shelf   measuredShelf
	started time.Time
	read    int64
	failed  error
}

func (body *measured) Read(into []byte) (int, error) {
	read, err := body.ReadCloser.Read(into)
	body.read += int64(read)
	if err != nil && !errors.Is(err, io.EOF) {
		body.failed = err
	}

	return read, err
}

func (body *measured) Close() error {
	if body.failed != nil {
		_ = body.shelf.note(body.failed)
	} else if body.read >= bigItem {
		body.shelf.catalog.Served(body.shelf.source, body.read, time.Since(body.started))
	}

	return body.ReadCloser.Close()
}
