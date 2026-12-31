// Package foldersize — CE QUE PÈSE UN DOSSIER, SANS FAIRE ATTENDRE UNE PAGE (`#1064`).
//
// Un jeu PS5 ou PC déballé a des dizaines de milliers de fichiers : les additionner prend des minutes sur un disque dur ou
// une carte SD. Une liste prend donc la taille connue d'un dossier. Celui qu'on n'a jamais pesé, ou dont la date a changé, se
// pèse à côté, un dossier à la fois. La liste l'attend une seconde au plus : un jeu qu'on vient d'ajouter y est avec sa taille.
// Passé ce délai elle part avec ce qu'on sait, et `weighed` le dit quand les tailles d'une console sont là.
//
// ELLES SE GARDENT DANS UN FICHIER (Open) : un redémarrage ne relit pas tous les disques.
package foldersize

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"gameflex/storage/lastknown"
)

// Folder — un dossier, et sa date quand on l'a vu : une autre que celle de sa dernière pesée, et il se pèse de nouveau.
type Folder struct {
	Path  string
	Stamp time.Time
}

// weight — ce qu'un dossier pesait, à quelle date.
type weight struct {
	At    time.Time `json:"at"`
	Bytes int64     `json:"bytes"`
}

// job — un dossier à peser.
type job struct {
	consoleID string
	folder    Folder
	weigh     func(dir string) int64
	done      chan struct{}
}

// Book — les tailles connues d'une machine. Sa valeur zéro sert déjà, sans fichier.
type Book struct {
	mu      sync.Mutex
	file    string
	weighed func(consoleID string)
	known   map[string]weight
	// jobs — celui qui se pèse, puis ceux qui attendent ; asked les retrouve. since : quand la première s'est mise à attendre,
	// d'où se compte la patience de toutes les listes.
	jobs  []*job
	asked map[string]*job
	since time.Time
	// saving — le fichier s'écrit une fois à la fois.
	saving sync.Mutex
}

// Open — les tailles gardées dans `file`, qui s'y écrivent dès lors ; `weighed` est appelé hors de toute requête quand les
// tailles d'une console sont arrivées après qu'une liste est partie sans elles.
func (book *Book) Open(file string, weighed func(consoleID string)) {
	known := map[string]weight{}
	raw, err := os.ReadFile(file)
	if err == nil {
		err = json.Unmarshal(raw, &known)
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		slog.Warn("folder sizes unreadable: they are measured again", "file", file, "error", err)
		known = map[string]weight{}
	}
	book.mu.Lock()
	defer book.mu.Unlock()
	book.file, book.weighed, book.known = file, weighed, known
}

// Of — ce que pèsent ces dossiers d'une console, par leur chemin ; zéro pour celui qu'on n'a pas encore fini de peser.
// `weigh` pèse un dossier (Tree pour un jeu).
func (book *Book) Of(consoleID string, folders []Folder, weigh func(dir string) int64) map[string]int64 {
	if waiting, since := book.ask(consoleID, folders, weigh); len(waiting) > 0 {
		wait(waiting, lastknown.Patience-time.Since(since))
	}
	book.mu.Lock()
	defer book.mu.Unlock()
	sizes := make(map[string]int64, len(folders))
	for _, folder := range folders {
		sizes[folder.Path] = book.known[folder.Path].Bytes
	}

	return sizes
}

// Again — ces dossiers ont pu changer sans changer de date (un fichier réécrit sur place) : ils se pèseront de nouveau.
func (book *Book) Again(paths ...string) {
	book.mu.Lock()
	defer book.mu.Unlock()
	for _, path := range paths {
		if last, known := book.known[path]; known {
			book.known[path] = weight{Bytes: last.Bytes}
		}
	}
}

