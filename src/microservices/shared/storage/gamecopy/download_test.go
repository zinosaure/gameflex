package gamecopy

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gameflex/storage"
)

// on — un jeu posé sur le disque : ses fichiers, dans le dossier `name` ; la clé vide : `name` est le fichier lui-même.
func on(t *testing.T, name string, files map[string]string) Shelf {
	t.Helper()
	root := filepath.Join(t.TempDir(), name)
	for file, content := range files {
		target := filepath.Join(root, filepath.FromSlash(file))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	shelf, err := Local(root)
	if err != nil {
		t.Fatal(err)
	}

	return shelf
}

func download(t *testing.T, shelf Shelf, method string, headers ...string) (*httptest.ResponseRecorder, error) {
	t.Helper()
	request := httptest.NewRequest(method, "/", nil)
	for index := 0; index < len(headers); index += 2 {
		request.Header.Set(headers[index], headers[index+1])
	}
	response := httptest.NewRecorder()

	return response, Download(response, request, shelf)
}

// UN JEU D'UN SEUL FICHIER part sous son nom, entier ou repris où il s'était arrêté (issue #185) : du disque comme d'un partage.
func TestAFileIsDownloadedAndResumed(t *testing.T) {
	const content = "le contenu entier du jeu"
	share, err := FromSource(&share{files: map[string]string{"roms/gbc/Pokémon Rouge.gb": content}}, "roms/gbc/Pokémon Rouge.gb", false, "res:1")
	if err != nil {
		t.Fatal(err)
	}
	for origin, shelf := range map[string]Shelf{"disque": on(t, "Pokémon Rouge.gb", map[string]string{"": content}), "partage": share} {
		whole, err := download(t, shelf, http.MethodGet)
		if err != nil || whole.Code != http.StatusOK || whole.Body.String() != content || whole.Header().Get("Accept-Ranges") != "bytes" ||
			whole.Header().Get("Content-Disposition") != "attachment; filename*=utf-8''Pok%C3%A9mon%20Rouge.gb" {
			t.Fatalf("%s : %v, %d %q, %v", origin, err, whole.Code, whole.Body.String(), whole.Header())
		}
		tag := whole.Header().Get("ETag")
		if rest, err := download(t, shelf, http.MethodGet, "Range", "bytes=11-", "If-Range", tag); err != nil || rest.Code != http.StatusPartialContent || rest.Body.String() != content[11:] {
			t.Fatalf("%s, la suite : %v, %d %q", origin, err, rest.Code, rest.Body.String())
		}
		if again, err := download(t, shelf, http.MethodGet, "Range", "bytes=11-", "If-Range", `"avant"`); err != nil || again.Code != http.StatusOK || again.Body.String() != content {
			t.Fatalf("%s, un fichier changé depuis : %v, %d %q, attendu entier", origin, err, again.Code, again.Body.String())
		}
		if head, err := download(t, shelf, http.MethodHead); err != nil || head.Body.Len() != 0 || head.Header().Get("Content-Length") != "24" {
			t.Fatalf("%s, HEAD : %v, %v", origin, err, head.Header())
		}
	}
}

// UN JEU EN DOSSIER ARRIVE EN ARCHIVE, AVEC SES SOUS-DOSSIERS : ignorés, un jeu PS5 de 3,2 Go arrivait en 31 Mo sans un mot
// (2026-09-10). Les fichiers cachés n'en sont pas ; HEAD n'écrit rien.
func TestAFolderIsDownloadedAsAnArchive(t *testing.T) {
	shelf := on(t, "Richman 11", map[string]string{"eboot.bin": "boot", "Media/level0": "niveau", "Media/Modules/PS5Util.prx": "module", ".caché": "x"})
	whole, err := download(t, shelf, http.MethodGet)
	if err != nil {
		t.Fatal(err)
	}
	archive, err := zip.NewReader(bytes.NewReader(whole.Body.Bytes()), int64(whole.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]string{}
	for _, file := range archive.File {
		body, err := file.Open()
		if err != nil {
			t.Fatal(err)
		}
		content, _ := io.ReadAll(body)
		found[file.Name] = string(content)
	}
	if len(found) != 3 || found["eboot.bin"] != "boot" || found["Media/level0"] != "niveau" || found["Media/Modules/PS5Util.prx"] != "module" {
		t.Fatalf("l'archive : %v", found)
	}
	head, err := download(t, shelf, http.MethodHead)
	if err != nil || head.Body.Len() != 0 || head.Header().Get("Content-Disposition") != `attachment; filename="Richman 11.zip"` || head.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("HEAD : %v, %d octets, %v", err, head.Body.Len(), head.Header())
	}
}

// UN JEU TRONQUÉ NE PASSE PAS POUR ENTIER : un fichier illisible au milieu de l'archive coupe la réponse ; avant le premier
// octet, c'est un refus, et rien n'est répondu.
func TestAnArchiveThatBreaksIsCut(t *testing.T) {
	broken := func(files map[string]string) Shelf {
		shelf, err := FromSource(&share{files: files, broken: "b.bin"}, "roms/ps1/Crash", true, "res:1")
		if err != nil {
			t.Fatal(err)
		}

		return shelf
	}
	refused, err := download(t, broken(map[string]string{"roms/ps1/Crash/b.bin": "x"}), http.MethodGet)
	if err == nil || refused.Body.Len() != 0 || refused.Header().Get("Content-Type") != "" {
		t.Fatalf("illisible d'emblée : %v, %d octets, %v", err, refused.Body.Len(), refused.Header())
	}
	defer func() {
		if cut := recover(); cut != http.ErrAbortHandler {
			t.Fatalf("une archive interrompue : %v, attendu une réponse coupée", cut)
		}
	}()
	_, err = download(t, broken(map[string]string{"roms/ps1/Crash/a.bin": strings.Repeat("0123456789abcdef", 1<<16), "roms/ps1/Crash/b.bin": "x"}), http.MethodGet)
	t.Fatalf("une archive interrompue passe pour entière (%v)", err)
}

// UN PARTAGE SE LIT PAR GRANDS MORCEAUX : par 32 Ko, un partage lointain ne donnait qu'un mégaoctet par seconde.
func TestAShareIsReadInLargePieces(t *testing.T) {
	source := &share{files: map[string]string{"roms/ps2/Jeu.iso": strings.Repeat("x", 8<<20)}}
	shelf, err := FromSource(source, "roms/ps2/Jeu.iso", false, "res:1")
	if err != nil {
		t.Fatal(err)
	}
	if whole, err := download(t, shelf, http.MethodGet); err != nil || whole.Body.Len() != 8<<20 {
		t.Fatalf("%v, %d octets", err, whole.Body.Len())
	}
	if source.reads > 10 {
		t.Errorf("8 Mo lus en %d fois", source.reads)
	}
}

// share — un partage en mémoire : ses lectures sont comptées, et `broken` y est illisible.
type share struct {
	files  map[string]string
	broken string
	reads  int
}

func (source *share) Name() string { return "NAS" }

func (source *share) List(dir string) ([]storage.Entry, error) {
	entries := []storage.Entry{}
	for _, name := range []string{"a.bin", "b.bin"} {
		if content, here := source.files[dir+"/"+name]; here {
			entries = append(entries, storage.Entry{Name: name, Size: int64(len(content))})
		}
	}

	return entries, nil
}

func (source *share) Open(file string) (io.ReadCloser, error) {
	content, here := source.files[file]
	switch {
	case !here:
		return nil, os.ErrNotExist
	case source.broken != "" && strings.HasSuffix(file, source.broken):
		return nil, errors.New("illisible")
	}

	return storage.WithSize(io.NopCloser(&tallied{Reader: strings.NewReader(content), source: source}), int64(len(content))), nil
}

type tallied struct {
	io.Reader
	source *share
}

func (body *tallied) Read(into []byte) (int, error) {
	body.source.reads++

	return body.Reader.Read(into)
}
