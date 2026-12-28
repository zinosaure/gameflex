package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// fakeLibretro — les dépôts de libretro, fabriqués : la liste d'un dossier (l'API de GitHub) et ses images. « A -> B » est un
// alias, que GitHub donne comme un texte. Compte les requêtes ; `refused`, quand il est là et vrai, refuse les listes, la limite
// de GitHub atteinte.
func fakeLibretro(t *testing.T, names map[string][]string, refused ...*atomic.Bool) *atomic.Int32 {
	t.Helper()
	requests := &atomic.Int32{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/"), "/")
		system := strings.ReplaceAll(parts[1], "_", " ")
		if parts[0] == "lists" {
			if len(refused) > 0 && refused[0].Load() {
				http.Error(w, `{"message":"API rate limit exceeded"}`, http.StatusForbidden)
				return
			}
			listed, found := names[system+"/"+strings.TrimPrefix(parts[len(parts)-1], "HEAD:")]
			if !found {
				http.NotFound(w, r)
				return
			}
			tree := []map[string]string{{"path": "LISEZ-MOI.md", "mode": "100644"}}
			for _, name := range listed {
				name, _, alias := strings.Cut(name, " -> ")
				tree = append(tree, map[string]string{"path": name + ".png", "mode": map[bool]string{false: "100644", true: "120000"}[alias]})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"tree": tree, "truncated": false})
			return
		}
		folder, file := parts[3], parts[4]
		for _, listed := range names[system+"/"+folder] {
			name, target, alias := strings.Cut(listed, " -> ")
			if name+".png" != file {
				continue
			}
			if alias {
				fmt.Fprintf(w, "%s.png", target)
				return
			}
			picture := image.NewNRGBA(image.Rect(0, 0, 600, 800))
			for index := range picture.Pix {
				picture.Pix[index] = 200
			}
			picture.Set(0, 0, color.NRGBA{1, 2, 3, 255})
			_ = png.Encode(w, picture)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(server.Close)
	lists, files := libretroLists, libretroFiles
	libretroLists, libretroFiles = server.URL+"/lists", server.URL+"/files"
	t.Cleanup(func() { libretroLists, libretroFiles = lists, files })
	forgetLibretroLists()

	return requests
}

// forgetLibretroLists — rien en mémoire, GitHub ne se repose pas : un kernel qui démarre.
func forgetLibretroLists() {
	indexesMutex.Lock()
	defer indexesMutex.Unlock()
	indexes, indexesRest = map[string]*libretroNames{}, time.Time{}
}

func rom(t *testing.T, name string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte("rom "+name), 0o644); err != nil {
		t.Fatal(err)
	}

	return path
}

