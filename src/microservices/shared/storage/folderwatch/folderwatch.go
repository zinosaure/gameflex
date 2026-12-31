// Package folderwatch — LE SYSTÈME PRÉVIENT QUAND ON POSE UN FICHIER DANS LA BIBLIOTHÈQUE (chantier 111, `#1038` ; le
// porteur, 2026-12-28 : « tout me convient »). Un jeu copié à la main attendait « Tout rescanner ». Linux, celui d'un
// serveur, d'un PC et d'un téléphone, sait prévenir qui regarde un dossier (inotify) : rien ne se relit à l'horloge.
//
// UNE SECTION DE LA BIBLIOTHÈQUE (`roms`, `bios`, `cores`, `patches`) range ses entrées sous leur console,
// `<section>/<console>/<entrée>` : un fichier, ou un dossier. On regarde la section, chaque console, et chaque entrée qui est
// un dossier. Un dossier qui arrive se regarde en entier, le temps de sa copie.
//
// UNE ENTRÉE N'EST ANNONCÉE QU'UNE FOIS POSÉE : aucun de ses fichiers n'est encore ouvert en écriture, et plus rien n'a
// bougé depuis deux secondes. Celle qui arrive n'est pas listée d'ici là (Arriving) : un jeu à moitié copié ne se lance pas,
// ceux qui sont déjà arrivés se montrent sans l'attendre.
//
// CE QU'IL NE VOIT PAS : ce qu'une AUTRE machine écrit sur un partage réseau monté ici (NFS, SMB). « Tout rescanner » reste
// pour cela.
package folderwatch

