package metadata

import (
	"encoding/binary"
	"path/filepath"
	"strings"
	"testing"

	"gameflex/storage/saves"
)

// savedPS5Game — un jeu PS5 déballé sous `root`, son identifiant dans `sce_sys/param.json`.
func savedPS5Game(t *testing.T, root, name, titleID string) string {
	t.Helper()
	dir := filepath.Join(root, name)
	writeTestFile(t, filepath.Join(dir, "sce_sys", "param.json"), `{"titleId":"`+titleID+`"}`)

	return dir
}

// LA SAUVEGARDE PREND LE TITRE DU JEU QUI PORTE SON IDENTIFIANT : la bibliothèque d'abord, puis les disques ; sans
// jeu, elle garde le sien ; la Xbox (un disque pour toute la console) ne demande rien ; chaque console n'est demandée
// qu'une fois.
func TestNameSavesUsesTheGameOfTheLibrary(t *testing.T) {
	library, disk := t.TempDir(), t.TempDir()
	here := savedPS5Game(t, library, "Astro Bot", "PPSA12345")
	alsoOnDisk := savedPS5Game(t, disk, "ASTRO BOT (copie)", "PPSA12345")
	onDisk := savedPS5Game(t, disk, "Kena", "PPSA00042")
	untitled := savedPS5Game(t, disk, "Sans titre", "PPSA00077")
	asked := map[string]int{}
	gamesOf := func(consoleID string) []LibraryGame {
		asked[consoleID]++
		if consoleID != "ps5" {
			return nil
		}

		return []LibraryGame{
			{Path: here, RelPath: "ps5/Astro Bot", Reference: "ref-astro", Title: "Astro Bot"},
			{Path: alsoOnDisk, RelPath: "ps5/ASTRO BOT (copie)", Reference: "ref-astro-disk", Title: "ASTRO BOT (copie)", Disk: "Gamebox"},
			{Path: onDisk, RelPath: "ps5/Kena", Reference: "ref-kena", Title: "Kena", Disk: "Gamebox"},
			{Path: untitled, Reference: "ref-untitled"},
		}
	}

	tree := t.TempDir()
	// Une sauvegarde dont le jeu est parti, nommée par un listage d'avant.
	if err := saves.Remember(tree, saves.Named{Console: "ps5", Save: "PPSA99999",
		Game: saves.KnownGame{Title: "Returnal", ID: "ref-returnal", Path: "ps5/Returnal"}}); err != nil {
		t.Fatal(err)
	}
	named := NameSaves(tree, []saves.Game{
		{Console: "ps5", ID: "PPSA12345"},
		{Console: "ps5", ID: "PPSA00042", Title: "Kena: Bridge of Spirits"},
		{Console: "ps5", ID: "PPSA00077"},
		{Console: "ps5", ID: "PPSA99999"},
		{Console: "wiiu", ID: "10101e00", Title: "New SUPER MARIO BROS. U"},
		{Console: "xbox", ID: saves.XboxDisk},
	}, gamesOf)

	want := []saves.Game{
		{Console: "ps5", ID: "PPSA12345", Title: "Astro Bot", Reference: "ref-astro", Path: "ps5/Astro Bot"},
		{Console: "ps5", ID: "PPSA00042", Title: "Kena", Reference: "ref-kena", Disk: "Gamebox", Path: "ps5/Kena"},
		{Console: "ps5", ID: "PPSA00077"},
		// Le jeu est parti : son nom et son chemin restent, pas sa référence (sa fiche n'existe plus).
		{Console: "ps5", ID: "PPSA99999", Title: "Returnal", Path: "ps5/Returnal"},
		{Console: "wiiu", ID: "10101e00", Title: "New SUPER MARIO BROS. U"},
		{Console: "xbox", ID: saves.XboxDisk},
	}
	for index, game := range named {
		if game != want[index] {
			t.Errorf("%s/%s : %+v, attendu %+v", game.Console, game.ID, game, want[index])
		}
	}
	if asked["ps5"] != 1 || asked["wiiu"] != 1 || asked["xbox"] != 0 {
		t.Fatalf("consoles demandées : %v", asked)
	}
	// CE QUE LA BIBLIOTHÈQUE A NOMMÉ EST GARDÉ (chantier 76).
	if game, _ := saves.Known(tree)("ps5", "PPSA00042"); game != (saves.KnownGame{Title: "Kena", ID: "ref-kena", Path: "ps5/Kena"}) {
		t.Fatalf("titles.json : %+v", game)
	}
}