func TestACoverIsFoundByItsCanonicalName(t *testing.T) {
	fakeLibretro(t, map[string][]string{
		"Nintendo - Super Nintendo Entertainment System/Named_Boxarts": {"7th Saga, The (USA)", "Super Metroid (Japan, USA) (En,Ja)", "Tom & Jerry (USA)"},
	})
	root := t.TempDir()
	game := rom(t, "7th Saga, The (USA).sfc")

	path, err := Image(context.Background(), onRoot(root), nil, "snes", game, "ref", KindCover, 512)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(path, filepath.Join("libretro", "cover-512.jpg")) || !strings.Contains(path, filepath.Join("metadata", "snes", "crc-")) {
		t.Fatalf("path = %s", path)
	}
	state := readLibretroSource(filepath.Dir(path))
	if got := state.Images[KindCover]; got.Match != "gameid" || got.Name != "7th Saga, The (USA)" {
		t.Fatalf("source.json = %+v", got)
	}

	// « & » se remplace par « _ » dans les noms de libretro ; il y en a qui le gardent.
	path, err = Image(context.Background(), onRoot(root), nil, "snes", rom(t, "Tom & Jerry (USA).sfc"), "ref2", KindCover, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got := readLibretroSource(filepath.Dir(path)).Images[KindCover]; got.Name != "Tom & Jerry (USA)" {
		t.Fatalf("ampersand: %+v", got)
	}
}

// UNE JAQUETTE OU SA RÉDUCTION QU'UNE COUPURE DE COURANT A LAISSÉE À ZÉRO OCTET se refait (`#1028`) : elle passait pour gardée.
func TestACoverEmptiedByAPowerCutComesBack(t *testing.T) {
	fakeLibretro(t, map[string][]string{"Nintendo - Super Nintendo Entertainment System/Named_Boxarts": {"7th Saga, The (USA)"}})
	root, game := t.TempDir(), rom(t, "7th Saga, The (USA).sfc")
	cover := func() string {
		t.Helper()
		path, err := Image(context.Background(), onRoot(root), nil, "snes", game, "ref", KindCover, 512)
		if err != nil {
			t.Fatal(err)
		}
		if content, err := os.ReadFile(path); err != nil || len(content) == 0 {
			t.Fatalf("%s : %d octets, %v", path, len(content), err)
		}

		return path
	}
	reduced := cover()
	for _, emptied := range [][]string{{reduced}, {reduced, filepath.Join(filepath.Dir(reduced), "cover.png")}} {
		for _, path := range emptied {
			if err := os.Truncate(path, 0); err != nil {
				t.Fatal(err)
			}
		}
		cover()
	}
}

// UN ALIAS A L'IMAGE D'UNE AUTRE ÉDITION : il se suit, et l'image arrive.
func TestAnAliasGivesThePictureOfItsEdition(t *testing.T) {
	fakeLibretro(t, map[string][]string{"Nintendo - Nintendo Entertainment System/Named_Boxarts": {
		"Micro Machines (USA) (v1.1) -> Micro Machines (USA) (Unl)", "Micro Machines (USA) (Unl)", "Perdu (USA) -> Nulle part (USA)"}})
	if _, err := Image(context.Background(), onRoot(t.TempDir()), nil, "nes", rom(t, "Micro Machines (USA) (v1.1).nes"), "ref", KindCover, 0); err != nil {
		t.Errorf("l'alias : %v", err)
	}
	if path, err := Image(context.Background(), onRoot(t.TempDir()), nil, "nes", rom(t, "Perdu (USA).nes"), "ref", KindCover, 0); err == nil {
		t.Errorf("un alias qui ne mène à rien a donné %s", path)
	}
	found, err := SearchGameImages(context.Background(), t.TempDir(), nil, "nes", KindCover, "Micro Machines", "", nil)
	if err != nil || len(found.Items) != 1 || found.Items[0].Game != "Micro Machines (USA) (Unl)" {
		t.Errorf("la recherche propose %+v (%v)", found.Items, err)
	}
}

// UNE ABSENCE NOTÉE QUAND LE SITE DE LIBRETRO NE RÉPONDAIT PLUS NE COMPTE PAS (`#1029`), ni la liste vide qu'il a laissée : le
// jeu se redemande, et sa jaquette arrive.
func TestAnAbsenceFromTheFallenSiteIsAskedAgain(t *testing.T) {
	fakeLibretro(t, map[string][]string{"Nintendo - Nintendo 64/Named_Boxarts": {"Doom 64 (USA)"}})
	root, game := t.TempDir(), rom(t, "Doom 64 (USA).z64")
	sourceDir := filepath.Join(gameDirectory(root, "n64", game, "ref"), "libretro")
	list := filepath.Join(root, "cache", "metadata", "sources", "libretro", "Nintendo - Nintendo 64", "Named_Boxarts.txt")
	for path, content := range map[string]string{
		filepath.Join(sourceDir, "source.json"): fmt.Sprintf(`{"source":"libretro","images":{"cover":{"result":"notFound","fetchedAt":%q}}}`, time.Now().Format(time.RFC3339)),
		list:                                    "\n",
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := Image(context.Background(), onRoot(root), nil, "n64", game, "ref", KindCover, 0); err != nil {
		t.Fatal(err)
	}
	if content, _ := os.ReadFile(list); strings.TrimSpace(string(content)) != "Doom 64 (USA)" {
		t.Errorf("la liste gardée : %q", content)
	}
}

// GITHUB REFUSE LES LISTES (sa limite, 60 par heure sans compte) : un jeu qui porte le nom canonique a sa jaquette quand même ;
// les autres attendent, sans la redemander jeu après jeu. Une liste d'avant sert encore.
func TestWithoutTheListTheExactNameStillWorks(t *testing.T) {
	refused := &atomic.Bool{}
	refused.Store(true)
	requests := fakeLibretro(t, map[string][]string{"Nintendo - Nintendo 64/Named_Boxarts": {"Doom 64 (USA)", "Banjo-Kazooie (USA)"}}, refused)
	cover := func(root, name string) error {
		_, err := Image(context.Background(), onRoot(root), nil, "n64", rom(t, name), "ref", KindCover, 0)

		return err
	}
	root := t.TempDir()
	if err := cover(root, "Doom 64 (USA).z64"); err != nil {
		t.Errorf("le nom canonique : %v", err)
	}
	if got := requests.Load(); got != 2 {
		t.Errorf("%d requêtes, attendu 2 (la liste refusée, l'image)", got)
	}
	if err := cover(root, "Banjo Kazooie.z64"); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("un nom approchant sans la liste : %v", err)
	}
	if got := requests.Load(); got != 3 {
		t.Errorf("%d requêtes, attendu 3 : la liste ne se redemande pas aussitôt", got)
	}

	// La liste lue, puis vieille de huit jours et refusée : elle sert.
	refused.Store(false)
	forgetLibretroLists()
	other := t.TempDir()
	if err := cover(other, "Banjo Kazooie.z64"); err != nil {
		t.Fatal(err)
	}
	refused.Store(true)
	forgetLibretroLists()
	timeNow = func() time.Time { return time.Now().Add(8 * 24 * time.Hour) }
	t.Cleanup(func() { timeNow = time.Now })
	if err := cover(other, "Doom64.z64"); err != nil {
		t.Errorf("la liste d'avant ne sert pas : %v", err)
	}
}

// UNE JAQUETTE QUE PERSONNE N'ATTEND PLUS (une grille qu'on fait défiler vite) n'est pas notée en erreur : elle arrive à la
// demande suivante, et non une heure plus tard.
func TestAForsakenCoverIsNotAnError(t *testing.T) {
	fakeLibretro(t, map[string][]string{"Nintendo - Nintendo 64/Named_Boxarts": {"Doom 64 (USA)"}})
	root, game := t.TempDir(), rom(t, "Doom 64 (USA).z64")
	gone, leave := context.WithCancel(context.Background())
	leave()
	if _, err := Image(gone, onRoot(root), nil, "n64", game, "ref", KindCover, 0); err == nil {
		t.Fatal("une image est arrivée à personne")
	}
	if _, err := Image(context.Background(), onRoot(root), nil, "n64", game, "ref", KindCover, 0); err != nil {
		t.Fatalf("redemandée : %v", err)
	}
}

func TestALooseNameFindsTheBestEdition(t *testing.T) {
	fakeLibretro(t, map[string][]string{
		"Nintendo - Nintendo 64/Named_Boxarts": {"Banjo-Kazooie (Europe) (En,Fr,De)", "Banjo-Kazooie (USA)", "Banjo-Kazooie (USA) (Beta)"},
	})
	path, err := Image(context.Background(), onRoot(t.TempDir()), nil, "n64", rom(t, "Banjo Kazooie.z64"), "ref", KindCover, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got := readLibretroSource(filepath.Dir(path)).Images[KindCover]; got.Name != "Banjo-Kazooie (USA)" || got.Match != "title+platform" {
		t.Fatalf("source.json = %+v", got)
	}

	// La région du fichier l'emporte.
	path, err = Image(context.Background(), onRoot(t.TempDir()), nil, "n64", rom(t, "Banjo-Kazooie (Europe).z64"), "ref", KindCover, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got := readLibretroSource(filepath.Dir(path)).Images[KindCover]; got.Name != "Banjo-Kazooie (Europe) (En,Fr,De)" {
		t.Fatalf("region: %+v", got)
	}
}

func TestAnAbsentImageIsNotAskedAgainForAMonth(t *testing.T) {
	requests := fakeLibretro(t, map[string][]string{"Nintendo - Nintendo 64/Named_Boxarts": {"Doom 64 (USA)"}})
	root := t.TempDir()
	game := rom(t, "Inconnu.z64")

	for round := 0; round < 2; round++ {
		if _, err := Image(context.Background(), onRoot(root), nil, "n64", game, "ref", KindCover, 0); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("round %d: err = %v", round, err)
		}
	}
	if got := requests.Load(); got != 1 {
		t.Fatalf("%d requests, want 1 (the index)", got)
	}

	// Trente jours plus tard, on redemande.
	timeNow = func() time.Time { return time.Now().Add(31 * 24 * time.Hour) }
	t.Cleanup(func() { timeNow = time.Now })
	forgetLibretroLists()
	_, _ = Image(context.Background(), onRoot(root), nil, "n64", game, "ref", KindCover, 0)
	if got := requests.Load(); got != 2 {
		t.Fatalf("%d requests after a month, want 2", got)
	}
}

func TestAConsoleWithoutLibretroFolderHasNoCover(t *testing.T) {
	requests := fakeLibretro(t, nil)
	if _, err := Image(context.Background(), onRoot(t.TempDir()), nil, "switch", rom(t, "Zelda.nsp"), "ref", KindCover, 0); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("err = %v", err)
	}
	if requests.Load() != 0 {
		t.Fatal("a console without folder asked the site")
	}
}

func TestLooseTitles(t *testing.T) {
	for _, pair := range [][2]string{
		{"7th Saga, The (USA)", "the7thsaga"},
		{"Banjo-Kazooie (USA) [!]", "banjokazooie"},
		{"Pokémon - Version Rouge (France)", "pokémonversionrouge"},
	} {
		if got := looseTitle(pair[0]); got != pair[1] {
			t.Errorf("looseTitle(%q) = %q, want %q", pair[0], got, pair[1])
		}
	}
}
