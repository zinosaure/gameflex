package metadata

import (
	"context"
	"errors"
	"fmt"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
)

const snesSystem = "Nintendo - Super Nintendo Entertainment System"

// fakeCheats — le dossier `cht/` fabriqué : la liste de chaque système (l'API des arbres) et ses fichiers. 404 pour un
// système absent ou un fichier absent. Compte les demandes de liste.
func fakeCheats(t *testing.T, listings map[string][]string, files map[string]string) *atomic.Int32 {
	t.Helper()
	listed := &atomic.Int32{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if system, found := strings.CutPrefix(r.URL.Path, "/trees/master:cht/"); found {
			listed.Add(1)
			names, found := listings[system]
			if !found {
				http.NotFound(w, r)
				return
			}
			tree := `{"sha":"x","tree":[{"path":"README.md","type":"blob"}`
			for _, name := range names {
				tree += `,{"path":"` + name + `","type":"blob"}`
			}
			w.Write([]byte(tree + `],"truncated":false}`))
			return
		}
		content, found := files[strings.TrimPrefix(r.URL.Path, "/raw/")]
		if !found {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte(content))
	}))
	t.Cleanup(server.Close)
	previousTrees, previousBase := libretroCheatsTrees, libretroCheatsBase
	libretroCheatsTrees, libretroCheatsBase = server.URL+"/trees", server.URL+"/raw"
	t.Cleanup(func() { libretroCheatsTrees, libretroCheatsBase = previousTrees, previousBase })

	return listed
}

// LA VERSION PAR SON EMPREINTE : un fichier mal nommé a les codes de sa version, le fichier du nom et ceux des
// appareils, jamais ceux d'une autre version (« (Rev 1) », « (Japan) »). La liste est gardée.
func TestCheatsOfTheExactVersionByCRC(t *testing.T) {
	game := rom(t, "Mal nommé.sfc")
	content, _ := os.ReadFile(game)
	crc := romCRC32(string(content))
	fakeDatabase(t, map[string]string{
		"developer/" + snesSystem + ".dat": fieldDat(snesSystem, "developer", [3]string{"Super Mario World (USA)", "Nintendo EAD", crc}),
	})
	listed := fakeCheats(t, map[string][]string{snesSystem: {
		"Super Mario World (Japan).cht",
		"Super Mario World (USA) (Action Replay).cht",
		"Super Mario World (USA) (Game Genie).cht",
		"Super Mario World (USA) (Rev 1).cht",
		"Super Mario World (USA).cht",
	}}, map[string]string{
		snesSystem + "/Super Mario World (USA) (Action Replay).cht": "AR",
		snesSystem + "/Super Mario World (USA) (Game Genie).cht":    "GG",
		snesSystem + "/Super Mario World (USA).cht":                 "USA",
	})
	root := t.TempDir()

	got, err := LibretroCheats(context.Background(), root, "snes", game, "ref", "")
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"AR", "GG", "USA"}; !reflect.DeepEqual(asStrings(got), want) {
		t.Fatalf("got %q, want %q", asStrings(got), want)
	}
	if _, err := LibretroCheats(context.Background(), root, "snes", game, "ref", ""); err != nil || listed.Load() != 1 {
		t.Fatalf("the listing is asked again: %d requests, %v", listed.Load(), err)
	}
	if _, err := os.Stat(filepath.Join(root, "cache", "metadata", "sources", "libretro-database", "cht", snesSystem+".txt")); err != nil {
		t.Fatal(err)
	}
}

// LES CODES DE LA COPIE QU'ON JOUE (`#1057`) : ceux d'une version ne valent pas pour une autre de la même archive.
func TestCheatsOfThePlayedCopy(t *testing.T) {
	game := copiesOf(t, filepath.Join(t.TempDir(), "Super Mario World.zip"), "Super Mario World (J) [b1].sfc", "Super Mario World (USA).sfc")
	fakeDatabase(t, map[string]string{
		"developer/" + snesSystem + ".dat": fieldDat(snesSystem, "developer", [3]string{"Super Mario World (Japan)", "Nintendo EAD", romCRC32("le plus gros")},
			[3]string{"Super Mario World (USA)", "Nintendo EAD", romCRC32("")}),
	})
	fakeCheats(t, map[string][]string{snesSystem: {"Super Mario World (Japan).cht", "Super Mario World (USA).cht"}},
		map[string]string{snesSystem + "/Super Mario World (Japan).cht": "JP", snesSystem + "/Super Mario World (USA).cht": "USA"})
	root := t.TempDir()

	for played, want := range map[string]string{"": "JP", "Super Mario World (USA).sfc": "USA"} {
		if got, err := LibretroCheats(context.Background(), root, "snes", game, "ref", played); err != nil || !reflect.DeepEqual(asStrings(got), []string{want}) {
			t.Errorf("la copie %q : %q, %v ; attendu %q", played, asStrings(got), err, want)
		}
	}
}

