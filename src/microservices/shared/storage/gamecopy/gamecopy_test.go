package gamecopy

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"gameflex/storage"
)

func sumOf(data []byte) string {
	sum := sha256.Sum256(data)

	return hex.EncodeToString(sum[:])
}

func write(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatal(err)
	}
}

func quick(t *testing.T) {
	t.Helper()
	first, most, wait := retryFirst, retryMax, patience
	retryFirst, retryMax, patience = time.Millisecond, 5*time.Millisecond, 200*time.Millisecond
	t.Cleanup(func() { retryFirst, retryMax, patience = first, most, wait })
}

// astro — un jeu-dossier : un gros fichier, un petit, un vide, un sous-dossier ; et ce qui n'en est pas (un fichier caché, un
// lien qui sort du jeu).
func astro(t *testing.T) (string, map[string][]byte) {
	t.Helper()
	root := filepath.Join(t.TempDir(), "Astro Bot")
	files := map[string][]byte{
		"eboot.bin":            bytes.Repeat([]byte("0123456789abcdef"), (smallFile+smallFile/2)/16),
		"sce_sys/param.json":   []byte(`{"titleId":"PPSA21564"}`),
		"data/vide.bin":        {},
		"data/niveaux/1-1.dat": bytes.Repeat([]byte("niveau"), 5000),
	}
	for name, data := range files {
		write(t, filepath.Join(root, name), data)
	}
	write(t, filepath.Join(root, ".cache", "x"), []byte("caché"))
	write(t, filepath.Join(filepath.Dir(root), "secret.txt"), []byte("hors du jeu"))
	if err := os.Symlink("../secret.txt", filepath.Join(root, "sortie.txt")); err != nil {
		t.Fatal(err)
	}

	return root, files
}

// QUI PRÊTE : le manifeste d'un dossier dit chaque fichier, sans les cachés ni un lien qui sort du jeu ; celui d'un fichier a
// une ligne. Un chemin qui remonte, un caché ou un lien vers l'extérieur ne se servent pas.
func TestTheManifestSaysWhatAGameIsMadeOf(t *testing.T) {
	root, files := astro(t)
	shelf, err := Local(root)
	if err != nil {
		t.Fatal(err)
	}
	manifest, err := shelf.Manifest()
	if err != nil || !manifest.Folder || manifest.Name != "Astro Bot" || len(manifest.Files) != len(files) {
		t.Fatalf("manifeste = %+v (%v)", manifest, err)
	}
	var total int64
	for _, file := range manifest.Files {
		if data, known := files[file.Path]; !known || file.Size != int64(len(data)) || file.Modified == 0 {
			t.Fatalf("fichier = %+v", file)
		}
		total += file.Size
	}
	if manifest.Size != total {
		t.Fatalf("poids = %d, attendu %d", manifest.Size, total)
	}
	for _, path := range []string{"../secret.txt", ".cache/x", "sortie.txt", "data", "absent.bin", "", "/etc/passwd"} {
		if file, err := shelf.Stat(path); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%q se sert : %+v (%v)", path, file, err)
		}
	}

	single, err := Local(filepath.Join(root, "eboot.bin"))
	if err != nil {
		t.Fatal(err)
	}
	if one, err := single.Manifest(); err != nil || one.Folder || len(one.Files) != 1 || one.Files[0].Path != "eboot.bin" {
		t.Fatalf("un jeu d'un fichier = %+v (%v)", one, err)
	}
	// Le jeu rangé par un lien garde le nom de la bibliothèque.
	link := filepath.Join(t.TempDir(), "Mon Astro")
	if err := os.Symlink(root, link); err != nil {
		t.Fatal(err)
	}
	linked, err := Local(link)
	if err != nil {
		t.Fatal(err)
	}
	if manifest, err := linked.Manifest(); err != nil || manifest.Name != "Mon Astro" || len(manifest.Files) != len(files) {
		t.Fatalf("un jeu par un lien = %+v (%v)", manifest, err)
	}
}

// counted — un rayon qui compte ses ouvertures.
type counted struct {
	Shelf
	opens int
}

