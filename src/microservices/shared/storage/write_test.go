package storage

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sync"
	"syscall"
	"testing"
	"testing/iotest"
)

// onlyFile — le dossier ne porte que ce fichier : une écriture ne laisse rien derrière elle.
func onlyFile(t *testing.T, folder, name string) {
	t.Helper()
	entries, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != name {
		t.Fatalf("le dossier porte %v, attendu %q seul", entries, name)
	}
}

func TestWriteFileReplacesTheWholeFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "jeu_slot0.state")
	for _, content := range []string{"un premier état, long", "le second"} {
		if err := WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		got, err := os.ReadFile(path)
		if err != nil || string(got) != content {
			t.Fatalf("relu %q (%v), attendu %q", got, err, content)
		}
		onlyFile(t, filepath.Dir(path), "jeu_slot0.state")
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("les droits sont %v (%v), attendus 0600", info.Mode().Perm(), err)
	}
}

// UNE ÉCRITURE QUI ÉCHOUE LAISSE L'ANCIEN ENTIER : c'est le disque plein, qui vidait la sauvegarde d'avant.
func TestAFailedWriteKeepsTheFormerFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "jeu_slot0.state")
	if err := WriteFile(path, []byte("la sauvegarde d'avant"), 0o644); err != nil {
		t.Fatal(err)
	}
	broken := errors.New("plus de place")
	if _, err := WriteFrom(path, io.MultiReader(bytes.NewReader(make([]byte, 1<<20)), iotest.ErrReader(broken)), 0o644); !errors.Is(err, broken) {
		t.Fatalf("l'échec ne se dit pas : %v", err)
	}
	if got, err := os.ReadFile(path); err != nil || string(got) != "la sauvegarde d'avant" {
		t.Fatalf("la sauvegarde d'avant est devenue %d octets (%v)", len(got), err)
	}
	onlyFile(t, filepath.Dir(path), "jeu_slot0.state")
}

// DEUX ÉCRITURES À LA FOIS ne se mêlent pas : l'une ou l'autre, entière.
func TestTwoWritesDoNotMix(t *testing.T) {
	path := filepath.Join(t.TempDir(), "jeu_slot0.state")
	contents := [][]byte{bytes.Repeat([]byte("a"), 3<<20), bytes.Repeat([]byte("b"), 2<<20)}
	var group sync.WaitGroup
	for _, content := range contents {
		group.Add(1)
		go func() {
			defer group.Done()
			if err := WriteFile(path, content, 0o644); err != nil {
				t.Error(err)
			}
		}()
	}
	group.Wait()
	got, err := os.ReadFile(path)
	if err != nil || !(bytes.Equal(got, contents[0]) || bytes.Equal(got, contents[1])) {
		t.Fatalf("un mélange des deux : %d octets (%v)", len(got), err)
	}
	onlyFile(t, filepath.Dir(path), "jeu_slot0.state")
}

func TestIsFull(t *testing.T) {
	full, err := os.OpenFile("/dev/full", os.O_WRONLY, 0)
	if err != nil {
		t.Skip("pas de /dev/full ici")
	}
	defer full.Close()
	if _, err := full.Write([]byte("x")); !IsFull(err) {
		t.Fatalf("un disque plein ne se reconnaît pas : %v", err)
	}
	if IsFull(nil) || IsFull(os.ErrPermission) {
		t.Fatal("un autre refus passe pour un disque plein")
	}
}

// Un lien posé par une partie à la place d'une sauvegarde ne mène nulle part, et un tube ne fait attendre personne.
func TestOnlyAFileIsReadBackFromAGame(t *testing.T) {
	folder := t.TempDir()
	state, secret := filepath.Join(folder, "jeu_slot0.state"), filepath.Join(folder, "secret")
	for _, path := range []string{state, secret} {
		if err := os.WriteFile(path, []byte("octets"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	file, err := OpenWritten(state)
	if err != nil {
		t.Fatal(err)
	}
	content, err := io.ReadAll(file)
	_ = file.Close()
	if err != nil || string(content) != "octets" {
		t.Errorf("un état : %q, %v", content, err)
	}

	link, pipe := filepath.Join(folder, "lien"), filepath.Join(folder, "tube")
	if err := errors.Join(os.Symlink(secret, link), syscall.Mkfifo(pipe, 0o644)); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{link, pipe, folder, filepath.Join(folder, "absent")} {
		if file, err := OpenWritten(path); err == nil {
			_ = file.Close()
			t.Errorf("%s s'est ouvert", filepath.Base(path))
		}
	}
}
