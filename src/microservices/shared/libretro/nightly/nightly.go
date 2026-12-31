// Package nightly — LES ÉMULATEURS RÉTRO SE METTENT À JOUR (`#1069`, issue #220). Leur source officielle, le buildbot de libretro, les reconstruit
// chaque nuit et n'en garde que la dernière version : une installation d'avant gardait la sienne pour toujours, et il fallait la supprimer pour en
// reprendre une. La version d'un cœur est la date de son fichier : celle où sa source l'a publié (Stamp), que son index donne aussi (Latest).
//
// CELLE D'AVANT RESTE À CÔTÉ, jusqu'à la mise à jour suivante (Hold) : « le dernier » n'est pas toujours celui qui marche (#143), et libretro ne
// publie pas les anciens. On y revient d'un geste (Restore), et l'on en repart de même. Au serveur, au PC et au téléphone.
package nightly

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	// indexName — la liste d'un dossier du buildbot : une ligne par archive, « 2026-12-30 613c5f37 mgba_libretro.so.zip ».
	indexName = ".index-extended"
	// indexAge — ce qu'une liste lue vaut : ouvrir la page d'un émulateur puis d'un autre ne la redemande pas.
	indexAge     = 10 * time.Minute
	indexTimeout = 20 * time.Second
	indexMax     = 1 << 20
	// previousFolder — là où dort la version d'avant, dans le dossier du cœur : caché, ni la liste des émulateurs ni un ami ne le voit.
	previousFolder = ".previous"
)

var (
	indexes   = map[string]readIndex{}
	indexesMu sync.Mutex
)

type readIndex struct {
	at    time.Time
	dates map[string]string
}

// Latest — la date de ce que la source officielle a à l'adresse d'un cœur (« …/latest/mgba_libretro.so.zip »), « AAAA-MM-JJ » ; vide quand elle ne
// l'a pas. Une erreur : elle ne répond pas.
func Latest(ctx context.Context, link string) (string, error) {
	folder, name := path.Split(link)
	indexesMu.Lock()
	defer indexesMu.Unlock()
	known, read := indexes[folder]
	if !read || time.Since(known.at) > indexAge {
		dates, err := fetchIndex(ctx, folder+indexName)
		if err != nil {
			return "", err
		}
		known = readIndex{at: time.Now(), dates: dates}
		indexes[folder] = known
	}

	return known.dates[name], nil
}

func fetchIndex(ctx context.Context, link string) (map[string]string, error) {
	ctx, cancel := context.WithTimeout(ctx, indexTimeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, link, nil)
	if err != nil {
		return nil, err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("libretro injoignable : %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("libretro a répondu %d", response.StatusCode)
	}
	dates := map[string]string{}
	lines := bufio.NewScanner(io.LimitReader(response.Body, indexMax))
	for lines.Scan() {
		if fields := strings.Fields(lines.Text()); len(fields) == 3 {
			dates[fields[2]] = fields[0]
		}
	}

	return dates, lines.Err()
}

// Version — la date d'un cœur d'ici, sa version ; vide quand il n'y est pas.
func Version(file string) string {
	info, err := os.Stat(file)
	if err != nil {
		return ""
	}

	return info.ModTime().UTC().Format(time.DateOnly)
}

// Stamp — un cœur qui vient de descendre prend la date où sa source l'a publié (l'en-tête `Last-Modified` de sa réponse), pas celle du téléchargement.
func Stamp(file string, header http.Header) {
	if published, err := http.ParseTime(header.Get("Last-Modified")); err == nil {
		_ = os.Chtimes(file, published, published)
	}
}

// Folder — le dossier caché où dort la version d'avant de ce cœur.
func Folder(file string) string { return filepath.Join(filepath.Dir(file), previousFolder) }

func previousOf(file string) string { return filepath.Join(Folder(file), filepath.Base(file)) }

// Previous — la date de la version d'avant, gardée à côté de celle-ci ; vide : aucune.
func Previous(file string) string { return Version(previousOf(file)) }

// Hold — le cœur en place, tenu à part le temps qu'un autre le remplace : `keep` en fait la version d'avant, `drop` l'oublie, le remplacement ayant
// échoué. Un lien quand le disque sait en faire, une copie sinon (le stockage d'un téléphone).
func Hold(file string) (keep func() error, drop func(), err error) {
	previous := previousOf(file)
	held := previous + ".held"
	if err := os.MkdirAll(Folder(file), 0o755); err != nil {
		return nil, nil, err
	}
	_ = os.Remove(held)
	if os.Link(file, held) != nil {
		if err := copyFile(file, held); err != nil {
			_ = os.Remove(held)

			return nil, nil, err
		}
	}

	return func() error { return os.Rename(held, previous) }, func() {
		_ = os.Remove(held)
		// Vide, il n'a pas à rester.
		_ = os.Remove(Folder(file))
	}, nil
}

func copyFile(from, to string) error {
	source, err := os.Open(from)
	if err != nil {
		return err
	}
	defer source.Close()
	info, err := source.Stat()
	if err != nil {
		return err
	}
	target, err := os.OpenFile(to, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, info.Mode().Perm())
	if err != nil {
		return err
	}
	_, err = io.Copy(target, source)
	if err = errors.Join(err, target.Close()); err != nil {
		return err
	}

	return os.Chtimes(to, info.ModTime(), info.ModTime())
}

// ErrNoPrevious — il n'y a pas de version d'avant à reprendre.
var ErrNoPrevious = errors.New("nightly: no previous version is kept")

// Restore — la version d'avant prend la place de celle-ci, qui devient à son tour la version d'avant.
func Restore(file string) error {
	previous := previousOf(file)
	if Version(previous) == "" {
		return ErrNoPrevious
	}
	aside := previous + ".held"
	if err := os.Rename(file, aside); err != nil {
		return err
	}
	if err := os.Rename(previous, file); err != nil {
		return errors.Join(err, os.Rename(aside, file))
	}

	return os.Rename(aside, previous)
}

// Forget — la version d'avant part avec son émulateur, quand on le supprime.
func Forget(file string) {
	_ = os.Remove(previousOf(file))
	_ = os.Remove(Folder(file))
}