func (shelf *counted) Open(file string, offset int64) (io.ReadCloser, error) {
	shelf.opens++

	return shelf.Shelf.Open(file, offset)
}

// UN FICHIER SE HACHE EN PARTANT : un petit porte son empreinte avec lui ; un gros l'a dès qu'il est parti, sans être relu ;
// repris en route, elle se calcule en le lisant, puis se retient. Changé, il en a une autre.
func TestAFileIsHashedAsItLeaves(t *testing.T) {
	root, files := astro(t)
	local, err := Local(root)
	if err != nil {
		t.Fatal(err)
	}
	shelf, sums := &counted{Shelf: local}, &Sums{}
	get := func(path, span string) *httptest.ResponseRecorder {
		t.Helper()
		file, err := shelf.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		request, recorder := httptest.NewRequest(http.MethodGet, "/", nil), httptest.NewRecorder()
		if span != "" {
			request.Header.Set("Range", span)
		}
		if err := sums.Serve(recorder, request, shelf, file); err != nil {
			t.Fatal(err)
		}

		return recorder
	}
	small := get("sce_sys/param.json", "")
	if small.Code != http.StatusOK || small.Header().Get(SumHeader) != sumOf(files["sce_sys/param.json"]) || !bytes.Equal(small.Body.Bytes(), files["sce_sys/param.json"]) {
		t.Fatalf("un petit fichier = %d %q", small.Code, small.Header().Get(SumHeader))
	}

	shelf.opens = 0
	big := get("eboot.bin", "")
	if big.Header().Get(SumHeader) != "" || !bytes.Equal(big.Body.Bytes(), files["eboot.bin"]) {
		t.Fatalf("un gros fichier : %d octets, empreinte %q", big.Body.Len(), big.Header().Get(SumHeader))
	}
	file, _ := shelf.Stat("eboot.bin")
	if sum, err := sums.Of(context.Background(), shelf, file); err != nil || sum != sumOf(files["eboot.bin"]) || shelf.opens != 1 {
		t.Fatalf("son empreinte = %q (%v), ouvert %d fois", sum, err, shelf.opens)
	}

	*sums = Sums{}
	rest := get("eboot.bin", "bytes=1000000-")
	if rest.Code != http.StatusPartialContent || !bytes.Equal(rest.Body.Bytes(), files["eboot.bin"][1000000:]) ||
		rest.Header().Get("Content-Range") != fmt.Sprintf("bytes 1000000-%d/%d", len(files["eboot.bin"])-1, len(files["eboot.bin"])) {
		t.Fatalf("une reprise = %d, %d octets, %q", rest.Code, rest.Body.Len(), rest.Header().Get("Content-Range"))
	}
	if sum, err := sums.Of(context.Background(), shelf, file); err != nil || sum != sumOf(files["eboot.bin"]) {
		t.Fatalf("après une reprise = %q (%v)", sum, err)
	}
	if again := get("eboot.bin", ""); again.Header().Get(SumHeader) != sumOf(files["eboot.bin"]) {
		t.Fatal("une empreinte connue ne voyage pas avec le fichier")
	}

	changed := append([]byte("!"), files["eboot.bin"][1:]...)
	write(t, filepath.Join(root, "eboot.bin"), changed)
	_ = os.Chtimes(filepath.Join(root, "eboot.bin"), time.Now(), time.Now().Add(time.Hour))
	file, _ = shelf.Stat("eboot.bin")
	if sum, _ := sums.Of(context.Background(), shelf, file); sum != sumOf(changed) {
		t.Fatal("un fichier changé garde l'ancienne empreinte")
	}
}

// plainSource — un partage qui ne sait que lister et lire depuis le début.
type plainSource struct{ root string }

func (source plainSource) Name() string { return "partage" }

func (source plainSource) List(dir string) ([]storage.Entry, error) {
	local, _ := storage.NewLocalSource("partage", source.root)

	return local.List(dir)
}

func (source plainSource) Open(path string) (io.ReadCloser, error) {
	data, err := os.ReadFile(filepath.Join(source.root, path))

	return io.NopCloser(bytes.NewBuffer(data)), err
}

