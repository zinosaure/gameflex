package gamecopy

import (
	"archive/zip"
	"compress/flate"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"time"
)

// Download — UN JEU EN UN SEUL TÉLÉCHARGEMENT, tel qu'un navigateur le prend : il ne sait prendre qu'un fichier. Un jeu d'un
// seul fichier part tel quel, entier ou repris où il s'était arrêté (`Range` ; le porteur, 2026-12-30, issue #185). Un dossier
// part en une archive faite au fil de l'eau : elle n'écrit rien ici, et ne se reprend pas. De même pour un BIOS ou un correctif
// en dossier.
//
// L'erreur se rend avant le premier octet, et rien n'est répondu ; ensuite, LA RÉPONSE SE COUPE : le navigateur dit que le
// téléchargement a échoué, au lieu de ranger un jeu tronqué comme s'il était entier.
func Download(w http.ResponseWriter, r *http.Request, shelf Shelf) error {
	name, folder := shelf.Name()
	if folder {
		return archive(w, r, shelf, name)
	}
	file, err := shelf.Stat(name)
	if err != nil {
		return err
	}
	content := readingOf(shelf, file)
	defer content.close()
	if err := content.seekBody(); err != nil {
		return err
	}
	w.Header().Set("Content-Disposition", Attached(name))
	// Un fichier du disque part par le chemin direct du système, sans passer par la mémoire du kernel.
	if direct, ok := content.body.(io.ReadSeeker); ok {
		serve(w, r, file, direct)
	} else {
		serve(w, r, file, content)
	}

	return nil
}

// Attached — l'en-tête `Content-Disposition` d'un fichier à ranger sous ce nom ; un nom accentué s'y écrit comme la norme le
// demande (RFC 6266).
func Attached(name string) string {
	if header := mime.FormatMediaType("attachment", map[string]string{"filename": name}); header != "" {
		return header
	}

	return "attachment"
}

// archive — le dossier d'un jeu en `.zip`. Compressé au plus vite : un jeu l'est souvent déjà, et un petit serveur ou un
// téléphone envoie plus vite qu'il ne compresse bien.
func archive(w http.ResponseWriter, r *http.Request, shelf Shelf, name string) error {
	begun := &begun{ResponseWriter: w, begin: func() {
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", Attached(name+".zip"))
	}}
	if r.Method == http.MethodHead {
		begun.begin()

		return nil
	}
	out := zip.NewWriter(begun)
	out.RegisterCompressor(zip.Deflate, func(entry io.Writer) (io.WriteCloser, error) { return flate.NewWriter(entry, flate.BestSpeed) })
	err := shelf.Walk(func(file File) error {
		body, err := shelf.Open(file.Path, 0)
		if err != nil {
			return err
		}
		defer body.Close()
		header := &zip.FileHeader{Name: file.Path, Method: zip.Deflate}
		if file.Modified > 0 {
			header.Modified = time.Unix(file.Modified, 0)
		}
		entry, err := out.CreateHeader(header)
		if err != nil {
			return err
		}
		_, err = io.Copy(entry, &watched{ctx: r.Context(), body: body})

		return err
	})
	if err == nil {
		err = out.Close()
	}
	if err == nil || !begun.yet {
		return err
	}
	slog.Info("archive interrompue", "game", name, "error", err)
	panic(http.ErrAbortHandler)
}

// begun — une réponse dont les en-têtes ne se posent qu'au premier octet : avant lui, un refus se répond encore.
type begun struct {
	http.ResponseWriter
	begin func()
	yet   bool
}

func (response *begun) Write(data []byte) (int, error) {
	if !response.yet {
		response.yet = true
		response.begin()
	}

	return response.ResponseWriter.Write(data)
}
