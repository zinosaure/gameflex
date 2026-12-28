package discs

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeFiles — des fichiers, vides ou au contenu donné, sous `root`.
func writeFiles(t *testing.T, root string, files map[string]string) {
	t.Helper()
	for name, content := range files {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

// listed — les disques de la liste rendue, ramenés sous `root` : ce que le cœur ouvrira, depuis le dossier de la liste.
func listed(t *testing.T, root, path string) string {
	t.Helper()
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	discs := []string{}
	for _, line := range strings.Split(strings.TrimSpace(string(content)), "\n") {
		if strings.HasPrefix(line, "#") {
			continue
		}
		disc := filepath.Join(filepath.Dir(path), line)
		if _, err := os.Stat(disc); err != nil {
			t.Errorf("%q ne mène à rien : %v", line, err)
		}
		relative, err := filepath.Rel(root, disc)
		if err != nil {
			t.Fatal(err)
		}
		discs = append(discs, relative)
	}

	return strings.Join(discs, " | ")
}

// LE DOSSIER RENOMMÉ : les disques suivants se retrouvent par leur nom, à la casse près, à côté du premier ; la
// bibliothèque n'est pas touchée, et l'ordre reste celui de la liste.
func TestADiscListFollowsARenamedFolder(t *testing.T) {
	root := t.TempDir()
	list := "roms/ps1/Jeu [Disc1of3]/[PS1] Jeu.m3u"
	content := "#EXTM3U\r\nJeu CD1.cue\r\n../[PS1] Jeu [Disc2of3]/Jeu CD2.cue\r\n..\\[PS1] Jeu [Disc3of3]\\JEU CD3.CUE\r\n"
	writeFiles(t, root, map[string]string{
		list:                                     content,
		"roms/ps1/Jeu [Disc1of3]/Jeu CD1.cue":    "",
		"roms/ps1/Jeu [Disc2of3]/Jeu CD2.cue":    "",
		"roms/ps1/Jeu [Disc3of3]/Jeu CD3.cue":    "",
		"roms/ps1/Un autre jeu/Autre.cue":        "",
		"roms/saturn/Jeu [Disc2of3]/Jeu CD2.cue": "",
	})

	game, err := Stage(filepath.Join(root, list), "ps1", filepath.Join(root, "cache", "roms"), true)
	if err != nil || game.Dir == "" || game.First != 0 || filepath.Base(game.Path) != "[PS1] Jeu.m3u" {
		t.Fatalf("jeu = %+v, erreur = %v ; want la liste refaite, sous son nom", game, err)
	}
	want := "roms/ps1/Jeu [Disc1of3]/Jeu CD1.cue | roms/ps1/Jeu [Disc2of3]/Jeu CD2.cue | roms/ps1/Jeu [Disc3of3]/Jeu CD3.cue"
	if discs := listed(t, root, game.Path); discs != want {
		t.Fatalf("disques = %q\nwant %q", discs, want)
	}
	if kept, _ := os.ReadFile(filepath.Join(root, list)); string(kept) != content {
		t.Fatal("la liste de la bibliothèque a changé")
	}
}

// UNE LISTE JUSTE SERT TELLE QUELLE ; un disque absent, ou trouvé à deux endroits, ne se devine pas ; une liste rangée au
// pied de la console ne va pas chercher dans une autre console.
func TestADiscListIsLeftAlone(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"roms/ps1/Juste/jeu.m3u":     "cd1.cue\ncd2.cue\n",
		"roms/ps1/Juste/cd1.cue":     "",
		"roms/ps1/Juste/cd2.cue":     "",
		"roms/ps1/Absent/jeu.m3u":    "un.cue\nperdu.cue\n",
		"roms/ps1/Absent/un.cue":     "",
		"roms/ps1/Double/jeu.m3u":    "a.cue\n../Parti/b.cue\n",
		"roms/ps1/Double/a.cue":      "",
		"roms/ps1/Copie 1/b.cue":     "",
		"roms/ps1/Copie 2/b.cue":     "",
		"roms/segacd/jeu.m3u":        "ici.cue\nailleurs.cue\n",
		"roms/segacd/ici.cue":        "",
		"roms/saturn/X/ailleurs.cue": "",
	})

	for _, name := range []string{"ps1/Juste", "ps1/Absent", "ps1/Double", "segacd"} {
		list := filepath.Join(root, "roms", name, "jeu.m3u")
		if game, err := Stage(list, strings.Split(name, "/")[0], filepath.Join(root, "cache"), true); game != (Staged{Path: list}) || err != nil {
			t.Errorf("%s = %+v, %v ; want la liste d'origine", name, game, err)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "cache")); !os.IsNotExist(err) {
		t.Error("rien à refaire, et pourtant un dossier de travail")
	}
}

