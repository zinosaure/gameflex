package federation

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"

	"gameflex/storage/gamecopy"
)

// romFiles — UN JEU, FICHIER PAR FICHIER (`#998` ; le porteur, 2026-12-23 : « un fichier sync qui envoie le nombre de fichiers
// à télécharger, leurs tailles et checksum, puis le serveur recevant, il checked les fichiers une fois le téléchargement fait
// et checksum validé ») : au jumelage seulement, comme le jeu entier. Qui copie est gamecopy.Copy, par remote.GameOrigin.
//
//	GET  /roms/{consoleId}/{ref}                  le jeu en un seul téléchargement, qu'un pair relaie à son navigateur
//	GET  /roms/{consoleId}/{ref}/manifest         ses fichiers, leur chemin et leur taille
//	GET  /roms/{consoleId}/{ref}/files/{path...}  l'un d'eux, entier ou repris (`Range`)
//	GET  /roms/{consoleId}/{ref}/sums/{path...}   son empreinte SHA-256, calculée pendant qu'il partait
//	POST /roms/{consoleId}/{ref}/pack             des petits, l'un derrière l'autre (gamecopy.WritePack)
type romFiles struct {
	host Host
	sums gamecopy.Sums
}

// shelf — le jeu demandé, ou la réponse qui dit pourquoi il ne se donne pas.
func (files *romFiles) shelf(w http.ResponseWriter, r *http.Request) (gamecopy.Shelf, bool) {
	shelf, err := files.host.RomShelf(r)
	if err != nil {
		lendRefused(w, err)

		return nil, false
	}

	return shelf, true
}

// lendRefused — un jeu ou un fichier qui ne se donne pas : le refus du kernel tel quel, absent (404), ou illisible (502 : ce
// n'est pas définitif, l'autre réessaie).
func lendRefused(w http.ResponseWriter, err error) {
	var refusal *Refusal
	switch {
	case errors.As(err, &refusal):
		refuse(w, refusal.Status, refusal.Code, refusal.Message)
	case errors.Is(err, os.ErrNotExist):
		refuse(w, http.StatusNotFound, "game_not_found", "rom not found")
	default:
		refuse(w, http.StatusBadGateway, "storage_failed", "this game cannot be read: "+err.Error())
	}
}

func (files *romFiles) whole(w http.ResponseWriter, r *http.Request) {
	shelf, ok := files.shelf(w, r)
	if !ok {
		return
	}
	if err := gamecopy.Download(w, r, shelf); err != nil {
		lendRefused(w, err)
	}
}

func (files *romFiles) manifest(w http.ResponseWriter, r *http.Request) {
	shelf, ok := files.shelf(w, r)
	if !ok {
		return
	}
	patiently(w, func() (any, error) { return shelf.Manifest() }, lendRefused)
}

func (files *romFiles) file(w http.ResponseWriter, r *http.Request) {
	shelf, ok := files.shelf(w, r)
	if !ok {
		return
	}
	file, err := shelf.Stat(r.PathValue("path"))
	if err == nil {
		err = files.sums.Serve(w, r, shelf, file)
	}
	if err != nil {
		lendRefused(w, err)
	}
}

func (files *romFiles) sum(w http.ResponseWriter, r *http.Request) {
	shelf, ok := files.shelf(w, r)
	if !ok {
		return
	}
	patiently(w, func() (any, error) {
		file, err := shelf.Stat(r.PathValue("path"))
		if err != nil {
			return nil, err
		}
		sum, err := files.sums.Of(r.Context(), shelf, file)

		return map[string]string{"sha256": sum}, err
	}, lendRefused)
}

// packAsked — ce qu'une demande de paquet pèse au plus : ses chemins.
const packAsked = 4 << 20

func (files *romFiles) pack(w http.ResponseWriter, r *http.Request) {
	shelf, ok := files.shelf(w, r)
	if !ok {
		return
	}
	var asked struct {
		Files []string `json:"files"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, packAsked)).Decode(&asked); err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", "the list of files cannot be read")

		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	// Une réponse interrompue se voit chez l'autre : il redemande ce qui lui manque.
	if err := gamecopy.WritePack(r.Context(), w, shelf, asked.Files); err != nil {
		panic(http.ErrAbortHandler)
	}
}
