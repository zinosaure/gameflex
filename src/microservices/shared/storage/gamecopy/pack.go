package gamecopy

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"

	"gameflex/storage"
)

// LES PETITS FICHIERS VOYAGENT ENSEMBLE (`#998`). Un jeu en a des dizaines de milliers (*Astro Bot*, 166 724) : un par
// demande, 31 000 fichiers prenaient cinq minutes entre deux serveurs de la même machine, et attendraient un aller-retour
// chacun entre deux maisons. Ils se demandent par paquets et arrivent l'un derrière l'autre dans une seule réponse : pour
// chacun, une ligne JSON (son chemin, sa taille, son empreinte), puis son contenu. Rien d'une archive : chacun s'écrit à sa
// place en arrivant, sans rien à déplier, et une coupure ne fait redemander que les manquants.

// Packer — une origine qui rend plusieurs petits fichiers dans une réponse (un serveur jumelé).
type Packer interface {
	Pack(ctx context.Context, files []File) (io.ReadCloser, error)
}

// Ce qu'un paquet demande au plus.
const (
	packFiles = 1000
	packBytes = 64 << 20
)

// WritePack — les fichiers demandés de ce jeu, dans l'ordre demandé. Un fichier absent, trop gros, changé pendant sa lecture ou
// illisible est sauté : l'autre le demande seul, et lit alors pourquoi il ne se donne pas.
func WritePack(ctx context.Context, w io.Writer, shelf Shelf, paths []string) error {
	var content bytes.Buffer
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return err
		}
		file, err := shelf.Stat(path)
		if err != nil || file.Size > smallFile {
			continue
		}
		body, err := shelf.Open(path, 0)
		if err != nil {
			continue
		}
		content.Reset()
		read, err := io.Copy(&content, io.LimitReader(body, file.Size+1))
		body.Close()
		if err != nil || read != file.Size {
			continue
		}
		sum := sha256.Sum256(content.Bytes())
		file.SHA256 = hex.EncodeToString(sum[:])
		line, err := json.Marshal(file)
		if err != nil {
			return err
		}
		if _, err := w.Write(append(line, '\n')); err != nil {
			return err
		}
		if _, err := w.Write(content.Bytes()); err != nil {
			return err
		}
	}

	return nil
}

// readPack — chaque fichier d'un paquet, à mesure qu'il arrive. Une réponse coupée est une erreur : ce qui précède est arrivé.
func readPack(body io.Reader, each func(file File, content []byte) error) error {
	stream, content := bufio.NewReaderSize(body, 64<<10), make([]byte, smallFile)
	for {
		line, err := stream.ReadSlice('\n')
		if errors.Is(err, io.EOF) && len(line) == 0 {
			return nil
		}
		if err != nil {
			return err
		}
		var file File
		if err := json.Unmarshal(line, &file); err != nil || file.Size < 0 || file.Size > smallFile {
			return errors.New("unreadable pack")
		}
		if _, err := io.ReadFull(stream, content[:file.Size]); err != nil {
			return err
		}
		if err := each(file, content[:file.Size]); err != nil {
			return err
		}
	}
}

// packs — les petits fichiers qui manquent, par paquets.
func (job *copying) packs() [][]File {
	var packs [][]File
	var weight int64
	for _, file := range job.manifest.Files {
		if file.Size > smallFile || job.checked(file) {
			continue
		}
		if len(packs) == 0 || len(packs[len(packs)-1]) == packFiles || weight+file.Size > packBytes {
			packs, weight = append(packs, nil), 0
		}
		packs[len(packs)-1] = append(packs[len(packs)-1], file)
		weight += file.Size
	}

	return packs
}

// unpack — un paquet : ce qui en manque encore se demande, et chaque fichier se vérifie puis s'écrit à sa place, coché. Un
// fichier sauté par l'autre, ou arrivé différent de son manifeste, reste à demander seul (bring).
func (job *copying) unpack(ctx context.Context, from Packer, files []File) error {
	missing, asked := map[string]File{}, []File(nil)
	for _, file := range files {
		if !job.checked(file) {
			missing[file.Path] = file
			asked = append(asked, file)
		}
	}
	if len(asked) == 0 {
		return nil
	}
	body, err := from.Pack(ctx, asked)
	if err != nil {
		return err
	}
	defer body.Close()

	return readPack(&watched{ctx: ctx, body: body}, func(arrived File, content []byte) error {
		file, expected := missing[arrived.Path]
		sum := sha256.Sum256(content)
		if !expected || arrived.Size != file.Size || !strings.EqualFold(arrived.SHA256, hex.EncodeToString(sum[:])) {
			return nil
		}
		delete(missing, file.Path)
		// Un essai d'avant, seul, en avait peut-être déjà compté une partie.
		if part, err := os.Stat(job.place("parts", file)); err == nil {
			job.received -= min(part.Size(), file.Size)
			_ = os.Remove(job.place("parts", file))
		}
		place := job.place("files", file)
		if err := job.folder(filepath.Dir(place)); err != nil {
			return err
		}
		if err := os.WriteFile(place, content, 0o644); err != nil {
			return err
		}
		storage.AdoptParentOwner(place)
		job.received += file.Size
		job.options.Step("download", job.received, job.total)

		return nil
	})
}
