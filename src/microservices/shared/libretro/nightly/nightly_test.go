package nightly

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func write(t *testing.T, file, content, date string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(content), 0o755); err != nil {
		t.Fatal(err)
	}
	day, err := time.Parse(time.DateOnly, date)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(file, day, day); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, file string) string {
	t.Helper()
	content, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}

	return string(content)
}

// CE QUE LA SOURCE A, lu une fois pour tout son dossier ; un cœur qu'elle ne publie pas n'a pas de date ; muette, elle le dit.
func TestTheOfficialSourceSaysWhatItHas(t *testing.T) {
	asked := 0
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/latest/.index-extended" {
			http.NotFound(w, r)

			return
		}
		asked++
		_, _ = w.Write([]byte("2026-12-30 613c5f37 mgba_libretro.so.zip\n2025-02-23 0502e98a play_libretro.so.zip\n\nabîmée\n"))
	}))
	defer source.Close()
	for name, want := range map[string]string{"mgba": "2026-12-30", "play": "2025-02-23", "absent": ""} {
		if got, err := Latest(context.Background(), source.URL+"/latest/"+name+"_libretro.so.zip"); err != nil || got != want {
			t.Errorf("%s : %q (%v), attendu %q", name, got, err, want)
		}
	}
	if asked != 1 {
		t.Errorf("la liste a été demandée %d fois", asked)
	}
	if _, err := Latest(context.Background(), source.URL+"/autre/mgba_libretro.so.zip"); err == nil {
		t.Error("un dossier sans liste passe pour lu")
	}
}

// LA VERSION EST LA DATE DE LA SOURCE, pas celle du téléchargement.
func TestACoreTakesTheDateItWasPublished(t *testing.T) {
	file := filepath.Join(t.TempDir(), "mgba_libretro.so")
	write(t, file, "neuf", "2027-01-15")
	Stamp(file, http.Header{"Last-Modified": {"Wed, 30 Dec 2026 09:20:26 GMT"}})
	if got := Version(file); got != "2026-12-30" {
		t.Errorf("version : %q", got)
	}
	Stamp(file, http.Header{})
	if got := Version(file); got != "2026-12-30" {
		t.Errorf("sans en-tête, la date a bougé : %q", got)
	}
}

// CELLE D'AVANT RESTE, avec sa date ; un remplacement raté la laisse où elle était ; on y revient, et l'on en repart.
func TestThePreviousVersionStaysAndComesBack(t *testing.T) {
	file := filepath.Join(t.TempDir(), "gba", "mgba_libretro.so")
	write(t, file, "octobre", "2026-10-15")
	if Previous(file) != "" || !errors.Is(Restore(file), ErrNoPrevious) {
		t.Fatal("une version d'avant, avant toute mise à jour")
	}

	replace := func(content, date string, fails bool) {
		t.Helper()
		keep, drop, err := Hold(file)
		if err != nil {
			t.Fatal(err)
		}
		if fails {
			drop()

			return
		}
		fresh := file + ".part"
		write(t, fresh, content, date)
		if err := os.Rename(fresh, file); err != nil {
			t.Fatal(err)
		}
		if err := keep(); err != nil {
			t.Fatal(err)
		}
	}
	expect := func(when, content, version, previous string) {
		t.Helper()
		if read(t, file) != content || Version(file) != version || Previous(file) != previous {
			t.Errorf("%s : « %s » du %s, avant %s ; attendu « %s » du %s, avant %s", when, read(t, file), Version(file), Previous(file), content, version, previous)
		}
	}

	replace("", "", true)
	expect("raté", "octobre", "2026-10-15", "")
	if _, err := os.Stat(Folder(file)); !os.IsNotExist(err) {
		t.Error("un dossier vide reste derrière un remplacement raté")
	}
	replace("décembre", "2026-12-30", false)
	expect("mis à jour", "décembre", "2026-12-30", "2026-10-15")
	replace("", "", true)
	expect("raté ensuite", "décembre", "2026-12-30", "2026-10-15")
	if err := Restore(file); err != nil {
		t.Fatal(err)
	}
	expect("revenu", "octobre", "2026-10-15", "2026-12-30")
	if err := Restore(file); err != nil {
		t.Fatal(err)
	}
	expect("reparti", "décembre", "2026-12-30", "2026-10-15")
	Forget(file)
	expect("oublié", "décembre", "2026-12-30", "")
	if _, err := os.Stat(Folder(file)); !os.IsNotExist(err) {
		t.Error("le dossier de la version d'avant reste, vide")
	}
}

