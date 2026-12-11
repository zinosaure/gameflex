package metadata

import (
	"path/filepath"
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
