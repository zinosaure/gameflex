// Package lastknown — CE QU'ON A LU D'UN DISQUE SE SERT TOUT DE SUITE, ET SE RELIT À CÔTÉ (`#1064`).
//
// Le 2026-12-28, un jeu de 64 Go se copiait sur un disque dur. Son dossier changeait : la première requête qui le voyait
// relisait tous les jeux du disque, sous un verrou, pendant que la copie l'occupait, et toutes les pages du serveur sont
// restées sur « Chargement… » le temps de la copie. Une lecture de quelques millisecondes prend des minutes sur un disque
// occupé, ou qui dort.
//
// UNE PAGE (Get) demande la relecture et l'attend, une seconde au plus : elle a donc le jeu qu'on vient de poser. Passé ce
// délai, elle a ce qu'on savait ; la relecture continue, et ce qu'elle trouve se dit aux pages ouvertes (`changed`). Tant que
// rien n'a jamais été lu, il n'y a rien à montrer : elle attend la première lecture.
//
// UN REDÉMARRAGE N'OUBLIE RIEN (Keep) : ce qu'on savait se garde dans un fichier, et la première lecture le vérifie en entier.
//
// QUI VIENT D'ÉCRIRE (Update) attend une lecture commencée après lui, jusqu'au bout.
package lastknown

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// Patience — ce qu'une page attend une relecture, compté depuis le début de celle-ci : la dixième page n'attend pas dix fois.
const Patience = time.Second

// Read — une lecture : `last`, ce qu'on savait (sa valeur zéro : rien) ; rend ce qui est, et si c'est autre chose. `current` :
// `last` a été lu depuis le démarrage, et si rien n'a bougé depuis, elle le rend tel quel ; faux, tout se relit.
type Read[T any] func(last T, current bool) (next T, changed bool)

// Value — ce qu'on sait d'un disque. Ce qu'il rend ne se modifie jamais : il se lit sans verrou.
type Value[T any] struct {
	read    Read[T]
	changed func(T)

	reading sync.Mutex // une lecture du disque à la fois
	file    string
	mu      sync.Mutex // jamais tenu pendant une lecture
	last    T
	// known — il y a quelque chose à montrer ; current — lu depuis le démarrage.
	known, current bool
	pass           *pass
}

// pass — la relecture que des pages attendent.
type pass struct {
	started time.Time
	done    chan struct{}
}

// New — `changed` (nil : personne) est appelé hors de toute requête, quand une relecture demandée par une page a trouvé autre
// chose que ce qui était montré.
func New[T any](read Read[T], changed func(T)) *Value[T] {
	return &Value[T]{read: read, changed: changed}
}

// Keep — ce qu'on sait se garde dans `file` (T s'écrit et se lit en JSON), et ce qu'il gardait est à montrer dès maintenant. À
// appeler avant tout le reste.
func (value *Value[T]) Keep(file string) {
	value.file = file
	raw, err := os.ReadFile(file)
	var last T
	if err == nil {
		err = json.Unmarshal(raw, &last)
	}
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			slog.Warn("what was known is unreadable: it is read again", "file", file, "error", err)
		}

		return
	}
	value.mu.Lock()
	defer value.mu.Unlock()
	value.last, value.known = last, true
}

// Known — de mémoire, sans rien lire ; faux tant que rien ne l'a été.
func (value *Value[T]) Known() (T, bool) {
	value.mu.Lock()
	defer value.mu.Unlock()

	return value.last, value.known
}

// Get — pour une page.
func (value *Value[T]) Get() T {
	value.mu.Lock()
	running, known := value.pass, value.known
	if running == nil {
		running = &pass{started: time.Now(), done: make(chan struct{})}
		value.pass = running
		go value.run(running, known)
	}
	value.mu.Unlock()

	if !known {
		<-running.done
	} else {
		late := time.NewTimer(Patience - time.Since(running.started))
		defer late.Stop()
		select {
		case <-running.done:
		case <-late.C:
		}
	}
	last, _ := value.Known()

	return last
}

// Update — pour qui vient d'écrire : cette lecture (nil : l'ordinaire), jusqu'au bout.
func (value *Value[T]) Update(read Read[T]) T {
	if read == nil {
		read = value.read
	}
	next, _ := value.reread(read)

	return next
}

func (value *Value[T]) run(running *pass, known bool) {
	next, changed := value.reread(value.read)
	value.mu.Lock()
	value.pass = nil
	value.mu.Unlock()
	close(running.done)
	// La première lecture n'apprend rien à la page qui l'a attendue, sauf si elle a eu le temps de renoncer.
	if changed && value.changed != nil && (known || time.Since(running.started) > Patience) {
		value.changed(next)
	}
}

func (value *Value[T]) reread(read Read[T]) (T, bool) {
	value.reading.Lock()
	defer value.reading.Unlock()
	value.mu.Lock()
	last, known, current := value.last, value.known, value.current
	value.mu.Unlock()
	next, changed := read(last, current)
	value.mu.Lock()
	value.last, value.known, value.current = next, true, true
	value.mu.Unlock()
	if value.file != "" && (changed || !known) {
		value.keep(next)
	}

	return next, changed
}

func (value *Value[T]) keep(last T) {
	raw, err := json.Marshal(last)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(value.file), 0o755)
	}
	if err == nil {
		err = os.WriteFile(value.file+".part", raw, 0o644)
	}
	if err == nil {
		err = os.Rename(value.file+".part", value.file)
	}
	if err != nil {
		slog.Warn("what is known is not kept: it is read again at the next start", "file", value.file, "error", err)
	}
}