// UN NOM IDENTIQUE, quand l'empreinte diffère (l'en-tête d'une NES No-Intro) : le jeu a les codes de ce nom, quelle que
// soit leur casse. Un nom seulement voisin (GoodNES) n'en a pas, et rien n'est demandé au dépôt pour lui.
func TestCheatsByAnIdenticalNameOnly(t *testing.T) {
	fakeDatabase(t, map[string]string{
		"developer/" + nesSystem + ".dat": fieldDat(nesSystem, "developer", [3]string{"Kid Icarus (USA, Europe)", "Nintendo R&D1", "0BADBEEF"}),
	})
	listed := fakeCheats(t, map[string][]string{nesSystem: {"Kid Icarus (usa, europe).cht"}}, map[string]string{
		nesSystem + "/Kid Icarus (usa, europe).cht": "KI",
	})
	root := t.TempDir()

	got, err := LibretroCheats(context.Background(), root, "nes", rom(t, "Kid Icarus (USA, Europe).nes"), "ref", "")
	if err != nil || !reflect.DeepEqual(asStrings(got), []string{"KI"}) {
		t.Fatalf("by its name: %q, %v", asStrings(got), err)
	}

	before := listed.Load()
	if _, err := LibretroCheats(context.Background(), root, "nes", rom(t, "Kid Icarus (U) [!].nes"), "ref", ""); !errors.Is(err, ErrNoCheats) {
		t.Fatalf("a GoodNES name: %v", err)
	}
	if _, err := LibretroCheats(context.Background(), root, "nope", rom(t, "Jeu.bin"), "ref", ""); !errors.Is(err, ErrNoCheats) {
		t.Fatalf("an unknown console: %v", err)
	}
	if listed.Load() != before {
		t.Fatalf("the repository was asked for an unknown version")
	}
}

// UN SYSTÈME SANS DOSSIER DE CODES, ou une version sans fichier : ErrNoCheats, et la liste vide est gardée.
func TestNoCheatsForASystemWithoutFolder(t *testing.T) {
	game := rom(t, "Kid Icarus (USA, Europe).nes")
	fakeDatabase(t, map[string]string{
		"developer/" + nesSystem + ".dat": fieldDat(nesSystem, "developer", [3]string{"Kid Icarus (USA, Europe)", "Nintendo R&D1", "0BADBEEF"}),
	})
	listed := fakeCheats(t, map[string][]string{}, nil)
	root := t.TempDir()

	for range 2 {
		if _, err := LibretroCheats(context.Background(), root, "nes", game, "ref", ""); !errors.Is(err, ErrNoCheats) {
			t.Fatalf("no folder: %v", err)
		}
	}
	if listed.Load() != 1 {
		t.Fatalf("%d listing requests, want 1", listed.Load())
	}
}

const ps1System = "Sony - PlayStation"

const pspSystem = "Sony - PlayStation Portable"