// peer — UN SERVEUR QUI PRÊTE, et ses pannes : `cut` coupe chaque réponse après tant d'octets, `down` ne répond pas, `lie`
// corrompt un fichier tant de fois, `gone` refuse.
type peer struct {
	shelf  Shelf
	sums   Sums
	cut    int64
	down   int
	lie    map[string]int
	gone   bool
	opened []string
	onOpen func(file File, offset int64)
}

func (origin *peer) Manifest(context.Context) (Manifest, error) {
	if origin.gone {
		return Manifest{}, fmt.Errorf("%w: 404", ErrFinal)
	}

	return origin.shelf.Manifest()
}

func (origin *peer) Sum(ctx context.Context, file File) (string, error) {
	return origin.sums.Of(ctx, origin.shelf, file)
}

func (origin *peer) Open(_ context.Context, file File, offset int64) (Stream, error) {
	if origin.gone {
		return Stream{}, fmt.Errorf("%w: 404", ErrFinal)
	}
	if origin.down > 0 {
		origin.down--

		return Stream{}, errors.New("connection refused")
	}
	origin.opened = append(origin.opened, fmt.Sprintf("%s@%d", file.Path, offset))
	if origin.onOpen != nil {
		origin.onOpen(file, offset)
	}
	content, err := origin.shelf.Open(file.Path, offset)
	if err != nil {
		return Stream{}, err
	}
	var body io.Reader = content
	if origin.lie[file.Path] > 0 {
		origin.lie[file.Path]--
		body = bytes.NewReader(bytes.Repeat([]byte("?"), int(file.Size-offset)))
	}
	if origin.cut > 0 {
		body = io.MultiReader(io.LimitReader(body, origin.cut), failing{})
	}

	return Stream{Body: io.NopCloser(body), Offset: offset}, nil
}

type failing struct{}

func (failing) Read([]byte) (int, error) { return 0, io.ErrUnexpectedEOF }

func lent(t *testing.T, root string) *peer {
	t.Helper()
	shelf, err := Local(root)
	if err != nil {
		t.Fatal(err)
	}

	return &peer{shelf: shelf, lie: map[string]int{}}
}

// copied — ce qu'un kernel fait : lire le manifeste, puis copier.
func copied(ctx context.Context, from Origin, target string, options Options) (int64, error) {
	manifest, err := from.Manifest(ctx)
	if err != nil {
		return 0, err
	}

	return Copy(ctx, from, manifest, target, options)
}