import (
	"encoding/binary"
	"errors"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Le silence qui dit qu'une entrée est posée, et l'écart entre deux annonces ; puis celui d'une entrée dont un fichier n'a pas
// été refermé : une copie qui attend le disque ou le réseau, et le recours si l'on a manqué sa fermeture.
const (
	quietAfter   = 2 * time.Second
	stalledAfter = time.Minute
)

// watched — une entrée créée, retirée, déplacée, écrite, refermée après écriture.
const watched = syscall.IN_CREATE | syscall.IN_DELETE | syscall.IN_MOVED_FROM | syscall.IN_MOVED_TO |
	syscall.IN_MODIFY | syscall.IN_CLOSE_WRITE | syscall.IN_ONLYDIR

// Watcher — les sections suivies d'une machine : celles de sa bibliothèque, et celles de chacun de ses disques.
type Watcher struct {
	posed Posed
	// handle — celui d'inotify : `file.Fd()` le rendrait bloquant, et Close n'arrêterait plus la lecture.
	handle         int
	file           *os.File
	wake           chan struct{}
	quiet, stalled time.Duration

	mu       sync.Mutex
	closed   bool
	folders  map[int]folder  // chaque surveillance, son dossier
	handles  map[string]int  // chaque dossier, sa surveillance
	sections map[string]bool // les sections suivies
	arrivals map[string]*arrival
	ready    map[string]map[string]map[string]bool // ce qui est posé, à annoncer : section, console, entrées
	full     bool                                  // la limite de surveillances du système, dite une fois
}

// Posed — ce qui vient d'être posé, retiré ou renommé dans une section (son chemin) : par console, le nom de ses entrées ; un
// nom vide, c'est la console entière. Appelé hors de toute requête, un appel à la fois.
type Posed func(section string, entries map[string][]string)

type folder struct{ section, path string }

// arrival — une entrée qui bouge : quand, et ses fichiers encore ouverts en écriture. `fresh` : elle n'était pas là avant.
type arrival struct {
	section, consoleID string
	last               time.Time
	writing            map[string]bool
	fresh              bool
}

// watchers — celui de cette machine (un seul en service ; les essais en ont d'autres) : les parcours lui demandent ce qui
// arrive encore, sans avoir à le connaître.
var watchers sync.Map

// Arriving — cette entrée (`<section>/<console>/<entrée>`) est-elle encore en train d'arriver ?
func Arriving(path string) (arriving bool) {
	watchers.Range(func(key, _ any) bool {
		watcher := key.(*Watcher)
		watcher.mu.Lock()
		found := watcher.arrivals[path]
		arriving = found != nil && found.fresh
		watcher.mu.Unlock()

		return !arriving
	})

	return arriving
}

// Start — un Watcher qui annonce à `posed`.
func Start(posed Posed) (*Watcher, error) {
	return start(posed, quietAfter, stalledAfter)
}

func start(posed Posed, quiet, stalled time.Duration) (*Watcher, error) {
	handle, err := syscall.InotifyInit1(syscall.IN_CLOEXEC | syscall.IN_NONBLOCK)
	if err != nil {
		return nil, err
	}
	watcher := &Watcher{
		posed: posed, handle: handle, file: os.NewFile(uintptr(handle), "inotify"), wake: make(chan struct{}, 1),
		quiet: quiet, stalled: stalled,
		folders: map[int]folder{}, handles: map[string]int{}, sections: map[string]bool{},
		arrivals: map[string]*arrival{}, ready: map[string]map[string]map[string]bool{},
	}
	watchers.Store(watcher, true)
	events := make(chan []event)
	go watcher.read(events)
	go watcher.run(events)
	go watcher.announce()

	return watcher, nil
}

// Close arrête tout.
func (watcher *Watcher) Close() {
	watchers.Delete(watcher)
	watcher.mu.Lock()
	defer watcher.mu.Unlock()
	watcher.closed = true
	_ = watcher.file.Close()
}

// Follow suit ces sections, celles qui sont là et ne le sont pas déjà : un disque rebranché l'est de nouveau. À appeler sans
// compter : une section suivie ne coûte rien.
func (watcher *Watcher) Follow(sections ...string) {
	for _, section := range sections {
		section = filepath.Clean(section)
		watcher.mu.Lock()
		known := watcher.sections[section]
		watcher.mu.Unlock()
		if known || !watcher.add(section, section) {
			continue
		}
		watcher.mu.Lock()
		watcher.sections[section] = true
		watcher.mu.Unlock()
		go watcher.followConsoles(section, subfolders(section)...)
	}
}

// followConsoles — ces consoles d'une section, puis leurs entrées qui sont des dossiers : si le système limite les
// surveillances, ce sont elles qui manquent, jamais une console.
func (watcher *Watcher) followConsoles(section string, consoleIDs ...string) {
	for _, consoleID := range consoleIDs {
		watcher.add(section, filepath.Join(section, consoleID))
	}
	for _, consoleID := range consoleIDs {
		for _, name := range subfolders(filepath.Join(section, consoleID)) {
			watcher.add(section, filepath.Join(section, consoleID, name))
		}
	}
}

// followTree — un dossier qui arrive, et tout ce qu'il a déjà : regardé avant d'être lu, rien ne lui échappe.
func (watcher *Watcher) followTree(section, path string) {
	watcher.add(section, path)
	for _, name := range subfolders(path) {
		watcher.followTree(section, filepath.Join(path, name))
	}
}

func (watcher *Watcher) add(section, path string) bool {
	watcher.mu.Lock()
	defer watcher.mu.Unlock()
	if _, known := watcher.handles[path]; known || watcher.closed {
		return known
	}
	handle, err := syscall.InotifyAddWatch(watcher.handle, path, watched)
	if errors.Is(err, syscall.ENOSPC) && !watcher.full {
		watcher.full = true
		slog.Warn("too many folders to watch: raise fs.inotify.max_user_watches, or rescan after copying files", "path", path)
	}
	if err != nil {
		return false
	}
	watcher.folders[handle] = folder{section: section, path: path}
	watcher.handles[path] = handle

	return true
}

// leave — ce dossier est parti (retiré, déplacé), avec ce qu'il contient ; `keep` : lui reste, seul son contenu part.
func (watcher *Watcher) leave(path string, keep bool) {
	watcher.mu.Lock()
	defer watcher.mu.Unlock()
	for known, handle := range watcher.handles {
		if watcher.closed {
			return
		}
		if (known == path && !keep) || strings.HasPrefix(known, path+string(filepath.Separator)) {
			_, _ = syscall.InotifyRmWatch(watcher.handle, uint32(handle))
			delete(watcher.handles, known)
			delete(watcher.folders, handle)
		}
	}
}

// subfolders — les dossiers d'un dossier, sans les cachés (un fichier de travail, la corbeille d'un partage).
func subfolders(path string) []string {
	entries, _ := os.ReadDir(path)
	names := []string{}
	for _, entry := range entries {
		if entry.IsDir() && !strings.HasPrefix(entry.Name(), ".") {
			names = append(names, entry.Name())
		}
	}

	return names
}

type event struct {
	handle int
	mask   uint32
	name   string
}

func (watcher *Watcher) read(events chan<- []event) {
	defer close(events)
	buffer := make([]byte, 64<<10)
	for {
		size, err := watcher.file.Read(buffer)
		if err != nil {
			return
		}
		batch := []event{}
		for rest := buffer[:size]; len(rest) >= syscall.SizeofInotifyEvent; {
			length := int(binary.NativeEndian.Uint32(rest[12:]))
			end := syscall.SizeofInotifyEvent + length
			if end > len(rest) {
				break
			}
			batch = append(batch, event{
				handle: int(int32(binary.NativeEndian.Uint32(rest))), mask: binary.NativeEndian.Uint32(rest[4:]),
				name: strings.TrimRight(string(rest[syscall.SizeofInotifyEvent:end]), "\x00"),
			})
			rest = rest[end:]
		}
		events <- batch
	}
}

func (watcher *Watcher) run(events <-chan []event) {
	defer close(watcher.wake)
	timer := time.NewTimer(time.Hour)
	defer timer.Stop()
	for {
		select {
		case batch, open := <-events:
			if !open {
				return
			}
			for _, one := range batch {
				watcher.take(one)
			}
		case <-timer.C:
		}
		if next := watcher.settle(time.Now()); !next.IsZero() {
			timer.Reset(time.Until(next))
		}
	}
}

// take — un évènement : l'entrée qu'il touche se marque, un dossier qui arrive se suit, un dossier qui part s'oublie.
func (watcher *Watcher) take(one event) {
	if one.mask&syscall.IN_Q_OVERFLOW != 0 {
		watcher.restart()

		return
	}
	watcher.mu.Lock()
	where, known := watcher.folders[one.handle]
	if known && one.mask&syscall.IN_IGNORED != 0 {
		// Le dossier n'est plus là : effacé, ou son disque débranché.
		delete(watcher.folders, one.handle)
		delete(watcher.handles, where.path)
		delete(watcher.sections, where.path)
	}
	watcher.mu.Unlock()
	if !known || one.name == "" {
		return
	}
	path := filepath.Join(where.path, one.name)
	inside := strings.SplitN(path[len(where.section)+1:], string(filepath.Separator), 3)
	isDir := one.mask&syscall.IN_ISDIR != 0
	came, gone := one.mask&(syscall.IN_CREATE|syscall.IN_MOVED_TO) != 0, one.mask&(syscall.IN_DELETE|syscall.IN_MOVED_FROM) != 0
	for _, name := range inside[:min(len(inside), 2)] {
		if strings.HasPrefix(name, ".") {
			return
		}
	}
	if len(inside) == 1 {
		// UN DOSSIER DE CONSOLE : ses jeux arrivent, ou partent, avec lui.
		if isDir && came {
			watcher.followConsoles(where.section, inside[0])
		}
		if isDir && gone {
			watcher.leave(path, false)
		}
		if isDir {
			watcher.touch(path, where.section, inside[0])
		}

		return
	}
	entry := filepath.Join(where.section, inside[0], inside[1])
	watcher.touch(entry, where.section, inside[0])
	watcher.mu.Lock()
	moving := watcher.arrivals[entry]
	if path == entry && one.mask&syscall.IN_CREATE != 0 {
		moving.fresh = true
	}
	switch {
	case isDir:
	// Le premier fichier d'un dossier est créé avant qu'on regarde ce dossier : ce qui s'y écrit le dit ouvert aussi.
	case one.mask&syscall.IN_CREATE != 0 && opened(path), one.mask&syscall.IN_MODIFY != 0:
		moving.writing[path] = true
	case one.mask&syscall.IN_CLOSE_WRITE != 0 || gone:
		delete(moving.writing, path)
	}
	watcher.mu.Unlock()
	if isDir && came {
		watcher.followTree(where.section, path)
		// Le silence se compte du moment où l'on regarde : sur un disque lent, l'atteindre a pris plus longtemps que lui, et le jeu
		// passait pour posé au milieu de sa copie (`#1064`).
		watcher.touch(entry, where.section, inside[0])
	}
	if isDir && gone {
		watcher.leave(path, false)
	}
}

// opened — un fichier qui vient d'être créé est ouvert en écriture, sauf un lien : il est entier d'emblée.
func opened(path string) bool {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	stat, ok := info.Sys().(*syscall.Stat_t)

	return !ok || stat.Nlink == 1
}

func (watcher *Watcher) touch(path, section, consoleID string) {
	watcher.mu.Lock()
	defer watcher.mu.Unlock()
	if watcher.arrivals[path] == nil {
		watcher.arrivals[path] = &arrival{section: section, consoleID: consoleID, writing: map[string]bool{}}
	}
	watcher.arrivals[path].last = time.Now()
}

// settle — les entrées posées s'annoncent ; rend quand regarder les autres (zéro : aucune n'attend).
func (watcher *Watcher) settle(now time.Time) (next time.Time) {
	posed := []string{}
	watcher.mu.Lock()
	for path, moving := range watcher.arrivals {
		due := moving.last.Add(watcher.quiet)
		if len(moving.writing) > 0 {
			due = moving.last.Add(watcher.stalled)
		}
		if due.After(now) {
			if next.IsZero() || due.Before(next) {
				next = due
			}

			continue
		}
		delete(watcher.arrivals, path)
		if path == filepath.Join(moving.section, moving.consoleID) {
			watcher.announceLocked(moving.section, moving.consoleID, "")

			continue
		}
		watcher.announceLocked(moving.section, moving.consoleID, filepath.Base(path))
		posed = append(posed, path)
	}
	watcher.mu.Unlock()
	// D'un dossier posé, on ne garde que lui : les siens ne se regardaient que le temps de la copie.
	for _, path := range posed {
		watcher.leave(path, true)
	}

	return next
}

func (watcher *Watcher) announceLocked(section, consoleID, name string) {
	if watcher.ready[section] == nil {
		watcher.ready[section] = map[string]map[string]bool{}
	}
	if watcher.ready[section][consoleID] == nil {
		watcher.ready[section][consoleID] = map[string]bool{}
	}
	watcher.ready[section][consoleID][name] = true
	select {
	case watcher.wake <- struct{}{}:
	default:
	}
}

// announce — à part de la lecture : une bibliothèque qui se relit ne retient pas les évènements suivants. Une copie de dix
// mille petits jeux s'annonce au plus une fois toutes les deux secondes.
func (watcher *Watcher) announce() {
	for range watcher.wake {
		watcher.mu.Lock()
		ready := watcher.ready
		watcher.ready = map[string]map[string]map[string]bool{}
		watcher.mu.Unlock()
		for section, found := range ready {
			entries := make(map[string][]string, len(found))
			for consoleID, names := range found {
				entries[consoleID] = slices.Sorted(maps.Keys(names))
			}
			watcher.posed(section, entries)
		}
		time.Sleep(watcher.quiet)
	}
}

// restart — trop d'évènements d'un coup, le système en a perdu : tout se regarde de nouveau, et chaque console s'annonce.
func (watcher *Watcher) restart() {
	watcher.mu.Lock()
	watcher.arrivals = map[string]*arrival{}
	sections := make([]string, 0, len(watcher.sections))
	for section := range watcher.sections {
		sections = append(sections, section)
	}
	watcher.mu.Unlock()
	for _, section := range sections {
		consoleIDs := subfolders(section)
		watcher.followConsoles(section, consoleIDs...)
		for _, consoleID := range consoleIDs {
			watcher.touch(filepath.Join(section, consoleID), section, consoleID)
		}
	}
}