// LE PC (`#900`) : sa sauvegarde est le profil nommé par le dossier du jeu sous roms/pc (installs.PCGame), celui que la
// partie monte — un jeu posé seul (un .exe, une .iso) sans son extension. Le titre vient de la bibliothèque.
func TestPCSavesAreNamedByTheGameFolder(t *testing.T) {
	library := t.TempDir()
	gamesOf := func(consoleID string) []LibraryGame {
		if consoleID != "pc" {
			return nil
		}

		return []LibraryGame{
			{Path: filepath.Join(library, "pc", "FFXVI"), RelPath: "pc/FFXVI", Reference: "ref-ff16", Title: "Final Fantasy XVI"},
			{Path: filepath.Join(library, "pc", "Portable.exe"), RelPath: "pc/Portable.exe", Reference: "ref-portable", Title: "Un jeu portable", Disk: "Nuxbox"},
		}
	}
	named := NameSaves(t.TempDir(), []saves.Game{{Console: "pc", ID: "FFXVI"}, {Console: "pc", ID: "Portable"}, {Console: "pc", ID: "Parti"}}, gamesOf)
	want := []saves.Game{
		{Console: "pc", ID: "FFXVI", Title: "Final Fantasy XVI", Reference: "ref-ff16", Path: "pc/FFXVI"},
		{Console: "pc", ID: "Portable", Title: "Un jeu portable", Reference: "ref-portable", Disk: "Nuxbox", Path: "pc/Portable.exe"},
		{Console: "pc", ID: "Parti"},
	}
	for index, game := range named {
		if game != want[index] {
			t.Errorf("%s : %+v, attendu %+v", game.ID, game, want[index])
		}
	}
	if key := SaveKey("pc", LibraryGame{RelPath: "pc/Un jeu libre/Disque 1.iso"}); key != "Un jeu libre" {
		t.Fatalf("SaveKey = %q", key)
	}
}

// UN `.nup` DE LA SWITCH 2 RETROUVE SA SAUVEGARDE (`#1081`) par le titre que dit sa table, celui de son jeu de base, une mise à jour comprise ; ses
// métadonnées, elles, restent sous sa référence. Un fichier qui n'en est pas un garde sa référence.
func TestASwitch2ContainerFindsItsSave(t *testing.T) {
	library := t.TempDir()
	zelda := filepath.Join(library, "switch2", "Zelda")
	container := make([]byte, 0x80+0x30+2*0x40)
	copy(container, "NUP\x01\x80\x00\x01\x00\x80")
	copy(container[0x80:], "TOC\x01\x02")
	binary.LittleEndian.PutUint64(container[0x80+0x30:], 0x0400486024DEC000)
	binary.LittleEndian.PutUint64(container[0x80+0x30+0x40:], 0x0400486024DEC800)
	writeTestFile(t, filepath.Join(zelda, "Zelda.nup"), string(container))
	other := filepath.Join(library, "switch2", "Autre.nup")
	writeTestFile(t, other, "NUP\x01")
	gamesOf := func(string) []LibraryGame {
		return []LibraryGame{
			{Path: zelda, RelPath: "switch2/Zelda", Reference: "ref-zelda", Title: "Ocarina of Time", Disk: "Gamebox"},
			{Path: other, RelPath: "switch2/Autre.nup", Reference: "ref-autre", Title: "Autre"},
		}
	}
	named := NameSaves(t.TempDir(), []saves.Game{{Console: "switch2", ID: "0400486024DEC000"}}, gamesOf)
	if want := (saves.Game{Console: "switch2", ID: "0400486024DEC000", Title: "Ocarina of Time", Reference: "ref-zelda", Disk: "Gamebox", Path: "switch2/Zelda"}); named[0] != want {
		t.Fatalf("%+v, attendu %+v", named[0], want)
	}
	if key := GameKey(zelda, "ref-zelda"); key != "ref-zelda" {
		t.Fatalf("ses métadonnées changent d'identifiant : %q", key)
	}
	if key := SaveKey("switch2", LibraryGame{Path: other, Reference: "ref-autre"}); strings.HasPrefix(key, "0") {
		t.Fatalf("un fichier tronqué donne un titre : %q", key)
	}
}