// SUR UN DISQUE SANS LIENS (le stockage d'un téléphone), une copie, à la même date.
func TestACopyKeepsTheDate(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "a"), "octobre", "2026-10-15")
	if err := copyFile(filepath.Join(dir, "a"), filepath.Join(dir, "b")); err != nil {
		t.Fatal(err)
	}
	if read(t, filepath.Join(dir, "b")) != "octobre" || Version(filepath.Join(dir, "b")) != "2026-10-15" {
		t.Errorf("« %s » du %s", read(t, filepath.Join(dir, "b")), Version(filepath.Join(dir, "b")))
	}
}

// UN ÉMULATEUR ET SES DEUX FICHIERS (un serveur) : ce qui est plus vieux que la source se remplace, le reste non ; un échec laisse tout, et n'arrête pas
// les suivants ; revenir en arrière rend chaque fichier qui en a une version d'avant.
func TestEmulatorsUpdateOneAfterTheOther(t *testing.T) {
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("2026-12-30 0 a.zip\n2026-12-30 0 a-android.zip\n2026-12-30 0 b.zip\n2026-10-01 0 c.zip\n"))
	}))
	defer source.Close()
	dir := t.TempDir()
	file := func(name, date string, fails error) File {
		path := filepath.Join(dir, name)
		write(t, path, "ancien "+name, date)

		return File{Path: path, Source: source.URL + "/" + name + ".zip", Replace: func(context.Context) error {
			if fails != nil {
				return fails
			}
			write(t, path+".part", "neuf "+name, "2026-12-30")

			return os.Rename(path+".part", path)
		}}
	}
	broken := errors.New("coupé")
	cores := []Core{
		{ConsoleID: "gba", Name: "a", Files: []File{file("a", "2026-10-15", nil), file("a-android", "2026-12-30", nil)}},
		{ConsoleID: "nes", Name: "b", Files: []File{file("b", "2026-10-15", broken)}},
		{ConsoleID: "snes", Name: "c", Files: []File{file("c", "2026-10-15", nil)}},
	}

	states, reached := States(context.Background(), cores)
	if !reached || states[0].Latest != "2026-12-30" || states[0].Previous != "" || states[1].Latest != "2026-12-30" || states[2].Latest != "" {
		t.Fatalf("avant : %+v (%v)", states, reached)
	}
	steps := []int{}
	updated, failures := UpdateAll(context.Background(), cores, func(done int) { steps = append(steps, done) })
	if len(updated) != 1 || updated[0].Name != "a" || len(failures) != 1 || failures[0].Core.Name != "b" || !errors.Is(failures[0].Err, broken) || len(steps) != 3 {
		t.Fatalf("mis à jour : %v, échecs : %v, étapes : %v", updated, failures, steps)
	}
	if read(t, filepath.Join(dir, "a")) != "neuf a" || read(t, filepath.Join(dir, "a-android")) != "ancien a-android" || read(t, filepath.Join(dir, "b")) != "ancien b" {
		t.Error("un fichier n'est pas celui qu'on attendait")
	}
	if states, _ = States(context.Background(), cores); states[0].Latest != "" || states[0].Previous != "2026-10-15" || states[1].Previous != "" {
		t.Errorf("après : %+v", states)
	}

	if err := RestoreCore(cores[0]); err != nil || read(t, filepath.Join(dir, "a")) != "ancien a" || read(t, filepath.Join(dir, "a-android")) != "ancien a-android" {
		t.Errorf("revenir en arrière : %v", err)
	}
	if err := RestoreCore(cores[1]); !errors.Is(err, ErrNoPrevious) {
		t.Errorf("sans version d'avant : %v", err)
	}

	// Annulée, elle s'arrête où elle est.
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	if updated, failures := UpdateAll(cancelled, cores, func(int) {}); len(updated) != 0 || len(failures) != 1 || !errors.Is(failures[0].Err, context.Canceled) {
		t.Errorf("annulée : %v, %v", updated, failures)
	}
}

// UNE SOURCE MUETTE : on ne sait pas ce qu'elle a, et l'on garde ce qu'on sait d'ici.
func TestASilentSourceSaysNothing(t *testing.T) {
	file := filepath.Join(t.TempDir(), "a")
	write(t, file, "décembre", "2026-12-30")
	keep, _, err := Hold(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := keep(); err != nil {
		t.Fatal(err)
	}
	states, reached := States(context.Background(), []Core{{Name: "a", Files: []File{{Path: file, Source: "http://127.0.0.1:1/a.zip"}}}})
	if reached || len(states) != 1 || states[0].Latest != "" || states[0].Previous != "2026-12-30" {
		t.Errorf("%+v (%v)", states, reached)
	}
}