// SANS LISTE, SES VOISINS : un disque par dossier, un disque par fichier, ou tous dans le dossier du jeu. La liste commence
// par celui qu'on lance, `First` dit lequel il est ; un autre jeu, une autre sorte de fichier ou un fichier caché n'y entrent
// pas.
func TestAGameWithoutAListGetsAllItsDiscs(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"roms/ps1/Jeu [F] [Disc1of2][SLES-00001]/Jeu (France) (Disc 1).cue": "",
		"roms/ps1/Jeu [F] [Disc2of2][SLES-10001]/Jeu (France) (Disc 2).cue": "",
		"roms/ps1/Jeu [F] [Disc2of2][SLES-10001]/._Jeu (Disc 2).cue":        "",
		"roms/ps1/Jeu [E] [Disc2of2][SLES-10002]/Jeu (Europe) (Disc 2).cue": "",
		"roms/ps1/Camps [GDI Disc]/disque.cue":                              "",
		"roms/ps1/Camps [NOD Disc]/disque.cue":                              "",
		"roms/saturn/Autre (Disc 1).chd":                                    "",
		"roms/saturn/Autre (Disc 2).chd":                                    "",
		"roms/saturn/Autre (Disc 2).txt":                                    "",
		"roms/saturn/Autre II (Disc 2).chd":                                 "",
		"roms/segacd/Tous/Tous (Disc 1).cue":                                "",
		"roms/segacd/Tous/Tous (Disc 2).cue":                                "",
	})

	for launched, want := range map[string]struct {
		first int
		discs string
	}{
		"ps1/Jeu [F] [Disc1of2][SLES-00001]/Jeu (France) (Disc 1).cue": {0,
			"roms/ps1/Jeu [F] [Disc1of2][SLES-00001]/Jeu (France) (Disc 1).cue | roms/ps1/Jeu [F] [Disc2of2][SLES-10001]/Jeu (France) (Disc 2).cue"},
		"ps1/Jeu [F] [Disc2of2][SLES-10001]/Jeu (France) (Disc 2).cue": {1,
			"roms/ps1/Jeu [F] [Disc2of2][SLES-10001]/Jeu (France) (Disc 2).cue | roms/ps1/Jeu [F] [Disc1of2][SLES-00001]/Jeu (France) (Disc 1).cue"},
		"ps1/Camps [NOD Disc]/disque.cue": {1, "roms/ps1/Camps [NOD Disc]/disque.cue | roms/ps1/Camps [GDI Disc]/disque.cue"},
		"saturn/Autre (Disc 1).chd":       {0, "roms/saturn/Autre (Disc 1).chd | roms/saturn/Autre (Disc 2).chd"},
		"segacd/Tous/Tous (Disc 1).cue":   {0, "roms/segacd/Tous/Tous (Disc 1).cue | roms/segacd/Tous/Tous (Disc 2).cue"},
	} {
		path := filepath.Join(root, "roms", launched)
		game, err := Stage(path, strings.Split(launched, "/")[0], filepath.Join(root, "cache"), true)
		if err != nil || game.First != want.first {
			t.Errorf("%s = %+v, %v ; want le disque %d d'abord", launched, game, err, want.first)

			continue
		}
		// LE NOM DE LA LISTE EST CELUI DU DISQUE LANCÉ : un cœur nomme d'après lui ce qu'il sauvegarde lui-même.
		if name := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path)) + ".m3u"; filepath.Base(game.Path) != name {
			t.Errorf("%s : liste %q, want %q", launched, filepath.Base(game.Path), name)
		}
		if discs := listed(t, root, game.Path); discs != want.discs {
			t.Errorf("%s : disques = %q\nwant %q", launched, discs, want.discs)
		}
		// Un cœur qui ne lit pas les listes n'en reçoit pas.
		if game, err := Stage(path, "ps1", filepath.Join(root, "cache"), false); game != (Staged{Path: path}) || err != nil {
			t.Errorf("%s, sans liste possible = %+v, %v", launched, game, err)
		}
	}

	for _, alone := range []string{"ps1/Jeu [E] [Disc2of2][SLES-10002]/Jeu (Europe) (Disc 2).cue", "saturn/Autre II (Disc 2).chd"} {
		path := filepath.Join(root, "roms", alone)
		if game, err := Stage(path, "ps1", filepath.Join(root, "cache"), true); game != (Staged{Path: path}) || err != nil {
			t.Errorf("%s, seul = %+v, %v", alone, game, err)
		}
	}
}