// UNE SAUVEGARDE WII U SE RANGE SOUS LA MOITIÉ BASSE DE SON TITRE (`10101e00`), chiffré dans le jeu : elle retrouve son
// jeu par le code produit que son meta.xml et le jeu disent tous deux (le porteur, 2026-12-09 : « on ne retrouve pas
// toujours les sauvegardes dans le gameinfo »). Le titre que le lancement a retenu (sous SaveKey) la nomme aussi quand
// le jeu est parti.
func TestWiiUSavesFindTheirGameByProductCode(t *testing.T) {
	library := t.TempDir()
	mario := filepath.Join(library, "wiiu", "Mario")
	writeTestFile(t, filepath.Join(mario, "Mario.wud"), "WUP-P-ARPP-00-101EUR-2")
	gamesOf := func(consoleID string) []LibraryGame {
		return []LibraryGame{{Path: mario, RelPath: "wiiu/Mario", Reference: "ref-mario", Title: "New Super Mario Bros. U"}}
	}
	tree := t.TempDir()
	if err := saves.Remember(tree, saves.Named{Console: "wiiu", Save: "WUP-P-ALZP",
		Game: saves.KnownGame{Title: "Breath of the Wild", ID: "ref-zelda", Path: "wiiu/Zelda"}}); err != nil {
		t.Fatal(err)
	}
	named := NameSaves(tree, []saves.Game{
		{Console: "wiiu", ID: "10101e00", Title: "New SUPER MARIO BROS. U", Key: "WUP-P-ARPP"},
		{Console: "wiiu", ID: "101c9500", Title: "Breath of the Wild", Key: "WUP-P-ALZP"},
	}, gamesOf)
	want := []saves.Game{
		{Console: "wiiu", ID: "10101e00", Title: "New Super Mario Bros. U", Reference: "ref-mario", Path: "wiiu/Mario", Key: "WUP-P-ARPP"},
		{Console: "wiiu", ID: "101c9500", Title: "Breath of the Wild", Path: "wiiu/Zelda", Key: "WUP-P-ALZP"},
	}
	for index, game := range named {
		if game != want[index] {
			t.Errorf("%s : %+v, attendu %+v", game.ID, game, want[index])
		}
	}
}