// UNE PS1 PAR SON NUMÉRO DE SÉRIE, DANS LE `.dat` REDUMP (trouvé par le porteur le 2026-12-08) : la version française de
// *Final Fantasy VII*, que le `.dat` psxdatacenter de la fiche appelle « (Europe) (Disc 1 of 3) » ; *CTR*, dont le
// `.cht` n'a pas la liste des langues ; *Jackie Chan*, dont deux versions partagent le numéro de série. Deux versions
// qui ne diffèrent que par leurs langues ne prennent pas un `.cht` qui les a retirées.
func TestCheatsOfAPS1VersionInTheRedumpDat(t *testing.T) {
	redump := func(name, serial string) string {
		return "game (\n\tname \"" + name + "\"\n\tserial \"" + serial + "\"\n\trom ( name \"" + name + ".bin\" size 1 crc " +
			fmt.Sprintf("%08X", crc32.ChecksumIEEE([]byte(name))) + " serial \"" + serial + "\" )\n)\n"
	}
	fakeDatabase(t, map[string]string{
		ps1System + ".dat": "game (\n\tname \"Final Fantasy VII (Europe) (Disc 1 of 3)\"\n\tserial \"SCES-00868\"\n)\n",
		"redump/" + ps1System + ".dat": redump("Final Fantasy VII (France) (Disc 1)", "SCES-00868") +
			redump("CTR - Crash Team Racing (Europe) (En,Fr,De,Es,It,Nl)", "SCES-02105") +
			redump("Jackie Chan Stuntmaster (Europe)", "SCES-01444") + redump("Jackie Chan Stuntmaster (Europe) (Recalled)", "SCES-01444") +
			redump("Jeu (Europe) (En,Fr)", "SLES-00001") + redump("Jeu (Europe) (De,It)", "SLES-00002"),
	})
	fakeCheats(t, map[string][]string{ps1System: {
		"CTR - Crash Team Racing (Europe) (Game Buster).cht",
		"Final Fantasy VII (Europe) (Disc 1 of 3).cht",
		"Final Fantasy VII (France) (Disc 1) (Game Buster).cht",
		"Jackie Chan Stuntmaster (Europe) (Recalled) (Game Buster).cht",
		"Jeu (Europe) (Game Buster).cht",
	}}, map[string]string{
		ps1System + "/CTR - Crash Team Racing (Europe) (Game Buster).cht":            "CTR",
		ps1System + "/Final Fantasy VII (Europe) (Disc 1 of 3).cht":                  "psxdatacenter",
		ps1System + "/Final Fantasy VII (France) (Disc 1) (Game Buster).cht":         "FF7 FR",
		ps1System + "/Jackie Chan Stuntmaster (Europe) (Recalled) (Game Buster).cht": "Jackie",
		ps1System + "/Jeu (Europe) (Game Buster).cht":                                "ambigu",
	})
	root := t.TempDir()

	for game, want := range map[string]string{
		"Final Fantasy VII [F] [Disc1of3][SCES-00868].bin":           "FF7 FR",
		"Crash Team Racing [E-F-G-I-N-S] [SCES-02105] [Patched].bin": "CTR",
		"Jackie Chan Stuntmaster [E] [SCES-01444].bin":               "Jackie",
	} {
		got, err := LibretroCheats(context.Background(), root, "ps1", rom(t, game), "ref", "")
		if err != nil || !reflect.DeepEqual(asStrings(got), []string{want}) {
			t.Errorf("%s : %q, %v ; attendu %q", game, asStrings(got), err, want)
		}
	}
	if _, err := LibretroCheats(context.Background(), root, "ps1", rom(t, "Jeu [SLES-00001].bin"), "ref", ""); !errors.Is(err, ErrNoCheats) {
		t.Errorf("deux versions qui ne diffèrent que par leurs langues : %v", err)
	}
}

// LA PSP, PAR SON NUMÉRO DE SÉRIE : ses `.cht` portent le numéro entre crochets, jamais le nom Redump. Deux versions au
// même numéro mènent au même fichier ; un autre numéro du même jeu n'est pas pris.
func TestCheatsOfAPSPVersionBySerial(t *testing.T) {
	redump := func(name, serial string) string {
		return "game (\n\tname \"" + name + "\"\n\tserial \"" + serial + "\"\n\trom ( name \"" + name + ".iso\" size 1 crc " +
			fmt.Sprintf("%08X", crc32.ChecksumIEEE([]byte(name))) + " serial \"" + serial + "\" )\n)\n"
	}
	fakeDatabase(t, map[string]string{
		"redump/" + pspSystem + ".dat": redump("Crisis Core - Final Fantasy VII (Europe) (Fr)", "ULES-01045") +
			redump("Crisis Core - Final Fantasy VII (Europe) (De)", "ULES-01046") +
			redump("Grand Theft Auto - Liberty City Stories (Europe) (En,Fr,De,Es,It)", "ULES-00151") +
			redump("Grand Theft Auto - Liberty City Stories (Europe) (En,Fr,De,Es,It) (v3.00)", "ULES-00151"),
	})
	fakeCheats(t, map[string][]string{pspSystem: {
		"Crisis Core - Final Fantasy VII [EU] [ULES-01045].cht",
		"Crisis Core - Final Fantasy VII [EU] [ULES-01046].cht",
		"Grand Theft Auto - Liberty City Stories (v1.05&v3.00) [EU] [ULES-00151].cht",
	}}, map[string]string{
		pspSystem + "/Crisis Core - Final Fantasy VII [EU] [ULES-01045].cht":                       "CC FR",
		pspSystem + "/Crisis Core - Final Fantasy VII [EU] [ULES-01046].cht":                       "CC DE",
		pspSystem + "/Grand Theft Auto - Liberty City Stories (v1.05&v3.00) [EU] [ULES-00151].cht": "LCS",
	})
	root := t.TempDir()

	for game, want := range map[string]string{
		"Crisis Core - Final Fantasy VII [F] [ULES-01045].iso":                 "CC FR",
		"Grand Theft Auto - Liberty City Stories [E-F-G-I-S] [ULES-00151].iso": "LCS",
	} {
		got, err := LibretroCheats(context.Background(), root, "psp", rom(t, game), "ref", "")
		if err != nil || !reflect.DeepEqual(asStrings(got), []string{want}) {
			t.Errorf("%s : %q, %v ; attendu %q", game, asStrings(got), err, want)
		}
	}
	if _, err := LibretroCheats(context.Background(), root, "psp", rom(t, "Tekken 6 [ULES-01512].iso"), "ref", ""); !errors.Is(err, ErrNoCheats) {
		t.Errorf("un numéro que le .dat ne connaît pas : %v", err)
	}
}

