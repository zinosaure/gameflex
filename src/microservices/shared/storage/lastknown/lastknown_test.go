package lastknown

import (
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

// disk — un disque d'essai : ce qu'il porte, et la porte qui retient une lecture (nil : il répond aussitôt).
type disk struct {
	holds atomic.Int64
	gate  atomic.Pointer[chan struct{}]
	reads atomic.Int64
	// trusted — celles qui pouvaient se fier à la précédente.
	trusted atomic.Int64
}

func (disk *disk) read(last int64, current bool) (int64, bool) {
	disk.reads.Add(1)
	if current {
		disk.trusted.Add(1)
	}
	if gate := disk.gate.Load(); gate != nil {
		<-*gate
	}
	now := disk.holds.Load()

	return now, now != last
}

// busy — le disque ne répond plus, jusqu'à ce que la fonction rendue le libère.
func (disk *disk) busy() (free func()) {
	gate := make(chan struct{})
	disk.gate.Store(&gate)

	return func() {
		disk.gate.Store(nil)
		close(gate)
	}
}

func TestAPageHasWhatWasJustWritten(t *testing.T) {
	disk := &disk{}
	disk.holds.Store(1)
	value := New(disk.read, nil)
	if _, known := value.Known(); known {
		t.Fatal("rien n'a encore été lu")
	}
	if got := value.Get(); got != 1 {
		t.Fatalf("la première lecture : %d", got)
	}
	disk.holds.Store(2)
	if got := value.Get(); got != 2 {
		t.Fatalf("ce qui vient d'arriver n'y est pas : %d", got)
	}
}

// LE DÉFAUT DU 2026-12-28 : un disque occupé ne retient plus les pages, et ce que la relecture finit par trouver se dit.
func TestABusyDiskDoesNotHoldThePages(t *testing.T) {
	disk := &disk{}
	disk.holds.Store(1)
	told := make(chan int64, 4)
	value := New(disk.read, func(now int64) { told <- now })
	value.Get()
	free := disk.busy()
	disk.holds.Store(2)

	started := time.Now()
	answers := make(chan int64, 20)
	for range 20 {
		go func() { answers <- value.Get() }()
	}
	for range 20 {
		if got := <-answers; got != 1 {
			t.Fatalf("une page a eu %d, pas ce qu'on savait", got)
		}
	}
	if waited := time.Since(started); waited < Patience || waited > 2*Patience {
		t.Fatalf("vingt pages ont attendu %v", waited)
	}
	// La suivante n'attend plus du tout, et ne demande pas une lecture de plus.
	started = time.Now()
	if got := value.Get(); got != 1 || time.Since(started) > Patience/2 {
		t.Fatalf("la page d'après : %d en %v", got, time.Since(started))
	}
	if reads := disk.reads.Load(); reads != 2 {
		t.Fatalf("%d lectures du disque, 2 attendues", reads)
	}

	free()
	select {
	case now := <-told:
		if now != 2 {
			t.Fatalf("dit aux pages : %d", now)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("les pages parties sans elle n'ont pas été prévenues")
	}
	if got, _ := value.Known(); got != 2 {
		t.Fatalf("ce qu'on sait : %d", got)
	}
}

// Rien n'a encore été lu : une liste vide mentirait, la page attend.
func TestTheFirstReadIsWaitedFor(t *testing.T) {
	disk := &disk{}
	disk.holds.Store(7)
	free := disk.busy()
	value := New(disk.read, nil)
	answer := make(chan int64, 1)
	go func() { answer <- value.Get() }()
	select {
	case got := <-answer:
		t.Fatalf("une page servie avant toute lecture : %d", got)
	case <-time.After(Patience + Patience/4):
	}
	free()
	if got := <-answer; got != 7 {
		t.Fatalf("la première lecture : %d", got)
	}
}

// QUI VIENT D'ÉCRIRE a ce qu'il a écrit, même quand une relecture commencée avant lui est encore en route.
func TestTheOneWhoWroteWaitsForItsOwnRead(t *testing.T) {
	disk := &disk{}
	value := New(disk.read, nil)
	value.Get()
	free := disk.busy()
	go value.Get()
	for disk.reads.Load() < 2 {
		time.Sleep(time.Millisecond)
	}
	disk.holds.Store(3)
	answer := make(chan int64, 1)
	go func() { answer <- value.Update(nil) }()
	select {
	case got := <-answer:
		t.Fatalf("il n'a pas attendu : %d", got)
	case <-time.After(100 * time.Millisecond):
	}
	free()
	if got := <-answer; got != 3 {
		t.Fatalf("ce qu'il vient d'écrire n'y est pas : %d", got)
	}
	if reads := disk.reads.Load(); reads != 3 {
		t.Fatalf("%d lectures, 3 attendues : la sienne commence après lui", reads)
	}
}

// Rien n'a bougé : personne n'est prévenu, ni par la première lecture, que la page a attendue.
func TestNothingChangedIsNotTold(t *testing.T) {
	disk := &disk{}
	disk.holds.Store(1)
	told := make(chan int64, 4)
	value := New(disk.read, func(now int64) { told <- now })
	for range 3 {
		value.Get()
	}
	select {
	case now := <-told:
		t.Fatalf("prévenu pour rien : %d", now)
	case <-time.After(50 * time.Millisecond):
	}
}

// UN REDÉMARRAGE N'OUBLIE RIEN : sur un disque lent, la page a tout de suite ce qu'on savait avant ; la première lecture ne s'y fie
// pas, et ce qui a changé pendant l'arrêt se dit.
func TestWhatWasKnownOutlivesARestart(t *testing.T) {
	file := filepath.Join(t.TempDir(), "cache", "known.json")
	first := &disk{}
	first.holds.Store(5)
	before := New(first.read, nil)
	before.Keep(file)
	before.Get()

	second := &disk{}
	second.holds.Store(6)
	free := second.busy()
	told := make(chan int64, 1)
	after := New(second.read, func(now int64) { told <- now })
	after.Keep(file)
	since := time.Now()
	if got := after.Get(); got != 5 || time.Since(since) > 2*Patience {
		t.Fatalf("après le redémarrage : %d en %v", got, time.Since(since))
	}
	free()
	select {
	case now := <-told:
		if now != 6 || second.trusted.Load() != 0 {
			t.Fatalf("la première lecture : %d, %d fois fiée", now, second.trusted.Load())
		}
	case <-time.After(5 * time.Second):
		t.Fatal("ce qui a changé pendant l'arrêt ne s'est pas dit")
	}
	if after.Get(); second.trusted.Load() != 1 {
		t.Fatalf("la suivante doit se fier à la première : %d", second.trusted.Load())
	}

	// Illisible, il ne montre rien et se refait.
	if err := os.WriteFile(file, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	again := New(second.read, nil)
	again.Keep(file)
	if _, known := again.Known(); known {
		t.Fatal("un fichier illisible a donné quelque chose")
	}
	if got := again.Get(); got != 6 {
		t.Fatalf("refait : %d", got)
	}
}