// ask — met à peser ceux dont on ne sait pas la taille d'aujourd'hui ; rend les pesées à attendre, et depuis quand elles durent.
func (book *Book) ask(consoleID string, folders []Folder, weigh func(dir string) int64) ([]*job, time.Time) {
	book.mu.Lock()
	defer book.mu.Unlock()
	waiting := []*job{}
	for _, folder := range folders {
		if last, known := book.known[folder.Path]; known && last.At.Equal(folder.Stamp) {
			continue
		}
		one := book.asked[folder.Path]
		if one == nil {
			one = &job{consoleID: consoleID, folder: folder, weigh: weigh, done: make(chan struct{})}
			if book.asked == nil {
				book.asked = map[string]*job{}
			}
			book.asked[folder.Path] = one
			book.jobs = append(book.jobs, one)
			if len(book.jobs) == 1 {
				book.since = time.Now()
				go book.run()
			}
		}
		waiting = append(waiting, one)
	}

	return waiting, book.since
}

func wait(waiting []*job, patience time.Duration) {
	late := time.NewTimer(patience)
	defer late.Stop()
	for _, one := range waiting {
		select {
		case <-one.done:
		case <-late.C:
			return
		}
	}
}

// run — pèse tant qu'il y a quelque chose à peser, puis s'arrête.
func (book *Book) run() {
	for {
		book.mu.Lock()
		one := book.jobs[0]
		book.mu.Unlock()

		bytes := one.weigh(one.folder.Path)

		book.mu.Lock()
		if book.known == nil {
			book.known = map[string]weight{}
		}
		book.known[one.folder.Path] = weight{At: one.folder.Stamp, Bytes: bytes}
		delete(book.asked, one.folder.Path)
		book.jobs = book.jobs[1:]
		left := len(book.jobs)
		tell := book.weighed
		if time.Since(book.since) <= lastknown.Patience || book.weighsStillLocked(one.consoleID) {
			tell = nil
		}
		book.mu.Unlock()
		close(one.done)
		if tell != nil {
			// À part : qui relit sa liste a peut-être d'autres dossiers à peser.
			go tell(one.consoleID)
		}
		if left == 0 {
			book.save()

			return
		}
	}
}

func (book *Book) weighsStillLocked(consoleID string) bool {
	for _, one := range book.jobs {
		if one.consoleID == consoleID {
			return true
		}
	}

	return false
}

// save — les tailles dans leur fichier, sans celles des dossiers partis ; celles d'un disque débranché restent.
func (book *Book) save() {
	book.saving.Lock()
	defer book.saving.Unlock()
	book.mu.Lock()
	file := book.file
	kept := make(map[string]weight, len(book.known))
	for path, last := range book.known {
		kept[path] = last
	}
	book.mu.Unlock()
	if file == "" {
		return
	}
	for path := range kept {
		if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if _, err := os.Stat(filepath.Dir(path)); err == nil {
			delete(kept, path)
			book.mu.Lock()
			delete(book.known, path)
			book.mu.Unlock()
		}
	}
	raw, err := json.Marshal(kept)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(file), 0o755)
	}
	if err == nil {
		err = os.WriteFile(file+".part", raw, 0o644)
	}
	if err == nil {
		err = os.Rename(file+".part", file)
	}
	if err != nil {
		slog.Warn("folder sizes not kept: they are measured again at the next start", "file", file, "error", err)
	}
}

// Tree — le poids d'un dossier et de tout ce qu'il contient, sans les entrées cachées. Un sous-dossier illisible compte pour
// zéro : une taille approchée se montre, un jeu absent de la liste ne se joue pas.
func Tree(dir string) int64 {
	var total int64
	_ = filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return nil //nolint:nilerr
		}
		if strings.HasPrefix(entry.Name(), ".") && path != dir {
			if entry.IsDir() {
				return fs.SkipDir
			}

			return nil
		}
		if entry.IsDir() {
			return nil
		}
		if info, err := entry.Info(); err == nil {
			total += info.Size()
		}

		return nil
	})

	return total
}