// CE QU'UN JEU RÉTRO A SAUVEGARDÉ LUI-MÊME (`#1012`) : la pile d'une cartouche est à la référence qui la range, une carte mémoire au jeu qu'une
// partie a retenu ; une sauvegarde d'avant, au jeu dont le fichier porte son nom, son numéro ou son code. La copie jouée d'une archive reste
// retenue, et suit la sauvegarde.
func TestARetroGamesOwnSaveFindsItsGame(t *testing.T) {
	library := map[string][]LibraryGame{
		"gba":       {{RelPath: "gba/Metroid Fusion.zip", Reference: "ref-metroid", Title: "Metroid Fusion", Disk: "Gamebox"}},
		"nds":       {{RelPath: "nds/Final Fantasy IV (Europe).zip", Reference: "ref-ff4", Title: "Final Fantasy IV"}},
		"psp":       {{RelPath: "psp/Tekken 6 [ULES-01376].iso", Reference: "ref-tekken", Title: "Tekken 6"}},
		"wii":       {{RelPath: "wii/Mario Kart Wii [RMCP01].wbfs", Reference: "ref-kart", Title: "Mario Kart Wii"}},
		"dreamcast": {{RelPath: "dreamcast/Shenmue.chd", Reference: "ref-shenmue", Title: "Shenmue"}, {RelPath: "dreamcast/Crazy Taxi.chd", Reference: "ref-taxi", Title: "Crazy Taxi"}},
	}
	tree := t.TempDir()
	for _, kept := range []saves.Named{
		{Console: "gba", Save: "ref-metroid", Game: saves.KnownGame{Title: "Metroid Fusion", ID: "ref-metroid", Copy: "Metroid Fusion (E) [!].gba"}},
		{Console: "dreamcast", Save: "MK-51058", Game: saves.KnownGame{Title: "Shenmue", ID: "ref-shenmue"}},
		{Console: "dreamcast", Save: "T-8108D", Game: saves.KnownGame{Title: "Soul Calibur", ID: "ref-parti"}},
	} {
		if err := saves.Remember(tree, kept); err != nil {
			t.Fatal(err)
		}
	}
	named := NameSaves(tree, []saves.Game{
		{Console: "gba", ID: "ref-metroid", Reference: "ref-metroid"},
		{Console: "nds", ID: "Final Fantasy IV (Europe)"},
		{Console: "psp", ID: "ULES01376"},
		{Console: "wii", ID: "RMCP", Title: "Mario Kart Wii"},
		{Console: "dreamcast", ID: "MK-51058"},
		{Console: "dreamcast", ID: "T-8108D"},
		{Console: "dreamcast", ID: "INCONNU"},
		{Console: "gc", ID: "GM4P", Title: "MarioKart Double Dash!!"},
	}, func(consoleID string) []LibraryGame { return library[consoleID] })

	want := []saves.Game{
		{Console: "gba", ID: "ref-metroid", Title: "Metroid Fusion", Reference: "ref-metroid", Disk: "Gamebox", Path: "gba/Metroid Fusion.zip", Copy: "Metroid Fusion (E) [!].gba"},
		{Console: "nds", ID: "Final Fantasy IV (Europe)", Title: "Final Fantasy IV", Reference: "ref-ff4", Path: "nds/Final Fantasy IV (Europe).zip"},
		{Console: "psp", ID: "ULES01376", Title: "Tekken 6", Reference: "ref-tekken", Path: "psp/Tekken 6 [ULES-01376].iso"},
		{Console: "wii", ID: "RMCP", Title: "Mario Kart Wii", Reference: "ref-kart", Path: "wii/Mario Kart Wii [RMCP01].wbfs"},
		{Console: "dreamcast", ID: "MK-51058", Title: "Shenmue", Reference: "ref-shenmue", Path: "dreamcast/Shenmue.chd"},
		// Le jeu est parti : ses états portent encore sa référence, sa carte aussi.
		{Console: "dreamcast", ID: "T-8108D", Title: "Soul Calibur", Reference: "ref-parti"},
		{Console: "dreamcast", ID: "INCONNU"},
		{Console: "gc", ID: "GM4P", Title: "MarioKart Double Dash!!"},
	}
	for index, game := range named {
		if game != want[index] {
			t.Errorf("%s/%s : %+v, attendu %+v", game.Console, game.ID, game, want[index])
		}
	}
	if kept, _ := saves.Known(tree)("gba", "ref-metroid"); kept.Copy != "Metroid Fusion (E) [!].gba" {
		t.Errorf("la copie jouée est oubliée : %+v", kept)
	}
	if kept, _ := saves.Known(tree)("nds", "Final Fantasy IV (Europe)"); kept.ID != "ref-ff4" {
		t.Errorf("le jeu trouvé n'est pas retenu : %+v", kept)
	}
}
