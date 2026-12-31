package retro_files

import (
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"gameflex/storage/lastknown"
)

// Les catalogues vivent au niveau du paquet, un par racine : chaque test part
// d'un état neuf, sinon le premier scan d'un test décide de ce que voit le
// suivant.
func resetCatalog() {
	catalogsMu.Lock()
	catalogs = map[string]*catalogState{}
	catalogsMu.Unlock()
}

func writeGameFolder(t *testing.T, root, consoleID, title, file string) {
	t.Helper()
	dir := filepath.Join(root, consoleID, title)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", dir, err)
	}
	if err := os.WriteFile(filepath.Join(dir, file), []byte("x"), 0o644); err != nil {
		t.Fatalf("write %s: %v", file, err)
	}
}

// Le vrai bug du 2026-09-10 : le catalogue n'était scanné qu'une fois par vie
// du processus, donc un jeu déposé après le démarrage n'apparaissait jamais
// dans la liste — alors que le compteur de la console, lui, le voyait.
// LE COMPTEUR D'UNE CONSOLE EST LA LONGUEUR DE SA LISTE (#107). Un fichier
// libre que la console refuse (`notes.txt` pour gbc) n'est pas un jeu : la
// liste l'écarte, et le compteur ne doit pas l'annoncer. L'ancien compteur
// relisait le disque et comptait tout — mesuré sur la pile de dev : 521 jeux
// gbc annoncés pour 494 listés.
func TestTheConsoleCountIsTheLengthOfItsList(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	consoleDir := filepath.Join(root, "gbc")
	if err := os.MkdirAll(consoleDir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Tetris.gbc", "Pokemon Crystal.gbc", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(consoleDir, name), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	listed, err := ListCatalog(root, "gbc", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}

	counted := -1
	for _, summary := range CountCatalog(root) {
		if summary.ID == "gbc" {
			counted = summary.Count
		}
	}
	if len(listed) != 2 || counted != len(listed) {
		t.Fatalf("compteur gbc = %d pour %d jeu(x) listé(s), attendu 2 et 2", counted, len(listed))
	}
}

func TestAGameAddedAfterTheFirstScanShowsUp(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	writeGameFolder(t, root, "ps5", "Premier jeu", "eboot.bin")

	first, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	if len(first) != 1 {
		t.Fatalf("attendu 1 jeu au premier scan, obtenu %d", len(first))
	}

	writeGameFolder(t, root, "ps5", "Deuxième jeu", "eboot.bin")

	second, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog après ajout: %v", err)
	}
	if len(second) != 2 {
		t.Fatalf("le jeu ajouté après le premier scan reste invisible : %d jeu(x)", len(second))
	}
}

// Une console entière qui apparaît compte aussi : c'est la racine des roms
// qui change, pas un dossier de console déjà connu.
func TestAConsoleAddedAfterTheFirstScanShowsUp(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	writeGameFolder(t, root, "ps4", "Un jeu ps4", "game.pkg")

	if _, err := ListCatalog(root, "ps4", ""); err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	if games, _ := ListCatalog(root, "ps5", ""); len(games) != 0 {
		t.Fatalf("ps5 ne devrait rien avoir encore, obtenu %d", len(games))
	}

	writeGameFolder(t, root, "ps5", "Richman 11", "eboot.bin")

	games, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog ps5: %v", err)
	}
	if len(games) != 1 {
		t.Fatalf("la console apparue après le premier scan reste vide : %d jeu(x)", len(games))
	}
}