// LA FICHE À LA CASSE PRÈS, POUR CHAQUE DISQUE D'UNE LISTE : deux disques peuvent nommer leurs pistes pareil.
func TestEveryDiscOfAListFindsItsTracks(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"ps1/Jeu [Disc1of2]/jeu.m3u":   "jeu.cue\n../Jeu [Disc2of2]/jeu.cue\n",
		"ps1/Jeu [Disc1of2]/jeu.cue":   "FILE \"PISTE.BIN\" BINARY\n",
		"ps1/Jeu [Disc1of2]/piste.bin": "un",
		"ps1/Jeu [Disc2of2]/jeu.cue":   "FILE \"PISTE.BIN\" BINARY\n",
		"ps1/Jeu [Disc2of2]/piste.bin": "deux",
	})

	game, err := Stage(filepath.Join(root, "ps1/Jeu [Disc1of2]/jeu.m3u"), "ps1", filepath.Join(root, "cache"), true)
	if err != nil || game.Dir == "" {
		t.Fatalf("jeu = %+v, %v", game, err)
	}
	content, _ := os.ReadFile(game.Path)
	tracks := []string{}
	for _, line := range strings.Fields(string(content)) {
		track, _ := os.ReadFile(filepath.Join(filepath.Dir(game.Path), filepath.Dir(line), "PISTE.BIN"))
		tracks = append(tracks, string(track))
	}
	if strings.Join(tracks, ", ") != "un, deux" {
		t.Fatalf("pistes = %q, liste = %q", tracks, content)
	}
}

// LA PLACE D'UN DISQUE DANS LA LISTE, ET LEQUEL IL EST : lancé par son troisième disque, un jeu de quatre a la liste
// 3, 1, 2, 4 ; le menu les montre toujours dans l'ordre, et ce que le cœur ne sait pas (-1) reste inconnu.
func TestRankAndPlaceAnswerEachOther(t *testing.T) {
	for first, want := range [][]int{{0, 1, 2, 3}, {1, 0, 2, 3}, {2, 0, 1, 3}, {3, 0, 1, 2}} {
		game := Staged{First: first}
		for place, rank := range want {
			if game.Rank(place) != rank || game.Place(rank) != place {
				t.Errorf("lancé par le disque %d : place %d = disque %d, disque %d = place %d ; want disque %d", first, place, game.Rank(place), rank, game.Place(rank), rank)
			}
		}
		if game.Rank(-1) != -1 {
			t.Errorf("lancé par le disque %d : un disque inconnu = %d", first, game.Rank(-1))
		}
	}
}