func arrived(t *testing.T, target string, files map[string][]byte) {
	t.Helper()
	found := []string{}
	err := filepath.WalkDir(target, func(path string, entry os.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		relative, _ := filepath.Rel(target, path)
		found = append(found, filepath.ToSlash(relative))
		data, err := os.ReadFile(path)
		if err == nil && !bytes.Equal(data, files[filepath.ToSlash(relative)]) {
			t.Errorf("%s est arrivé différent", relative)
		}

		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	expected := []string{}
	for name := range files {
		expected = append(expected, name)
	}
	sort.Strings(found)
	sort.Strings(expected)
	if strings.Join(found, "|") != strings.Join(expected, "|") {
		t.Fatalf("fichiers arrivés = %v, attendus %v", found, expected)
	}
	if left, _ := filepath.Glob(filepath.Join(filepath.Dir(target), ".*")); len(left) != 0 {
		t.Fatalf("la copie a laissé %v", left)
	}
}

// LE JEU ARRIVE ENTIER, vérifié, sans une seconde copie : un dossier avec ses sous-dossiers, un fichier seul sous son nom. La
// progression va de zéro à son poids.
func TestAGameArrivesWhole(t *testing.T) {
	quick(t)
	root, files := astro(t)
	target := filepath.Join(t.TempDir(), "roms", "ps5", "Astro Bot")
	var last, total int64
	written, err := copied(context.Background(), lent(t, root), target, Options{Origin: "a", Step: func(phase string, received, of int64) {
		if phase == "download" {
			if received < last {
				t.Errorf("la progression recule : %d après %d", received, last)
			}
			last, total = received, of
		}
	}})
	if err != nil || written != total || last != total {
		t.Fatalf("copie = %d (%v), progression %d/%d", written, err, last, total)
	}
	arrived(t, target, files)

	file := filepath.Join(t.TempDir(), "roms", "nes", "Mario.nes")
	if _, err := copied(context.Background(), lent(t, filepath.Join(root, "data/niveaux/1-1.dat")), file, Options{Origin: "b"}); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(file); err != nil || !bytes.Equal(data, files["data/niveaux/1-1.dat"]) {
		t.Fatalf("un jeu d'un fichier : %d octets (%v)", len(data), err)
	}
}

// UNE COUPURE SE REPREND OÙ ELLE EST : le fichier en route repart de ce qui est descendu, un fichier coché ne se redescend
// jamais ; une origine éteinte un moment aussi.
func TestACutResumesWhereItWas(t *testing.T) {
	quick(t)
	root, files := astro(t)
	origin := lent(t, root)
	origin.cut, origin.down = 1<<20, 2
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	if _, err := copied(context.Background(), origin, target, Options{Origin: "a"}); err != nil {
		t.Fatal(err)
	}
	arrived(t, target, files)
	offsets, seen := []string{}, map[string]bool{}
	for _, opened := range origin.opened {
		if seen[opened] {
			t.Fatalf("%s demandé deux fois", opened)
		}
		seen[opened] = true
		if strings.HasPrefix(opened, "eboot.bin@") {
			offsets = append(offsets, strings.TrimPrefix(opened, "eboot.bin@"))
		}
	}
	if strings.Join(offsets, ",") != "0,1048576,2097152,3145728,4194304,5242880" {
		t.Fatalf("les reprises du gros fichier : %v", offsets)
	}
}

// UNE ORIGINE PERDUE ARRÊTE LA COPIE SANS RIEN PERDRE : relancée, même par un kernel redémarré, elle ne redemande que ce qui
// manque ; ce qui a changé chez l'origine depuis redescend.
func TestAStoppedCopyIsTakenUpLater(t *testing.T) {
	quick(t)
	root, files := astro(t)
	origin := lent(t, root)
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	// Tout se passe bien jusqu'au gros fichier, coupé une fois pour toutes après un mégaoctet.
	origin.onOpen = func(file File, offset int64) {
		if file.Path == "eboot.bin" {
			origin.cut = 1 << 20
			if offset > 0 {
				origin.cut, origin.down = 0, 1<<30
			}
		}
	}
	_, err := copied(context.Background(), origin, target, Options{Origin: "a"})
	var stopped *Interrupted
	if !errors.As(err, &stopped) {
		t.Fatalf("une origine perdue = %v", err)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatal("un demi-jeu est dans la bibliothèque")
	}

	// Le kernel redémarre, l'origine revient ; un petit fichier a changé chez elle.
	again := lent(t, root)
	files["sce_sys/param.json"] = []byte(`{"titleId":"PPSA21564","version":"01.002"}`)
	write(t, filepath.Join(root, "sce_sys/param.json"), files["sce_sys/param.json"])
	if _, err := copied(context.Background(), again, target, Options{Origin: "a"}); err != nil {
		t.Fatal(err)
	}
	arrived(t, target, files)
	asked := strings.Join(again.opened, ",")
	if strings.Contains(asked, "niveaux") || strings.Contains(asked, "eboot.bin@0") || !strings.Contains(asked, "param.json@0") {
		t.Fatalf("redemandé à la reprise : %s", asked)
	}
}

// CE QUI EST DESCENDU SE HACHE UNE FOIS : une coupure ne le fait pas relire (un fichier de 60 Go sur une liaison qui saute se
// relirait à chaque fois), un redémarrage si. Le début du fichier, changé sur le disque pendant l'arrêt, le montre : vu, le
// fichier redescend.
func TestWhatArrivedIsReadAgainOnlyAfterARestart(t *testing.T) {
	quick(t)
	root, files := astro(t)
	console := filepath.Join(t.TempDir(), "ps5")
	target := filepath.Join(console, "Astro Bot")
	spoil := func() {
		part, err := os.OpenFile(filepath.Join(workspace(target), "parts", "eboot.bin"), os.O_WRONLY, 0)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = part.WriteAt([]byte("!"), 0)
		part.Close()
	}
	starts := func(origin *peer) int {
		return strings.Count(strings.Join(origin.opened, ",")+",", "eboot.bin@0,")
	}

	origin := lent(t, root)
	origin.cut = 2 << 20
	origin.onOpen = func(file File, offset int64) {
		if file.Path == "eboot.bin" && offset > 0 {
			spoil()
		}
	}
	if _, err := copied(context.Background(), origin, target, Options{Origin: "a"}); err != nil || starts(origin) != 1 {
		t.Fatalf("une coupure = %v, demandé %v", err, origin.opened)
	}
	if err := os.RemoveAll(target); err != nil {
		t.Fatal(err)
	}

	lost := lent(t, root)
	lost.cut = 2 << 20
	lost.onOpen = func(file File, _ int64) {
		if file.Path == "eboot.bin" {
			lost.down = 1 << 30
		}
	}
	if _, err := copied(context.Background(), lost, target, Options{Origin: "a"}); err == nil {
		t.Fatal("la copie devait s'arrêter")
	}
	spoil()
	again := lent(t, root)
	if _, err := copied(context.Background(), again, target, Options{Origin: "a"}); err != nil || starts(again) != 1 || !strings.Contains(strings.Join(again.opened, ","), "eboot.bin@2097152") {
		t.Fatalf("après un redémarrage = %v, demandé %v", err, again.opened)
	}
	arrived(t, target, files)
}

// LE MÊME JEU D'UNE AUTRE ORIGINE repart de rien ; une copie annulée s'efface ; un jeu qui n'est plus là s'arrête tout de suite.
func TestAnotherOriginACancelAndARefusal(t *testing.T) {
	quick(t)
	root, files := astro(t)
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	stuck := lent(t, root)
	stuck.onOpen = func(File, int64) { stuck.down = 1 << 30 }
	if _, err := copied(context.Background(), stuck, target, Options{Origin: "a"}); err == nil {
		t.Fatal("la copie devait s'arrêter")
	}
	other := lent(t, root)
	if _, err := copied(context.Background(), other, target, Options{Origin: "b"}); err != nil {
		t.Fatal(err)
	}
	if len(other.opened) != 3 {
		t.Fatalf("d'une autre origine, tout redescend : %v", other.opened)
	}
	arrived(t, target, files)

	ctx, cancel := context.WithCancel(context.Background())
	stopped := lent(t, root)
	stopped.onOpen = func(File, int64) { cancel() }
	elsewhere := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	if _, err := copied(ctx, stopped, elsewhere, Options{Origin: "a"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("une copie annulée = %v", err)
	}
	if _, err := os.Stat(filepath.Dir(elsewhere)); !os.IsNotExist(err) {
		t.Fatal("une copie annulée a laissé son dossier")
	}

	refused := lent(t, root)
	refused.gone = true
	started := time.Now()
	if _, err := copied(context.Background(), refused, elsewhere, Options{Origin: "a"}); !errors.Is(err, ErrFinal) || time.Since(started) > 100*time.Millisecond {
		t.Fatalf("un jeu qui n'est plus là = %v après %s", err, time.Since(started))
	}
}

// UNE EMPREINTE FAUSSE fait redescendre le fichier une fois ; fausse deux fois, l'erreur le nomme et rien n'entre dans la
// bibliothèque.
func TestAWrongChecksumIsBroughtAgainOnce(t *testing.T) {
	quick(t)
	root, files := astro(t)
	origin := lent(t, root)
	origin.lie["eboot.bin"] = 1
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	if _, err := copied(context.Background(), origin, target, Options{Origin: "a"}); err != nil {
		t.Fatal(err)
	}
	arrived(t, target, files)

	origin.lie["eboot.bin"] = 2
	elsewhere := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	if _, err := copied(context.Background(), origin, elsewhere, Options{Origin: "a"}); !errors.Is(err, ErrDamaged) || !strings.Contains(err.Error(), "eboot.bin") {
		t.Fatalf("deux empreintes fausses = %v", err)
	}
	if _, err := os.Stat(elsewhere); !os.IsNotExist(err) {
		t.Fatal("un jeu faux est dans la bibliothèque")
	}
}

// liar — un manifeste hostile.
type liar struct {
	Origin
	manifest Manifest
}

func (origin liar) Manifest(context.Context) (Manifest, error) { return origin.manifest, nil }

// UN MANIFESTE VIENT D'UN AUTRE SERVEUR : ce qui sortirait du jeu, se répéterait ou ne dirait rien est refusé avant d'écrire.
func TestAHostileManifestIsRefused(t *testing.T) {
	root, _ := astro(t)
	console := filepath.Join(t.TempDir(), "ps5")
	for _, files := range [][]File{
		nil, {{Path: "../../databases/gameflex.db", Size: 1}}, {{Path: "/etc/cron.d/x", Size: 1}}, {{Path: `a\..\b`, Size: 1}}, {{Path: "", Size: 1}},
		{{Path: "a", Size: 1}, {Path: "a", Size: 1}}, {{Path: "a", Size: -1}},
	} {
		if _, err := copied(context.Background(), liar{lent(t, root), Manifest{Folder: true, Files: files}}, filepath.Join(console, "Jeu"), Options{}); err == nil {
			t.Errorf("accepté : %+v", files)
		}
	}
	if _, err := copied(context.Background(), liar{lent(t, root), Manifest{Files: []File{{Path: "a"}, {Path: "b"}}}}, filepath.Join(console, "Jeu"), Options{}); err == nil {
		t.Error("deux fichiers sans dossier acceptés")
	}
	// LA PLACE SE DEMANDE AVANT LE PREMIER OCTET : un jeu plus gros que le disque ne descend pas, et ne laisse rien.
	huge := liar{lent(t, root), Manifest{Files: []File{{Path: "Jeu.pkg", Size: 1 << 60}}}}
	if _, err := copied(context.Background(), huge, filepath.Join(console, "Jeu.pkg"), Options{}); !errors.Is(err, ErrNoRoom) {
		t.Errorf("un jeu plus gros que le disque = %v", err)
	}
	if _, err := os.Stat(console); !os.IsNotExist(err) {
		t.Fatal("un manifeste refusé a laissé un dossier")
	}
}

// UNE RESSOURCE EXTERNE SE COPIE DE MÊME, sans archive : un partage qui ne sait lire que depuis le début ; et un nom que ce
// disque refuse se change.
func TestAnExternalResourceIsCopiedFileByFile(t *testing.T) {
	quick(t)
	share := t.TempDir()
	write(t, filepath.Join(share, "ps1/Tekken: 3/Tekken: 3.cue"), []byte("FILE"))
	write(t, filepath.Join(share, "ps1/Tekken: 3/pistes/01.bin"), bytes.Repeat([]byte("x"), 100_000))
	write(t, filepath.Join(share, "ps1/Tekken: 3/.DS_Store"), []byte("caché"))
	shelf, err := FromSource(plainSource{root: share}, "ps1/Tekken: 3", true, "res:4")
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(t.TempDir(), "ps1", "Tekken_ 3")
	if _, err := copied(context.Background(), Shelved(shelf), target, Options{Origin: "res:4", Rename: func(name string) string { return strings.ReplaceAll(name, ":", "_") }}); err != nil {
		t.Fatal(err)
	}
	arrived(t, target, map[string][]byte{"Tekken_ 3.cue": []byte("FILE"), "pistes/01.bin": bytes.Repeat([]byte("x"), 100_000)})

	stream, err := Shelved(shelf).Open(context.Background(), File{Path: "pistes/01.bin", Size: 100_000}, 99_990)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Body.Close()
	if rest, err := io.ReadAll(stream.Body); err != nil || len(rest) != 10 || stream.Offset != 99_990 {
		t.Fatalf("une reprise sur un partage = %d octets (%v)", len(rest), err)
	}
}

// packing — un pair qui rend aussi ses petits fichiers par paquets : `packed`, ce qui lui est demandé ; `cutPack` coupe le
// premier paquet après tant d'octets, et `dies` ne revient plus ensuite ; `spoiled` arrive abîmé, `skipped` est sauté.
type packing struct {
	*peer
	packed           [][]File
	cutPack          int64
	dies             bool
	spoiled, skipped string
}

func (origin *packing) Pack(ctx context.Context, files []File) (io.ReadCloser, error) {
	if origin.down > 0 {
		origin.down--

		return nil, errors.New("connection refused")
	}
	origin.packed = append(origin.packed, files)
	paths := []string{}
	for _, file := range files {
		if file.Path != origin.skipped {
			paths = append(paths, file.Path)
		}
	}
	var pack bytes.Buffer
	if err := WritePack(ctx, &pack, origin.shelf, paths); err != nil {
		return nil, err
	}
	sent := pack.Bytes()
	if at := bytes.Index(sent, []byte(`"path":"`+origin.spoiled+`"`)); at >= 0 {
		sent[at+bytes.IndexByte(sent[at:], '\n')+1] ^= 0xff
	}
	if origin.cutPack > 0 {
		cut := origin.cutPack
		origin.cutPack = 0
		if origin.dies {
			origin.down = 1 << 30
		}

		return io.NopCloser(io.MultiReader(io.LimitReader(bytes.NewReader(sent), cut), failing{})), nil
	}

	return io.NopCloser(bytes.NewReader(sent)), nil
}

// LES PETITS FICHIERS VOYAGENT ENSEMBLE : 2 500 fichiers en trois demandes, pas en 2 500 ; un paquet coupé ne fait redemander
// que ce qui n'est pas arrivé ; un fichier abîmé ou sauté se redemande seul. Le gros a sa demande à lui.
func TestSmallFilesTravelTogether(t *testing.T) {
	quick(t)
	root := filepath.Join(t.TempDir(), "Astro Bot")
	files := map[string][]byte{"eboot.bin": bytes.Repeat([]byte("0123456789abcdef"), (smallFile+16)/16)}
	for index := range 2500 {
		files[fmt.Sprintf("data/%02d/fichier n°%d.bin", index%40, index)] = []byte(strings.Repeat(fmt.Sprint(index, "\n"), index%50))
	}
	for name, data := range files {
		write(t, filepath.Join(root, name), data)
	}
	origin := &packing{peer: lent(t, root), cutPack: 100_000, spoiled: "data/07/fichier n°1207.bin", skipped: "data/08/fichier n°1208.bin"}
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	var last, total int64
	if _, err := copied(context.Background(), origin, target, Options{Origin: "a", Step: func(phase string, received, of int64) {
		if phase == "download" {
			last, total = received, of
		}
	}}); err != nil {
		t.Fatal(err)
	}
	arrived(t, target, files)
	if last != total || total == 0 {
		t.Fatalf("progression finale = %d/%d", last, total)
	}
	if len(origin.packed) != 4 || len(origin.packed[0]) != packFiles || len(origin.packed[1]) >= packFiles || origin.packed[1][0].Path == origin.packed[0][0].Path {
		sizes := []int{}
		for _, pack := range origin.packed {
			sizes = append(sizes, len(pack))
		}
		t.Fatalf("paquets demandés : %v", sizes)
	}
	alone := append([]string{}, origin.opened...)
	sort.Strings(alone)
	if strings.Join(alone, "|") != "data/07/fichier n°1207.bin@0|data/08/fichier n°1208.bin@0|eboot.bin@0" {
		t.Fatalf("demandés seuls : %v", alone)
	}
}

// UN PAQUET REPREND APRÈS UN REDÉMARRAGE comme le reste, un essai d'avant compris ; une réponse illisible n'écrit rien.
func TestAPackIsTakenUpLater(t *testing.T) {
	quick(t)
	root, files := astro(t)
	target := filepath.Join(t.TempDir(), "ps5", "Astro Bot")
	lost := &packing{peer: lent(t, root), cutPack: 200, dies: true}
	var stopped *Interrupted
	if _, err := copied(context.Background(), lost, target, Options{Origin: "a"}); !errors.As(err, &stopped) || len(lost.opened) != 0 {
		t.Fatalf("un pair perdu en plein paquet = %v, demandé seul %v", err, lost.opened)
	}
	// Ce fichier avait commencé à descendre seul : ses octets sont comptés, et ne doivent pas l'être deux fois.
	write(t, filepath.Join(workspace(target), "parts", "data/niveaux/1-1.dat"), files["data/niveaux/1-1.dat"][:1000])

	again := &packing{peer: lent(t, root)}
	var last, total int64
	if _, err := copied(context.Background(), again, target, Options{Origin: "a", Step: func(phase string, received, of int64) {
		if phase == "download" {
			last, total = received, of
		}
	}}); err != nil {
		t.Fatal(err)
	}
	arrived(t, target, files)
	if last != total {
		t.Fatalf("progression finale = %d/%d", last, total)
	}

	for _, sent := range []string{"<html>", `{"path":"x","size":-1}` + "\n", `{"path":"x","size":99999999}` + "\n", `{"path":"x","size":10}` + "\ncourt"} {
		if err := readPack(strings.NewReader(sent), func(File, []byte) error { return nil }); err == nil {
			t.Errorf("accepté : %q", sent)
		}
	}
}

// CE QUI EST DÉJÀ DESCENDU SE DIT, ET S'EFFACE SI ON LE DEMANDE (issue #185) : une copie arrêtée se retrouve par ce qui désigne
// son jeu ; celle qui descend n'est ni comptée ni effacée ; celle d'un autre jeu reste.
func TestAStoppedCopyIsSaidAndForgotten(t *testing.T) {
	quick(t)
	root, files := astro(t)
	whole := int64(0)
	for _, content := range files {
		whole += int64(len(content))
	}
	console := filepath.Join(t.TempDir(), "roms", "ps5")
	stopped := func(name, origin string) {
		t.Helper()
		from := lent(t, root)
		from.cut = 1000
		from.onOpen = func(File, int64) { from.down = 1 << 20 }
		if _, err := copied(context.Background(), from, filepath.Join(console, name), Options{Origin: origin}); err == nil {
			t.Fatal("la copie devait s'arrêter en route")
		}
	}
	stopped("Astro Bot", "marc|ps5|astro")
	stopped("Autre: jeu", "marc|ps5|autre")
	if err := os.WriteFile(filepath.Join(console, ".quelque chose.part"), nil, 0o644); err != nil {
		t.Fatal(err)
	}

	paused := PausedIn(console)
	if held := paused["marc|ps5|astro"]; len(paused) != 2 || held.Total != whole || held.Received < 1000 || held.Received >= whole {
		t.Fatalf("les copies arrêtées : %+v, le jeu pèse %d", paused, whole)
	}

	busy.Store(filepath.Join(console, "Astro Bot"), true)
	if held, there := PausedIn(console)["marc|ps5|astro"]; there {
		t.Errorf("une copie qui descend passe pour arrêtée : %+v", held)
	}
	if err := Discard(console, "marc|ps5|astro"); !errors.Is(err, ErrBusy) {
		t.Errorf("effacer une copie qui descend : %v, attendu ErrBusy", err)
	}
	busy.Delete(filepath.Join(console, "Astro Bot"))

	if err := Discard(console, "marc|ps5|astro"); err != nil {
		t.Fatal(err)
	}
	if paused := PausedIn(console); len(paused) != 1 || paused["marc|ps5|autre"].Total != whole {
		t.Fatalf("après l'effacement : %+v", paused)
	}
	if err := Discard(console, "marc|ps5|astro"); err != nil {
		t.Errorf("rien à effacer : %v", err)
	}
	if _, err := copied(context.Background(), lent(t, root), filepath.Join(console, "Astro Bot"), Options{Origin: "marc|ps5|astro"}); err != nil {
		t.Errorf("la même copie, redemandée ensuite : %v", err)
	}
	if paused := PausedIn(filepath.Join(console, "absente")); len(paused) != 0 {
		t.Errorf("une console sans dossier : %+v", paused)
	}
}
