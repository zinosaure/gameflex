package remote

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"gameflex/storage/gamecopy"
)

// gameOrigin — UN JEU D'UN SERVEUR JUMELÉ, FICHIER PAR FICHIER (`#998`) : l'origine que gamecopy.Copy lit. Ses trois routes
// sont celles du module (`gameflex/federation`, rom_files.go) :
//
//	GET  …/roms/{console}/{ref}/manifest        de quoi le jeu est fait
//	GET  …/roms/{console}/{ref}/files/{chemin}  un fichier, entier ou repris (`Range`)
//	GET  …/roms/{console}/{ref}/sums/{chemin}   son empreinte
//	POST …/roms/{console}/{ref}/pack            des petits fichiers, l'un derrière l'autre
type gameOrigin struct {
	server *Server
	base   string
}

// GameOrigin — le jeu `reference` de ce serveur, à copier ici ; la source choisie (PreferSource) vaut pour tous ses fichiers.
func (server *Server) GameOrigin(consoleID, reference string) gamecopy.Origin {
	return gameOrigin{server: server, base: "/api/v1/federation/roms/" + url.PathEscape(consoleID) + "/" + url.PathEscape(reference)}
}

// GameKey — ce qui désigne un jeu de ce serveur pour sa copie ici (gamecopy.Options.Origin) : arrêtée, elle ne se reprend
// qu'avec lui.
func (peer Peer) GameKey(consoleID, reference string) string {
	return peer.Link + "|" + consoleID + "|" + reference
}

// final — un refus que réessayer ne changera pas (le jumelage retiré, un jeu parti, une autre version de la fédération) :
// gamecopy.ErrFinal. Toute autre erreur est une coupure.
func final(err error) error {
	if errors.Is(err, ErrDenied) || notFound(err) || Outdated(err) != "" {
		return fmt.Errorf("%w: %w", gamecopy.ErrFinal, err)
	}

	return err
}

// read — une réponse en JSON. Celle qui se calcule en minutes s'annonce d'abord (des espaces, patiently) : elle a déjà dit
// 200, et son échec se lit dans l'enveloppe.
func (origin gameOrigin) read(ctx context.Context, path string, into any) error {
	response, err := origin.server.transfer(ctx, http.MethodGet, origin.base+path, nil, nil, quiet)
	if err != nil {
		return final(err)
	}
	defer response.Body.Close()
	envelope := struct {
		Data         any    `json:"data"`
		ErrorMessage string `json:"errorMessage"`
	}{Data: into}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return fmt.Errorf("réponse illisible : %w", err)
	}
	if envelope.ErrorMessage != "" {
		return errors.New(envelope.ErrorMessage)
	}

	return nil
}

func (origin gameOrigin) Manifest(ctx context.Context) (gamecopy.Manifest, error) {
	var manifest gamecopy.Manifest
	err := origin.read(ctx, "/manifest", &manifest)

	return manifest, err
}

// Sum — l'empreinte d'un gros fichier repris en route se calcule en le relisant chez lui : des minutes, sur un disque dur.
func (origin gameOrigin) Sum(ctx context.Context, file gamecopy.File) (string, error) {
	var answer struct {
		SHA256 string `json:"sha256"`
	}
	err := origin.read(ctx, "/sums/"+escapePath(file.Path), &answer)
	if err == nil && answer.SHA256 == "" {
		err = errors.New("no checksum in the answer")
	}

	return answer.SHA256, err
}

func (origin gameOrigin) Open(ctx context.Context, file gamecopy.File, offset int64) (gamecopy.Stream, error) {
	resumed := http.Header{}
	if offset > 0 {
		// `If-Range` : le fichier changé depuis, l'autre rend tout du début au lieu d'une suite qui ne serait pas la sienne.
		resumed.Set("Range", fmt.Sprintf("bytes=%d-", offset))
		resumed.Set("If-Range", gamecopy.Tag(file))
	}
	// Un partage de l'autre qui ne sait lire que depuis le début relit d'abord ce qui précède : on lui en laisse le temps, à
	// 4 Mo par seconde.
	response, err := origin.server.transfer(ctx, http.MethodGet, origin.base+"/files/"+escapePath(file.Path), nil, resumed, quiet+time.Duration(offset>>22)*time.Second)
	if err != nil {
		return gamecopy.Stream{}, final(err)
	}
	stream := gamecopy.Stream{Body: response.Body, SHA256: response.Header.Get(gamecopy.SumHeader)}
	if response.StatusCode == http.StatusPartialContent {
		// « bytes 1048576-5242879/5242880 » : où elle reprend.
		start, _, _ := strings.Cut(strings.TrimPrefix(response.Header.Get("Content-Range"), "bytes "), "-")
		if stream.Offset, err = strconv.ParseInt(start, 10, 64); err != nil {
			response.Body.Close()

			return gamecopy.Stream{}, fmt.Errorf("reprise illisible : %q", response.Header.Get("Content-Range"))
		}
	}

	return stream, nil
}

// Pack — des petits fichiers en une réponse (gamecopy.Packer).
func (origin gameOrigin) Pack(ctx context.Context, files []gamecopy.File) (io.ReadCloser, error) {
	asked := struct {
		Files []string `json:"files"`
	}{Files: make([]string, len(files))}
	for index, file := range files {
		asked.Files[index] = file.Path
	}
	body, err := json.Marshal(asked)
	if err != nil {
		return nil, err
	}
	response, err := origin.server.transfer(ctx, http.MethodPost, origin.base+"/pack", bytes.NewReader(body), nil, quiet)
	if err != nil {
		return nil, final(err)
	}

	return response.Body, nil
}

// CopyFailure — POURQUOI UN JEU N'EST PAS ARRIVÉ, tel que chaque kernel l'écrit dans son enveloppe : son origine a cessé de
// répondre (`copy_interrupted` : ce qui est descendu reste, la même copie relancée reprend là), elle nous refuse ou ne l'a
// plus, il est déjà là, il se copie déjà, la place manque, un fichier est arrivé abîmé, ou nos fichiers ne s'écrivent pas.
func CopyFailure(err error) *StatusError {
	var stopped *gamecopy.Interrupted
	var local *fs.PathError
	failure := &StatusError{Status: http.StatusBadGateway, Code: "peer_failed", Message: err.Error()}
	switch {
	case errors.Is(err, gamecopy.ErrNoRoom):
		failure.Status, failure.Code = http.StatusInsufficientStorage, "disk_full"
	case errors.Is(err, gamecopy.ErrDamaged):
		failure.Code = "copy_damaged"
	case errors.Is(err, gamecopy.ErrHere):
		failure.Status, failure.Code = http.StatusConflict, "already_installed"
	case errors.Is(err, gamecopy.ErrBusy):
		failure.Status, failure.Code = http.StatusConflict, "already_copying"
	case errors.As(err, &stopped):
		failure.Code = "copy_interrupted"
	case errors.Is(err, ErrDenied):
		failure.Code = "peer_denied"
	case errors.Is(err, gamecopy.ErrFinal), errors.Is(err, os.ErrNotExist):
		failure.Status, failure.Code = http.StatusNotFound, "game_not_found"
	case errors.As(err, &local):
		failure.Status, failure.Code = http.StatusInternalServerError, "storage_failed"
	}

	return failure
}

// escapePath — un chemin dans un jeu, chaque segment échappé à part : ses « / » restent les siens.
func escapePath(path string) string {
	segments := strings.Split(path, "/")
	for index := range segments {
		segments[index] = url.PathEscape(segments[index])
	}

	return strings.Join(segments, "/")
}
