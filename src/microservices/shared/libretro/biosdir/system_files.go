package biosdir

// LES FICHIERS QU'UN CŒUR LIT À CÔTÉ DES BIOS (`#1059`) : le dossier `Sys` de Dolphin, sans lequel une Wii n'affiche rien ; les
// polices et les textes de PPSSPP, sans lesquels les fenêtres de la PSP sont vides. Ils ne viennent d'aucune console : ce sont ceux de
// l'émulateur, libres comme lui, et libretro les publie à côté de ses cœurs, refaits chaque nuit avec eux. Le guide demandait de les
// copier à la main ; ils viennent avec l'émulateur, au serveur comme sur un appareil.

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"gameflex/consoles"
)

// systemFiles — le dossier qu'un cœur lit dans `bios/`, et l'archive de libretro qui le porte, déjà rangée pour s'y déplier.
var systemFiles = map[string]struct{ folder, archive string }{
	"dolphin": {"dolphin-emu", "Dolphin.zip"},
	"ppsspp":  {"PPSSPP", "PPSSPP.zip"},
}

// SystemFilesBase — une variable et non une constante, pour qu'un test vise un faux libretro.
var SystemFilesBase = "https://buildbot.libretro.com/assets/system/"

const (
	systemFilesTimeout = 3 * time.Minute
	// systemFilesMax — ce que pèsent au plus une archive, et ce qu'elle déplie : 10 et 16 Mo pour la plus grosse (2026-12-28).
	systemFilesMax = 128 << 20
)

// OwnFolder — le cœur de cette console lit-il son propre dossier ? Elle n'a alors aucun BIOS à choisir : mis en scène seul (Resolve),
// il priverait le cœur de ses fichiers.
func OwnFolder(consoleID string) bool {
	return slices.ContainsFunc(consoles.CoresFor(consoleID), func(core string) bool { return systemFiles[core].folder != "" })
}

// InstallSystemFiles — les fichiers de ce cœur, pris chez libretro et rangés dans `biosRoot`, par-dessus ceux qui y sont ; rend leur
// dossier, vide pour un cœur qui n'en a pas. À appeler AVANT de poser le cœur : installé, il a ses fichiers. Une archive que libretro
// ne publierait plus n'empêche pas d'installer l'émulateur ; tout autre échec, si, et il se redemande. `report` : l'étape, `download`
// puis `unpack`, et où elle en est (facade.ReportPhase).
func InstallSystemFiles(ctx context.Context, core, biosRoot string, report func(phase string, done, total int64)) (string, error) {
	files := systemFiles[core]
	if files.folder == "" {
		return "", nil
	}
	data, err := fetchSystemFiles(ctx, files.archive, report)
	if err != nil {
		return "", fmt.Errorf("fichiers de %s : %w", core, err)
	}
	if data == nil {
		log.Printf("[retrogaming-bios] libretro ne publie plus %s : %s s'installe sans ses fichiers", files.archive, core)

		return "", nil
	}
	if err := unpackSystemFiles(ctx, data, files.folder, biosRoot, report); err != nil {
		return "", fmt.Errorf("fichiers de %s : %w", core, err)
	}

	return filepath.Join(biosRoot, files.folder), nil
}

// fetchSystemFiles — l'archive, en mémoire ; nil quand libretro ne l'a pas (plus).
func fetchSystemFiles(ctx context.Context, archive string, report func(phase string, done, total int64)) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, systemFilesTimeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, SystemFilesBase+archive, nil)
	if err != nil {
		return nil, err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("libretro injoignable : %w", err)
	}
	defer response.Body.Close()
	switch {
	case response.StatusCode == http.StatusNotFound:
		return nil, nil
	case response.StatusCode != http.StatusOK:
		return nil, fmt.Errorf("libretro a répondu %d", response.StatusCode)
	}

	received := &received{total: response.ContentLength, report: report}
	data, err := io.ReadAll(io.TeeReader(io.LimitReader(response.Body, systemFilesMax+1), received))
	switch {
	case err != nil:
		return nil, fmt.Errorf("téléchargement interrompu : %w", err)
	case len(data) > systemFilesMax:
		return nil, errors.New("archive trop grosse")
	}

	return data, nil
}

// received — compte les octets d'un téléchargement, et le dit.
type received struct {
	done, total int64
	report      func(phase string, done, total int64)
}

func (count *received) Write(data []byte) (int, error) {
	count.done += int64(len(data))
	count.report("download", count.done, count.total)

	return len(data), nil
}

// unpackSystemFiles — ne déplie que le dossier du cœur : l'archive vient d'Internet, et un nom qui en sortirait écrirait ailleurs dans
// la bibliothèque. Chaque fichier arrive entier : une partie en cours peut lire ceux d'avant.
func unpackSystemFiles(ctx context.Context, data []byte, folder, biosRoot string, report func(phase string, done, total int64)) error {
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return fmt.Errorf("archive illisible : %w", err)
	}
	var wanted []*zip.File
	var total, done int64
	for _, file := range archive.File {
		if file.FileInfo().IsDir() || !fs.ValidPath(file.Name) || !strings.HasPrefix(file.Name, folder+"/") {
			continue
		}
		if file.UncompressedSize64 > uint64(systemFilesMax-total) {
			return errors.New("archive trop grosse, dépliée")
		}
		wanted = append(wanted, file)
		total += int64(file.UncompressedSize64)
	}
	if len(wanted) == 0 {
		return fmt.Errorf("archive sans dossier %s", folder)
	}
	for _, file := range wanted {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := writeSystemFile(file, filepath.Join(biosRoot, filepath.FromSlash(file.Name))); err != nil {
			return err
		}
		done += int64(file.UncompressedSize64)
		report("unpack", done, total)
	}

	return nil
}

// writeSystemFile — un fichier de l'archive, à côté puis renommé.
func writeSystemFile(file *zip.File, target string) error {
	content, err := file.Open()
	if err != nil {
		return err
	}
	defer content.Close()
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return fmt.Errorf("dossier impossible à créer : %w", err)
	}
	partial := target + ".part"
	out, err := os.OpenFile(partial, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("écriture impossible : %w", err)
	}
	_, err = io.Copy(out, content)
	if err = errors.Join(err, out.Close()); err == nil {
		err = os.Rename(partial, target)
	}
	if err != nil {
		_ = os.Remove(partial)
	}

	return err
}