func TestCheatFilesBySerialReadsTheBrackets(t *testing.T) {
	listing := []string{"A [EU] [ULES-01045].cht", "A [EU] [ULES-01046].cht", "A (ULES-01045).cht", "B [ULES-01045].txt"}
	if got, want := cheatFilesBySerial(listing, []string{"ULES01045"}), listing[:1]; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
	if got := cheatFilesBySerial(listing, nil); len(got) != 0 {
		t.Fatalf("sans numéro : %q", got)
	}
}

// UNE COPIE GoodNES, RECONNUE PAR SON CONTENU : son en-tête iNES n'est pas celui de No-Intro, son nom non plus, mais
// l'empreinte de la ROM sans en-tête est celle d'un `.unh` du `.dat` No-Intro. Un hack, au contenu changé, ne l'est pas.
func TestCheatsOfAGoodNESCopyByItsContent(t *testing.T) {
	data := []byte("le programme et les graphismes de la cartouche")
	write := func(name string, header, body []byte) string {
		path := filepath.Join(t.TempDir(), name)
		if err := os.WriteFile(path, append(append([]byte{}, header...), body...), 0o644); err != nil {
			t.Fatal(err)
		}
		return path
	}
	goodNES := []byte("NES\x1a\x02\x01\x01\x00DiskDude") // 16 octets : l'en-tête d'une copie GoodNES
	fakeDatabase(t, map[string]string{
		"no-intro/" + nesSystem + ".dat": "game (\n\tname \"Kid Icarus (USA, Europe)\"\n\trom ( name \"Kid Icarus (USA, Europe).unh\" size 46 crc " +
			fmt.Sprintf("%08X", crc32.ChecksumIEEE(data)) + " )\n)\n",
	})
	fakeCheats(t, map[string][]string{nesSystem: {"Kid Icarus (USA, Europe) (Game Genie).cht"}}, map[string]string{
		nesSystem + "/Kid Icarus (USA, Europe) (Game Genie).cht": "KI",
	})
	root := t.TempDir()

	got, err := LibretroCheats(context.Background(), root, "nes", write("Kid Icarus (U) [!].nes", goodNES, data), "ref", "")
	if err != nil || !reflect.DeepEqual(asStrings(got), []string{"KI"}) {
		t.Fatalf("la copie GoodNES : %q, %v", asStrings(got), err)
	}
	if _, err := LibretroCheats(context.Background(), root, "nes", write("Kid Icarus (U) [h1].nes", goodNES, append(data, '!')), "ref", ""); !errors.Is(err, ErrNoCheats) {
		t.Fatalf("un hack : %v", err)
	}
}

func TestCheatFilesForKeepsDevicesOnly(t *testing.T) {
	listing := []string{"A (USA) (GameShark).cht", "A (USA) (Beta).cht", "A (USA).txt", "a (usa) (xploder).cht", "B (USA).cht", "A (USA) (Game Buster)"}
	if got, want := cheatFilesFor(listing, []string{"A (USA)"}, nil), []string{"A (USA) (GameShark).cht", "a (usa) (xploder).cht"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// UN NOM DE FICHIER DE LIBRETRO : les caractères interdits y sont des « _ » (libretroForbidden), même sans la liste de
// langues ; un autre titre ne passe pas.
func TestCheatFilesForWritesNamesLikeLibretro(t *testing.T) {
	listing := []string{"Dungeons _ Dragons - Eye of the Beholder (USA) (Code Breaker).cht", "Nuts _ Milk (Japan).cht", "Nuts _ Bolts (Japan).cht"}
	if got, want := cheatFilesFor(listing, []string{"Dungeons & Dragons - Eye of the Beholder (USA)"}, nil), listing[:1]; !reflect.DeepEqual(got, want) {
		t.Fatalf("le « & » : got %q, want %q", got, want)
	}
	unlanguaged := map[string]int{"nuts & milk (japan)": 1}
	if got, want := cheatFilesFor(listing, []string{"Nuts & Milk (Japan) (En)"}, unlanguaged), listing[1:2]; !reflect.DeepEqual(got, want) {
		t.Fatalf("sans la langue : got %q, want %q", got, want)
	}
}

func asStrings(contents [][]byte) []string {
	out := make([]string, len(contents))
	for i, content := range contents {
		out[i] = string(content)
	}

	return out
}
