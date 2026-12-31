package archive

import (
	"archive/zip"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gameflex/libretro/discs"
)

// zipped — une archive à `path`, ses fichiers dans l'ordre donné : nom, contenu.
func zipped(t *testing.T, path string, files ...string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	writer := zip.NewWriter(file)
	for index := 0; index < len(files); index += 2 {
		entry, err := writer.Create(files[index])
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write([]byte(files[index+1])); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	return path
}

// UN JEU ZIPPÉ PART DÉPLIÉ, SOUS SON NOM, HORS DE LA BIBLIOTHÈQUE : son plus gros fichier, où qu'il soit dans l'archive.
func TestAZippedGameIsUnpacked(t *testing.T) {
	root := t.TempDir()
	scratch := filepath.Join(root, "cache", "roms")
	rom := strings.Repeat("rom", 5000)
	archive := zipped(t, filepath.Join(root, "Jeu (Europe).ZIP"), "Lisez-moi.txt", "court", "Dossier/", "", "Dossier/Jeu (Europe).nds", rom)

	path, dir, err := Stage(archive, "nds", "", scratch, nil, "")
	if err != nil || filepath.Dir(dir) != scratch || path != filepath.Join(dir, "Jeu (Europe)", "Jeu (Europe).nds") {
		t.Fatalf("Stage = %q, %q, %v ; want « Jeu (Europe).nds » dans un dossier de %q", path, dir, err, scratch)
	}
	if content, err := os.ReadFile(path); err != nil || string(content) != rom {
		t.Fatalf("jeu déplié : %d octets, %v ; want %d", len(content), err, len(rom))
	}
	if entries, _ := os.ReadDir(root); len(entries) != 2 {
		t.Fatalf("%d entrées à côté de l'archive ; want l'archive et le cache seuls", len(entries))
	}
}

// LES DISQUES D'UN JEU, zippés un par un, se retrouvent à côté de celui qu'on lance, même quand leurs fichiers portent le même
// nom ; une archive abîmée manque sans rien empêcher, un autre jeu reste où il est.
func TestTheOtherDiscsAreUnpackedToo(t *testing.T) {
	for _, names := range [][2]string{{"Jeu (Side A).dsk", "Jeu (Side B).dsk"}, {"disquette.dsk", "disquette.dsk"}} {
		root := t.TempDir()
		launched := zipped(t, filepath.Join(root, "Jeu (Side A).zip"), names[0], "face A")
		zipped(t, filepath.Join(root, "Jeu (Side B).zip"), names[1], "face B")
		zipped(t, filepath.Join(root, "Autre (Side B).zip"), "Autre (Side B).dsk", "un autre jeu")
		if err := os.WriteFile(filepath.Join(root, "Jeu (Side C).zip"), []byte("PK"), 0o644); err != nil {
			t.Fatal(err)
		}

		path, dir, err := Stage(launched, "amstrad", "", filepath.Join(root, "cache"), nil, "")
		if err != nil || filepath.Base(path) != names[0] {
			t.Fatalf("Stage = %q, %q, %v", path, dir, err)
		}
		sides, first := discs.Siblings(path)
		if len(sides) != 2 || first != 0 {
			t.Fatalf("disques du jeu déplié = %q, le %de lancé", sides, first)
		}
		if other, err := os.ReadFile(sides[1]); err != nil || string(other) != "face B" {
			t.Fatalf("l'autre face = %q, %v", other, err)
		}
	}
}

// UN JEU SUR DISQUE SORT EN ENTIER, et c'est sa fiche qui se lance, pas la plus grosse de ses pistes ; une liste passe avant
// les fiches, et une fiche que le cœur ne lit pas ne compte pas. Un nom qui sort de l'archive ne s'écrit pas.
func TestAZippedDiscGameComesOutWhole(t *testing.T) {
	root := t.TempDir()
	reads := []string{"bin", "cue", "img", "m3u"} // pcsx_rearmed, à peu près
	for _, cas := range []struct {
		name  string
		files []string
		want  string   // ce qui se lance
		with  []string // à côté de lui
	}{
		{"une fiche", []string{"Jeu/Jeu (Track 1).bin", strings.Repeat("données", 900), "Jeu/Jeu (Track 2).bin", "musique", "Jeu/Jeu.cue", "FILE",
			"Jeu/Jeu.sbi", "protection", "../ailleurs.bin", "dehors"}, "Jeu.cue", []string{"Jeu (Track 1).bin", "Jeu (Track 2).bin", "Jeu.sbi"}},
		{"faite sous Windows", []string{`Jeu\piste.bin`, "données", `Jeu\Jeu.cue`, "FILE"}, "Jeu.cue", []string{"piste.bin"}},
		{"une liste", []string{"a.cue", "FILE", "b.cue", "FILE", "Jeu.m3u", "a.cue\nb.cue"}, "Jeu.m3u", []string{"a.cue", "b.cue"}},
		{"une fiche que le cœur ne lit pas", []string{"Jeu.ccd", "fiche", "Jeu.img", strings.Repeat("données", 900), "Jeu.sub", "sous-canal"}, "Jeu.img", nil},
	} {
		disc := zipped(t, filepath.Join(root, cas.name+".zip"), cas.files...)
		path, _, err := Stage(disc, "ps1", "", filepath.Join(root, "cache"), reads, "")
		if err != nil || filepath.Base(path) != cas.want {
			t.Errorf("%s : Stage = %q, %v ; want %s", cas.name, path, err, cas.want)

			continue
		}
		for _, name := range cas.with {
			if !exists(filepath.Join(filepath.Dir(path), name)) {
				t.Errorf("%s : %s n'est pas à côté de %s", cas.name, name, cas.want)
			}
		}
	}
	if escaped, _ := filepath.Glob(filepath.Join(root, "cache", "*", "ailleurs.bin")); len(escaped) != 0 {
		t.Errorf("écrit hors du jeu : %v", escaped)
	}
}

// CE QUI PART TEL QUEL : un jeu qui n'est pas une archive ; une borne d'arcade, dont le `.zip` est le jeu, quand elle n'a pas
// de BIOS, qu'il manque, ou qu'il est déjà à côté d'elle.
func TestAGameThatNeedsNoPreparation(t *testing.T) {
	root := t.TempDir()
	scratch := filepath.Join(root, "cache")
	set := zipped(t, filepath.Join(root, "roms", "borne.zip"), "puce-1.bin", "puce", "puce-2.bin", "une plus grosse puce")
	bios := filepath.Dir(zipped(t, filepath.Join(root, "bios", "neogeo.zip"), "sp-s2.sp1", "bios"))
	zipped(t, filepath.Join(root, "roms-avec-bios", "neogeo.zip"), "sp-s2.sp1", "bios")
	complete := zipped(t, filepath.Join(root, "roms-avec-bios", "borne.zip"), "puce-1.bin", "puce")
	for _, game := range []struct{ console, path, system string }{
		{"gba", filepath.Join(root, "Jeu.gba"), bios}, {"cps1", set, bios}, {"cps2", set, bios},
		{"neogeo", set, filepath.Join(root, "vide")}, {"neogeo", complete, bios},
	} {
		if path, dir, err := Stage(game.path, game.console, game.system, scratch, nil, ""); path != game.path || dir != "" || err != nil {
			t.Errorf("%s, %s : Stage = %q, %q, %v ; want le jeu tel quel", game.console, game.path, path, dir, err)
		}
	}
	if _, err := os.Stat(scratch); !os.IsNotExist(err) {
		t.Errorf("le dossier de la partie existe : %v", err)
	}
}

// LA NEO GEO TROUVE SON BIOS À CÔTÉ DU JEU, et la borne dont il est une variante ; là où les liens n'existent pas (le stockage
// partagé d'Android), le jeu et le BIOS au moins. La bibliothèque n'y perd rien.
func TestAnArcadeGameFindsItsBios(t *testing.T) {
	root := t.TempDir()
	scratch := filepath.Join(root, "cache")
	variant := zipped(t, filepath.Join(root, "roms", "variante.zip"), "puce-1.bin", "variante")
	zipped(t, filepath.Join(root, "roms", "origine.zip"), "puce-1.bin", "origine")
	bios := filepath.Dir(zipped(t, filepath.Join(root, "bios", "neogeo.zip"), "sp-s2.sp1", "bios"))
	t.Cleanup(func() { link = os.Symlink })
	for _, links := range []bool{true, false} {
		wanted := map[string]bool{"variante.zip": true, "neogeo.zip": true, "origine.zip": links}
		if !links {
			link = func(string, string) error { return os.ErrPermission }
		}
		path, dir, err := Stage(variant, "neogeo", bios, scratch, nil, "")
		if err != nil || path != filepath.Join(dir, "variante.zip") {
			t.Fatalf("liens %v : Stage = %q, %q, %v", links, path, dir, err)
		}
		for name, want := range wanted {
			opened, err := zip.OpenReader(filepath.Join(dir, name))
			if (err == nil) != want {
				t.Errorf("liens %v : %s à côté du jeu : %v ; want %v", links, name, err, want)
			}
			if err == nil {
				opened.Close()
			}
		}
		if err := os.RemoveAll(dir); err != nil {
			t.Fatal(err)
		}
	}
	if entries, _ := os.ReadDir(filepath.Join(root, "roms")); len(entries) != 2 {
		t.Errorf("la bibliothèque a changé : %v", entries)
	}
}

// UNE ARCHIVE QUI NE DONNE PAS DE JEU LE DIT, ET NE LAISSE RIEN : tronquée, vide, ou abîmée au milieu.
func TestABrokenArchiveLeavesNothing(t *testing.T) {
	root := t.TempDir()
	scratch := filepath.Join(root, "cache")
	damaged := zipped(t, filepath.Join(root, "abime.zip"), "Jeu.gba", strings.Repeat("rom", 5000))
	content, err := os.ReadFile(damaged)
	if err != nil {
		t.Fatal(err)
	}
	cut := filepath.Join(root, "coupe.zip")
	if err := os.WriteFile(cut, content[:len(content)/2], 0o644); err != nil {
		t.Fatal(err)
	}
	for index := 45; index < 60; index++ {
		content[index] ^= 0xff
	}
	if err := os.WriteFile(damaged, content, 0o644); err != nil {
		t.Fatal(err)
	}

	for _, broken := range []string{damaged, cut, zipped(t, filepath.Join(root, "vide.zip"))} {
		if path, dir, err := Stage(broken, "gba", "", scratch, nil, ""); err == nil || path != "" || dir != "" {
			t.Errorf("%s : Stage = %q, %q, %v ; want une erreur", filepath.Base(broken), path, dir, err)
		}
	}
	if left, _ := os.ReadDir(scratch); len(left) != 0 {
		t.Errorf("il reste %v", left)
	}
}

// UNE ARCHIVE QUI TIENT PLUSIEURS COPIES DU JEU (`#1057`) : la meilleure se joue, et un nom choisi l'emporte. Le jeu (Game), lui, reste le
// plus gros : il fait la clé de ses fiches et de ses codes.
func TestTheChosenCopyIsTheOneUnpacked(t *testing.T) {
	root := t.TempDir()
	files := []string{"Jeu (U) [b1].gba", "abîmé, et plus gros", "Jeu (U) [!].gba", "vérifié", "Jeu (E) (M5).gba", "européen", "Jeu (J).gba", "japonais", "Lisez-moi.txt", "rien"}
	archive := zipped(t, filepath.Join(root, "Jeu.zip"), files...)
	opened, err := zip.OpenReader(archive)
	if err != nil {
		t.Fatal(err)
	}
	defer opened.Close()

	copies := Copies(opened.File, "gba")
	if len(copies) != 4 || Game(opened.File).Name != "Jeu (U) [b1].gba" {
		t.Fatalf("%d copies, le jeu est %q ; attendu 4 et la plus grosse", len(copies), Game(opened.File).Name)
	}
	for language, wanted := range map[string]string{"fr": "Jeu (E) (M5).gba", "en": "Jeu (U) [!].gba"} {
		if best := Best(copies, language); best.Name != wanted {
			t.Errorf("%s : %q, attendu %q", language, best.Name, wanted)
		}
	}
	for chosen, content := range map[string]string{"Jeu (J).gba": "japonais", "": "abîmé, et plus gros", "Jeu (partie).gba": "abîmé, et plus gros"} {
		path, _, err := Stage(archive, "gba", "", filepath.Join(root, "cache"), nil, chosen)
		if read, _ := os.ReadFile(path); err != nil || string(read) != content {
			t.Errorf("Stage(%q) = %q (%q), %v ; attendu %q", chosen, path, read, err, content)
		}
	}
}

// LES PARTIES D'UN JEU NE SONT PAS SES COPIES : des faces, des disques, des pistes, un jeu décrit par sa fiche ; ni les puces d'une borne.
func TestThePartsOfAGameAreNotCopies(t *testing.T) {
	root := t.TempDir()
	for name, test := range map[string]struct {
		console string
		files   []string
	}{
		"faces":  {"sms", []string{"Jeu (Side 1).sms", "a", "Jeu (Side 2).sms", "b"}},
		"fiche":  {"ps1", []string{"Jeu.cue", "a", "Jeu.bin", "b", "Jeu 2.bin", "c"}},
		"pistes": {"ps1", []string{"Jeu (Track 1).bin", "a", "Jeu (Track 2).bin", "b"}},
		"borne":  {"cps1", []string{"1.rom", "a", "2.rom", "b"}},
		"seul":   {"gba", []string{"Jeu (U).gba", "a", "Jeu.txt", "b"}},
	} {
		opened, err := zip.OpenReader(zipped(t, filepath.Join(root, name+".zip"), test.files...))
		if err != nil {
			t.Fatal(err)
		}
		if copies := Copies(opened.File, test.console); copies != nil {
			t.Errorf("%s : %d copies, attendu aucune", name, len(copies))
		}
		opened.Close()
	}
}