// Un fichier ajouté DANS un jeu-dossier ne change que la date de ce dossier —
// ni celle de la console, ni celle de la racine. C'est pour ça que chaque
// jeu-dossier est relevé séparément.
func TestAFileAddedInsideAGameFolderIsSeen(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	writeGameFolder(t, root, "ps5", "Richman 11", "eboot.bin")

	first, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	if len(first[0].Files) != 1 {
		t.Fatalf("attendu 1 fichier, obtenu %d", len(first[0].Files))
	}

	extra := filepath.Join(root, "ps5", "Richman 11", "param.json")
	if err := os.WriteFile(extra, []byte("{}"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	second, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog après ajout: %v", err)
	}
	if len(second[0].Files) != 2 {
		t.Fatalf("le fichier ajouté dans le jeu reste invisible : %v", second[0].Files)
	}
}

// Rien n'a bougé : le catalogue ne doit PAS se reconstruire (c'est tout
// l'intérêt du cache — le rendre à nouveau exact ne doit pas le rendre
// inutile).
func TestAnUnchangedLibraryIsNotRescanned(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	writeGameFolder(t, root, "ps5", "Richman 11", "eboot.bin")

	if _, err := ListCatalog(root, "ps5", ""); err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	first, _ := catalogFor(root).games.Known()
	if _, err := ListCatalog(root, "ps5", ""); err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	if again, _ := catalogFor(root).games.Known(); again != first {
		t.Fatal("bibliothèque inchangée et pourtant relue")
	}

	// Un dossier touché sans qu'aucun jeu ne change : relu, mais la date qu'un ami compare n'avance pas.
	if err := os.WriteFile(filepath.Join(root, "ps5", "lisez-moi.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(root, "ps5", "lisez-moi.txt")); err != nil {
		t.Fatal(err)
	}
	if at := CatalogScannedAt(root); !at.Equal(first.at) {
		t.Fatalf("rien n'a changé, et sa date avance (%v → %v)", first.at, at)
	}
}

// UN DISQUE QU'UNE COPIE OCCUPE NE RETIENT PAS LES PAGES (`#1064`) : le 2026-12-28, un jeu de 64 Go se copiait, et toutes les
// pages attendaient la relecture du disque. Elles ont ce qu'on savait ; le jeu arrivé se dit quand la relecture finit.
func TestABusyDiskDoesNotHoldTheList(t *testing.T) {
	resetCatalog()
	told := make(chan []string, 4)
	OnChange(func(consoleIDs []string) { told <- consoleIDs })
	t.Cleanup(func() { OnChange(nil) })
	root := t.TempDir()
	writeGameFolder(t, root, "ps5", "Astro Bot", "eboot.bin")
	if games, _ := ListCatalog(root, "ps5", ""); len(games) != 1 {
		t.Fatalf("%d jeux", len(games))
	}

	// Une lecture du disque qui ne finit pas : les suivantes attendent derrière elle.
	started, free := make(chan struct{}), make(chan struct{})
	go catalogFor(root).games.Update(func(last *catalogue, _ bool) (*catalogue, bool) {
		close(started)
		<-free

		return last, false
	})
	<-started
	writeGameFolder(t, root, "ps5", "Demon's Souls", "eboot.bin")
	writeGameFolder(t, root, "ps4", "Bloodborne", "eboot.bin")
	since := time.Now()
	for range 10 {
		games, _ := ListCatalog(root, "ps5", "")
		if len(games) != 1 || games[0].Title != "Astro Bot" || len(CountCatalog(root)) != 1 {
			t.Fatalf("pendant la copie : %+v", games)
		}
		if _, _, err := ResolveCatalogRom(root, "ps5", games[0].Reference); err != nil {
			t.Fatalf("le jeu qu'on montre ne se lance pas : %v", err)
		}
	}
	if waited := time.Since(since); waited > 2*lastknown.Patience {
		t.Fatalf("trente lectures ont attendu %v", waited)
	}

	close(free)
	select {
	case consoleIDs := <-told:
		if !slices.Equal(consoleIDs, []string{"ps4", "ps5"}) {
			t.Fatalf("consoles dites : %v", consoleIDs)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("les pages parties sans les jeux arrivés n'ont pas été prévenues")
	}
	if games, _ := ListCatalog(root, "ps5", ""); len(games) != 2 {
		t.Fatalf("après la copie : %+v", games)
	}
}

// APRÈS UN REDÉMARRAGE, les pages ont ce que le dernier catalogue disait, même d'un disque qui ne répond pas encore ; il ne passe
// pas pour à jour, et tout se relit.
func TestTheCatalogOutlivesARestart(t *testing.T) {
	kept, root := t.TempDir(), t.TempDir()
	restart := func() {
		resetCatalog()
		KeepIn(kept)
	}
	t.Cleanup(func() { KeepIn("") })
	restart()
	writeGameFolder(t, root, "ps5", "Astro Bot", "eboot.bin")
	writeGameFolder(t, root, "nes", "Metroid", "Metroid.nes")
	before, _ := ListCatalog(root, "ps5", "")
	at := CatalogScannedAt(root)

	restart()
	free := make(chan struct{})
	started := make(chan struct{})
	go catalogFor(root).games.Update(func(last *catalogue, _ bool) (*catalogue, bool) {
		close(started)
		<-free

		return readAgain(t, root, last), false
	})
	<-started
	if after, _ := ListCatalog(root, "ps5", ""); !reflect.DeepEqual(after, before) {
		t.Fatalf("après le redémarrage : %+v, avant : %+v", after, before)
	}
	if _, current := CatalogPaths(root, "ps5"); current {
		t.Fatal("ce qui est gardé d'avant passe pour à jour")
	}
	close(free)
	// La page partie sans attendre a laissé une relecture en route : elle finit avant que l'épreuve efface ses dossiers.
	RefreshCatalog(root)
	if games, _ := ListCatalog(root, "nes", ""); len(games) != 1 || games[0].Files[0] != "Metroid.nes" {
		t.Fatalf("relu : %+v", games)
	}

	// Rien n'a changé pendant l'arrêt : la date qu'un ami compare n'avance pas.
	restart()
	if again := CatalogScannedAt(root); !again.Equal(at) {
		t.Fatalf("sa date avance sans que rien change : %v → %v", at, again)
	}
}

func readAgain(t *testing.T, root string, last *catalogue) *catalogue {
	t.Helper()
	found, err := readCatalog(root, last, nil)
	if err != nil {
		t.Error(err)
	}

	return found
}

// SEUL CE QUI A BOUGÉ SE ROUVRE : un jeu-dossier dont la date n'a pas changé garde ce qu'on en a lu, sauf si on le désigne.
func TestOnlyWhatMovedIsOpenedAgain(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	date := time.Now().Add(-time.Hour).Truncate(time.Second)
	// quietly — un fichier de plus dans un jeu, sans que la date de son dossier bouge.
	quietly := func(title, file string) {
		t.Helper()
		writeGameFolder(t, root, "ps5", title, file)
		if err := os.Chtimes(filepath.Join(root, "ps5", title), date, date); err != nil {
			t.Fatal(err)
		}
	}
	files := func() map[string]int {
		games, err := ListCatalog(root, "ps5", "")
		if err != nil {
			t.Fatal(err)
		}
		found := map[string]int{}
		for _, game := range games {
			found[game.Title] = len(game.Files)
			if game.SizeBytes != int64(len(game.Files)) {
				t.Fatalf("%s : %d octets pour %d fichiers d'un octet", game.Title, game.SizeBytes, len(game.Files))
			}
		}

		return found
	}
	quietly("Un", "eboot.bin")
	quietly("Deux", "eboot.bin")
	files()
	quietly("Un", "param.json")
	quietly("Deux", "param.json")
	writeGameFolder(t, root, "ps5", "Trois", "eboot.bin")
	if got := files(); !reflect.DeepEqual(got, map[string]int{"Un": 1, "Deux": 1, "Trois": 1}) {
		t.Fatalf("un jeu de plus a fait rouvrir les autres : %v", got)
	}
	if err := RescanCatalog(root, map[string][]string{"ps5": {"Un"}, "ps4": {""}}); err != nil {
		t.Fatal(err)
	}
	if got := files(); !reflect.DeepEqual(got, map[string]int{"Un": 2, "Deux": 1, "Trois": 1}) {
		t.Fatalf("« Un » désigné : %v", got)
	}
	if err := RescanCatalog(root, nil); err != nil {
		t.Fatal(err)
	}
	if got := files(); !reflect.DeepEqual(got, map[string]int{"Un": 2, "Deux": 2, "Trois": 1}) {
		t.Fatalf("tout désigné : %v", got)
	}
}

// La référence d'un jeu ne doit pas changer d'un scan à l'autre : les favoris
// et l'historique la stockent (deriveRomID est déterministe — ce test est là
// pour que le rescan automatique ne le remette pas en cause par accident).
func TestReferencesSurviveARescan(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	writeGameFolder(t, root, "ps5", "Richman 11", "eboot.bin")

	before, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	writeGameFolder(t, root, "ps5", "Un autre jeu", "eboot.bin")
	after, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}

	var found string
	for _, game := range after {
		if game.Title == before[0].Title {
			found = game.Reference
		}
	}
	if found != before[0].Reference {
		t.Fatalf("la référence a changé au rescan : %q → %q", before[0].Reference, found)
	}
}

// Un jeu ARBORESCENT (le cas PS5) : la taille annoncée doit être celle du jeu
// entier, pas seulement de sa racine. Avant, la bibliothèque affichait 30 Mo
// pour un jeu de 3,2 Go.
func TestAGameSizeCountsItsSubfolders(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	game := filepath.Join(root, "ps5", "Richman 11")
	if err := os.MkdirAll(filepath.Join(game, "Media", "Modules"), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(game, "eboot.bin"), make([]byte, 100), 0o644); err != nil {
		t.Fatalf("write eboot: %v", err)
	}
	if err := os.WriteFile(filepath.Join(game, "Media", "level0"), make([]byte, 4000), 0o644); err != nil {
		t.Fatalf("write level0: %v", err)
	}
	if err := os.WriteFile(filepath.Join(game, "Media", "Modules", "PS5Util.prx"), make([]byte, 900), 0o644); err != nil {
		t.Fatalf("write prx: %v", err)
	}

	games, err := ListCatalog(root, "ps5", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	if len(games) != 1 {
		t.Fatalf("attendu 1 jeu, obtenu %d", len(games))
	}
	if games[0].SizeBytes != 5000 {
		t.Fatalf("taille attendue 5000 (racine + sous-dossiers), obtenue %d", games[0].SizeBytes)
	}
	// Files reste la racine : c'est ce qu'on voit en ouvrant le dossier.
	if len(games[0].Files) != 1 || games[0].Files[0] != "eboot.bin" {
		t.Fatalf("Files devrait ne lister que la racine, obtenu %v", games[0].Files)
	}
}

// « PC (PORTS) » MONTRE LES JEUX DES AUTRES CONSOLES QU'UN PORT ACCEPTE (`#1102`), les mêmes : leur référence et leur taille, comptés
// comme ils sont listés, et la console à qui ils sont. Une autre version d'Astro Bot n'y est pas, ni un dossier `roms/ports`. Quand l'un part, les deux consoles ont changé.
func TestThePortsConsoleShowsTheSameGames(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	for title, param := range map[string]string{
		"Astro Bot": `{"titleId":"PPSA21567","contentVersion":"01.019.000"}`, "Astro Bot, plus récent": `{"titleId":"PPSA21567","contentVersion":"01.020.000"}`,
	} {
		writeGameFolder(t, root, "ps5", title, "eboot.bin")
		dir := filepath.Join(root, "ps5", title, "sce_sys")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "param.json"), []byte(param), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	writeGameFolder(t, root, "ports", "Un dossier posé là", "jeu.bin")

	theirs, err := ListCatalog(root, "ps5", "Astro Bot")
	if err != nil || len(theirs) != 2 {
		t.Fatalf("la PS5 : %+v (%v)", theirs, err)
	}
	listed, err := ListCatalog(root, "ports", "")
	if err != nil || len(listed) != 1 {
		t.Fatalf("PC (Ports) : %+v (%v)", listed, err)
	}
	if listed[0].Console != "ps5" || len(listed[0].Ports) != 1 || theirs[0].Console != "" || theirs[0].Ports != nil {
		t.Errorf("à qui est le jeu, et quel port le joue : %+v, et chez la PS5 %+v", listed[0], theirs[0])
	}
	shown := listed[0]
	shown.Console, shown.Ports = "", nil
	if !reflect.DeepEqual(shown, theirs[0]) || shown.SizeBytes == 0 {
		t.Errorf("PC (Ports) montre %+v, la PS5 %+v", shown, theirs[0])
	}
	if source, ok := CatalogConsole(root, "ports", shown.Reference); !ok || source != "ps5" {
		t.Errorf("la console de ce jeu : %q (%v)", source, ok)
	}
	if source, ok := CatalogConsole(root, "ports", theirs[1].Reference); ok {
		t.Errorf("un jeu que PC (Ports) ne montre pas a une console : %q", source)
	}
	counts := map[string]int{}
	for _, summary := range CountCatalog(root) {
		counts[summary.ID] = summary.Count
	}
	if counts["ports"] != 1 || counts["ps5"] != 2 {
		t.Errorf("les comptes : %v", counts)
	}
	// Un serveur où aucun port ne tourne n'en montre pas.
	PortsHere(func() bool { return false })
	defer PortsHere(nil)
	if err := RescanCatalog(root, nil); err != nil {
		t.Fatal(err)
	}
	if left, _ := ListCatalog(root, "ports", ""); len(left) != 0 {
		t.Errorf("sans port ici : %+v", left)
	}
	PortsHere(nil)
	if err := RescanCatalog(root, nil); err != nil {
		t.Fatal(err)
	}

	if err := os.RemoveAll(filepath.Join(root, "ps5", "Astro Bot")); err != nil {
		t.Fatal(err)
	}
	RefreshCatalog(root)
	if changed := gamesOf(root).changed; !slices.Contains(changed, "ports") || !slices.Contains(changed, "ps5") {
		t.Errorf("les consoles changées : %v", changed)
	}
	if left, _ := ListCatalog(root, "ports", ""); len(left) != 0 {
		t.Errorf("encore là : %+v", left)
	}
}

// LA MÊME RÉFÉRENCE PARTOUT — ou un jeu listé ne se lance pas.
//
// Le kernel donne cette référence au navigateur ; le runtime rétro la reçoit au
// lancement et la retrouve avec SA copie de la dérivation
// (runtimes/retrogaming, catalog.go), et internal/catalog l'accepte aussi comme
// identifiant. Trois copies d'un calcul qui doivent rendre la même chaîne, dans
// trois paquets qui ne peuvent pas s'importer : la valeur est figée à
// l'identique dans chacun, pour qu'une dérive casse le test du paquet qui a
// dérivé plutôt que chaque lancement. L'EXTENSION COMPTE : depuis le
// 2026-09-18 la dérivation porte sur le nom SUR LE DISQUE, donc sur
// « Super Mario Bros..nes » et non sur le titre « Super Mario Bros. ».
func TestReferencesMatchTheSharedGoldenValue(t *testing.T) {
	const golden = "a16f8b20-e5e2-5991-a712-a4d77ef85a7e"
	if got := deriveRomID("nes", "Super Mario Bros..nes"); got != golden {
		t.Fatalf("deriveRomID(nes, Super Mario Bros..nes) = %s, want %s", got, golden)
	}

	resetCatalog()
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "nes"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "nes", "Super Mario Bros..nes"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	roms, err := ListCatalog(root, "nes", "")
	if err != nil || len(roms) != 1 || roms[0].Reference != golden {
		t.Errorf("ListCatalog(nes) = %+v, %v — want une seule entrée de référence %s", roms, err, golden)
	}
}

// DEUX RACINES, DEUX CATALOGUES (chantier 23). La bibliothèque principale et un
// disque interne se lisent l'un après l'autre : chacune garde ses jeux, la
// même référence se résout dans chacune vers SON fichier, et un jeu ajouté sur
// l'une n'apparaît pas dans l'autre.
func TestEachRootKeepsItsOwnCatalog(t *testing.T) {
	resetCatalog()
	local, disk := t.TempDir(), t.TempDir()
	writeGameFolder(t, local, "ps5", "Richman 11", "eboot.bin")
	writeGameFolder(t, disk, "ps5", "Richman 11", "eboot.bin")
	writeGameFolder(t, disk, "ps5", "Astro Bot", "eboot.bin")

	localGames, _ := ListCatalog(local, "ps5", "")
	diskGames, _ := ListCatalog(disk, "ps5", "")
	if len(localGames) != 1 || len(diskGames) != 2 {
		t.Fatalf("jeux : local %d (1 attendu), disque %d (2 attendus)", len(localGames), len(diskGames))
	}

	reference := localGames[0].Reference
	localPath, _, err := ResolveCatalogRom(local, "ps5", reference)
	if err != nil {
		t.Fatalf("résolution locale : %v", err)
	}
	diskPath, _, err := ResolveCatalogRom(disk, "ps5", reference)
	if err != nil {
		t.Fatalf("résolution sur le disque : %v", err)
	}
	if localPath != filepath.Join(local, "ps5", "Richman 11") || diskPath != filepath.Join(disk, "ps5", "Richman 11") {
		t.Fatalf("chaque racine doit rendre SON dossier : %s, %s", localPath, diskPath)
	}

	writeGameFolder(t, disk, "ps5", "Demon's Souls", "eboot.bin")
	if games, _ := ListCatalog(local, "ps5", ""); len(games) != 1 {
		t.Fatalf("un jeu ajouté sur le disque apparaît dans le local : %d jeux", len(games))
	}
	if games, _ := ListCatalog(disk, "ps5", ""); len(games) != 3 {
		t.Fatalf("le jeu ajouté sur le disque n'y apparaît pas : %d jeux", len(games))
	}
}

// LE MOTEUR D'UN JEU (chantier 36) : le catalogue le pose au scan, depuis la
// racine du jeu et son dossier `Media/` — la règle partagée avec le téléphone
// (storage.GameEngine). Un jeu sans marqueur n'en a pas.
func TestTheCatalogKnowsAGameEngine(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	writeGameFolder(t, root, "ps4", "Melody of Memory", "eboot.bin")
	writeGameFolder(t, root, "ps4", filepath.Join("Melody of Memory", "Media"), "boot.config")
	writeGameFolder(t, root, "ps4", "FIFA 22", "package.mft")
	writeGameFolder(t, root, "ps4", "FIFA 22", "Engine.Render.Core2.PlatformPs4.prx")
	writeGameFolder(t, root, "ps4", filepath.Join("FIFA 22", "Data"), "layout.toc")
	writeGameFolder(t, root, "ps4", "Sonic Mania Plus", "data.rsdk")

	listed, err := ListCatalog(root, "ps4", "")
	if err != nil {
		t.Fatalf("ListCatalog: %v", err)
	}
	engines := map[string]string{}
	for _, rom := range listed {
		engines[rom.Title] = rom.Engine
	}
	want := map[string]string{"Melody of Memory": "unity", "FIFA 22": "frostbite", "Sonic Mania Plus": ""}
	for title, engine := range want {
		if got, found := engines[title]; !found || got != engine {
			t.Errorf("%s : moteur %q (listé : %v), attendu %q", title, got, found, engine)
		}
	}
}

// LES CHEMINS D'UNE CONSOLE, LUS EN MÉMOIRE SEULEMENT (chantier 53) : CatalogPaths ne construit rien — un catalogue
// jamais lu n'est pas « à jour », et le reste après l'appel ; construit, il rend les chemins de ResolveCatalogRom ; un
// jeu déposé depuis le refait passer pour périmé, jusqu'au prochain ListCatalog.
func TestCatalogPathsReadOnlyWhatIsInMemory(t *testing.T) {
	resetCatalog()
	root := t.TempDir()
	consoleDir := filepath.Join(root, "nes")
	if err := os.MkdirAll(consoleDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(consoleDir, "Mario.nes"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	writeGameFolder(t, root, "nes", "Zelda", "Zelda.nes")

	if paths, current := CatalogPaths(root, "nes"); current || len(paths) != 0 {
		t.Fatalf("jamais lu : %d chemins, à jour %v", len(paths), current)
	}
	if paths, current := CatalogPaths(root, "nes"); current || len(paths) != 0 {
		t.Fatalf("CatalogPaths a construit le catalogue : %d chemins, à jour %v", len(paths), current)
	}

	games, _ := ListCatalog(root, "nes", "")
	paths, current := CatalogPaths(root, "nes")
	if !current || len(paths) != len(games) || len(games) != 2 {
		t.Fatalf("construit : %d chemins pour %d jeux, à jour %v", len(paths), len(games), current)
	}
	for _, game := range games {
		resolved, _, err := ResolveCatalogRom(root, "nes", game.Reference)
		if err != nil || paths[game.Reference] != resolved {
			t.Fatalf("%s : %q, ResolveCatalogRom %q (%v)", game.Title, paths[game.Reference], resolved, err)
		}
	}

	if err := os.WriteFile(filepath.Join(consoleDir, "Metroid.nes"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, current := CatalogPaths(root, "nes"); current {
		t.Fatal("un jeu déposé depuis : le catalogue se dit encore à jour")
	}
	ListCatalog(root, "nes", "")
	if paths, current := CatalogPaths(root, "nes"); !current || len(paths) != 3 {
		t.Fatalf("refait : %d chemins, à jour %v", len(paths), current)
	}
}
