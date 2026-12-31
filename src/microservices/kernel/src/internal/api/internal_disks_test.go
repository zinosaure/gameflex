package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/go-chi/chi/v5"

	"gameflex/emuparams"
	"gameflex/kernel/internal/docker"
	"gameflex/storage"
	"gameflex/storage/installs"
	"gameflex/storage/listing"
)

// testDisk — un disque interne de test : un dossier rangé comme la
// bibliothèque (roms/<console>/…), avec ces fichiers.
func testDisk(t *testing.T, name string, present bool, files ...string) docker.InternalDisk {
	t.Helper()
	dir := t.TempDir()
	for _, file := range files {
		target := filepath.Join(dir, "roms", filepath.FromSlash(file))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	return docker.InternalDisk{Name: name, Dir: dir, HostDir: "/hote/" + name, Present: present}
}

// withDisks — le serveur voit ces disques internes, dans cet ordre.
func withDisks(server *Server, disks ...docker.InternalDisk) {
	server.internalDisks = func(context.Context) []docker.InternalDisk { return disks }
}

// UN JEU SE JOUE DEPUIS LE PREMIER ENDROIT QUI L'A (chantier 23) : la
// bibliothèque principale, puis les disques internes dans l'ordre. Un disque
// absent est sauté, même s'il a le jeu.
func TestAGameIsFoundInTheLibraryFirstThenOnTheDisksInOrder(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Mario.nes")
	absent := testDisk(t, "a-absent", false, "nes/Zelda.nes")
	first := testDisk(t, "b-premier", true, "nes/Mario.nes", "nes/Zelda.nes")
	second := testDisk(t, "c-second", true, "nes/Zelda.nes", "nes/Metroid.nes")
	withDisks(server, absent, first, second)
	ctx := context.Background()

	cases := map[string]string{"Mario.nes": "", "Zelda.nes": "b-premier", "Metroid.nes": "c-second"}
	for file, wantDisk := range cases {
		_, _, disk, err := server.findRom(ctx, "nes", storage.RomID("nes", file))
		if err != nil {
			t.Fatalf("%s introuvable : %v", file, err)
		}
		got := ""
		if disk != nil {
			got = disk.Name
		}
		if got != wantDisk {
			t.Fatalf("%s trouvé sur %q, attendu %q (vide = bibliothèque)", file, got, wantDisk)
		}
	}
	if _, _, _, err := server.findRom(ctx, "nes", storage.RomID("nes", "Kirby.nes")); err == nil {
		t.Fatal("un jeu absent partout a été trouvé")
	}
}

// UN JEU QUI EST À PLUSIEURS ENDROITS SE JOUE À CELUI QUE LA PAGE MONTRAIT (`#1067`) : jouer la copie du SSD lançait celle du
// disque dur. Un disque qui n'est plus là, ou qui ne l'a pas, laisse l'ordre habituel.
func TestTheCopyOnScreenIsTheOneThatPlays(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Mario.nes")
	absent := testDisk(t, "a-absent", false, "nes/Zelda.nes")
	first := testDisk(t, "b-premier", true, "nes/Mario.nes", "nes/Zelda.nes")
	second := testDisk(t, "c-second", true, "nes/Mario.nes", "nes/Zelda.nes")
	withDisks(server, absent, first, second)

	for _, one := range []struct{ file, shown, want string }{
		{"Mario.nes", "", ""}, {"Mario.nes", "c-second", "c-second"}, {"Zelda.nes", "c-second", "c-second"},
		{"Zelda.nes", "", "b-premier"}, {"Zelda.nes", "a-absent", "b-premier"}, {"Mario.nes", "inconnu", ""},
	} {
		_, _, disk, err := server.findCopy(context.Background(), "nes", storage.RomID("nes", one.file), one.shown)
		got := ""
		if disk != nil {
			got = disk.Name
		}
		if err != nil || got != one.want {
			t.Errorf("%s montré sur %q : joué sur %q %v, attendu %q", one.file, one.shown, got, err, one.want)
		}
	}
}

// LA LISTE D'UN DISQUE : ses jeux, avec la même référence que dans la
// bibliothèque, et le nom du disque. Un disque absent répond 503, un nom
// inconnu 404.
func TestTheListOfADiskCarriesItsGamesAndItsName(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Mario.nes")
	disk := testDisk(t, "ssd", true, "nes/Mario.nes", "nes/Zelda.nes")
	withDisks(server, disk, testDisk(t, "usb", false))

	router := chi.NewRouter()
	router.Get("/{consoleId}/roms", server.handleRetroRoms)
	get := func(query string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/nes/roms?"+query, nil))

		return recorder
	}

	recorder := get("disk=ssd")
	var answer struct {
		Data []map[string]any `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK {
		t.Fatalf("liste du disque = %d %s", recorder.Code, recorder.Body.String())
	}
	if len(answer.Data) != 2 {
		t.Fatalf("2 jeux attendus sur le disque, %d", len(answer.Data))
	}
	for _, rom := range answer.Data {
		if rom["disk"] != "ssd" || rom["kind"] != nil {
			t.Fatalf("un jeu de disque interne est un jeu d'ici qui dit son disque : %v", rom)
		}
	}
	if answer.Data[0]["reference"] != storage.RomID("nes", "Mario.nes") {
		t.Fatalf("référence différente de celle de la bibliothèque : %v", answer.Data[0]["reference"])
	}

	if code := get("disk=usb").Code; code != http.StatusServiceUnavailable {
		t.Fatalf("disque absent : %d, attendu 503", code)
	}
	if code := get("disk=nulle-part").Code; code != http.StatusNotFound {
		t.Fatalf("disque inconnu : %d, attendu 404", code)
	}
}

// POUR UN AMI, LA BIBLIOTHÈQUE ET LES DISQUES INTERNES NE FONT QU'UN : un jeu
// présent à deux endroits n'y est qu'une fois, et les compteurs suivent.
func TestAFriendSeesTheLibraryAndTheDisksAsOne(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Mario.nes")
	withDisks(server,
		testDisk(t, "ssd", true, "nes/Mario.nes", "nes/Zelda.nes", "gba/Golden Sun.gba"),
		testDisk(t, "usb", true, "nes/Zelda.nes", "nes/Metroid.nes"),
	)

	served := listing.New(listing.SelfSource, "ici")
	served.SetSection(listing.Roms, map[string][]listing.Item{
		"nes": {{ID: storage.RomID("nes", "Mario.nes"), Name: "Mario"}},
	}, served.Header.UpdatedAt)
	server.withInternalDisks(context.Background(), &served)

	names := map[string]bool{}
	for _, item := range served.Roms["nes"] {
		if names[item.Name] {
			t.Fatalf("%s listé deux fois", item.Name)
		}
		names[item.Name] = true
	}
	if len(served.Roms["nes"]) != 3 || !names["Mario"] || !names["Zelda"] || !names["Metroid"] {
		t.Fatalf("nes : %v, attendu Mario, Zelda, Metroid", served.Roms["nes"])
	}
	if len(served.Roms["gba"]) != 1 {
		t.Fatalf("une console qui n'est que sur un disque manque : %v", served.Roms["gba"])
	}
	counts := served.Header.Sections[listing.Roms].Consoles
	if counts["nes"] != 3 || counts["gba"] != 1 {
		t.Fatalf("compteurs %v, attendu nes 3, gba 1", counts)
	}
}

// LE MENU GARDE UNE CONSOLE DONT LES JEUX NE SONT PLUS QUE SUR UN DISQUE, et
// un jeu présent deux fois ne compte qu'une fois.
func TestConsoleCountsIncludeTheDisksWithoutDoubles(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Mario.nes")
	withDisks(server,
		testDisk(t, "ssd", true, "nes/Mario.nes", "nes/Zelda.nes", "gba/Golden Sun.gba"),
		testDisk(t, "usb", true, "nes/Zelda.nes"),
	)

	counts := server.mergedConsoleCounts(context.Background(), map[string]int{"nes": 1}, nil)
	if counts["nes"] != 2 || counts["gba"] != 1 {
		t.Fatalf("compteurs %v, attendu nes 2 (Mario, Zelda), gba 1", counts)
	}
}

// UN DISQUE CACHÉ PAR LE COMPTE NE COMPTE PAS, mais un jeu qu'il partage avec
// un disque montré compte une fois : Zelda est aussi sur « ssd ». La page
// retirait du total tout ce que le disque caché avait, Zelda compris (*FF XVI*
// sur Gamebox et Nuxbox, Nuxbox caché : « Bibliothèque (1) » pour deux ports).
func TestConsoleCountsSkipTheHiddenDisksButKeepTheirSharedGames(t *testing.T) {
	server, _ := listingServer(t)
	withDisks(server,
		testDisk(t, "ssd", true, "nes/Mario.nes", "nes/Zelda.nes"),
		testDisk(t, "usb", true, "nes/Zelda.nes", "nes/Metroid.nes", "gba/Golden Sun.gba"),
	)

	counts := server.mergedConsoleCounts(context.Background(), map[string]int{}, map[string]bool{"usb": true})
	if counts["nes"] != 2 || counts["gba"] != 0 {
		t.Fatalf("compteurs %v, attendu nes 2 (Mario, Zelda) et rien en gba", counts)
	}
}

// LE LISTING N'EST PAS LE DISQUE : des jeux retirés de la bibliothèque à la
// main restent dans son listing jusqu'au parcours. Leur copie sur un disque
// interne ne doit pas les compter une seconde fois.
func TestConsoleCountsDoNotDoubleWhatTheListingStillShows(t *testing.T) {
	server, root := listingServer(t, "roms/nes/Mario.nes", "roms/nes/Zelda.nes")
	withDisks(server, testDisk(t, "ssd", true, "nes/Mario.nes", "nes/Zelda.nes"))
	server.selfItems(listing.Roms, "nes") // le listing est construit, avec les deux jeux

	if err := os.RemoveAll(filepath.Join(root, "roms")); err != nil {
		t.Fatal(err)
	}
	counts := server.mergedConsoleCounts(context.Background(), map[string]int{"nes": 2}, nil)
	if counts["nes"] != 2 {
		t.Fatalf("nes compte %d, attendu 2 (les deux jeux, une seule fois)", counts["nes"])
	}
}

// LES JEUX PC D'UN DISQUE SONT CEUX QUI Y SONT INSTALLÉS, dans son compte comme dans sa liste (chantier 99) : ses
// installateurs n'y comptent pas. Le porteur, 2026-12-09 : FC 27 et Wukong installés sur Nuxbox, leurs installateurs
// sur Gamebox — Gamebox comptait 5 jeux PC et n'en listait aucun, Nuxbox 0 pour 2 listés, et la page, qui ne demande
// que les disques qui en comptent, ne les montrait pas.
func TestADiskCountsItsInstalledPCGamesNotItsInstallers(t *testing.T) {
	sources := testDisk(t, "Gamebox", true, "pc/FC 27/setup.exe", "nes/Mario.nes")
	installed := testDisk(t, "Nuxbox", true)
	writeSized(t, installs.InstalledDir(installed.Dir, "pc", "FC 27", docker.PCInstalledFile), 0)
	if err := os.WriteFile(installs.InstalledDir(installed.Dir, "pc", "FC 27", docker.PCSourceFile), []byte("FC 27\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	server := &Server{}

	if view := server.diskView(sources); view.Consoles["pc"] != 0 || view.Consoles["nes"] != 1 {
		t.Fatalf("le disque des installateurs : %v, attendu nes 1 et aucun jeu PC", view.Consoles)
	}
	view := server.diskView(installed)
	roms, err := diskRoms(installed, "pc", "")
	if err != nil || view.Consoles["pc"] != 1 || len(roms) != 1 || roms[0].Title != "FC 27" {
		t.Fatalf("le disque de l'installation : compte %v, liste %+v (%v), attendu FC 27 une fois", view.Consoles, roms, err)
	}

	// UN AMI VOIT LES MÊMES (`#940`, le porteur, 2026-12-10 : « j'ai pas encore installé les jeux PC hitman et Lara
	// Croft mais pourtant la fédération me les proposé ») : le jeu installé, pas l'installateur.
	withDisks(server, sources, installed)
	served := listing.New(listing.SelfSource, "ici")
	served.SetSection(listing.Roms, map[string][]listing.Item{}, served.Header.UpdatedAt)
	server.withInternalDisks(context.Background(), &served)
	if pc := served.Roms["pc"]; len(pc) != 1 || pc[0].Name != "FC 27" || !pc[0].InstalledOnly {
		t.Fatalf("les jeux PC servis à un ami : %+v, attendu FC 27 installé, sans son installateur", pc)
	}
	if counts := served.Header.Sections[listing.Roms].Consoles; counts["pc"] != 1 || counts["nes"] != 1 {
		t.Fatalf("compteurs servis : %v, attendu pc 1, nes 1", counts)
	}
}

// UN JEU PC INSTALLÉ MONTRE L'ÉMULATEUR DE SON INSTALLATION (le porteur, 2026-12-09, « Verrouillé ») : son correctif
// le désigne, et la liste le dit à la fiche (installedWith). Sans correctif, rien.
func TestAnInstalledPCGameShowsTheEmulatorOfItsInstallation(t *testing.T) {
	previous := paramsRoot
	paramsRoot = t.TempDir()
	t.Cleanup(func() { paramsRoot = previous })
	installed := testDisk(t, "Nuxbox", true)
	for _, game := range []string{"FC 27", "Black Myth Wukong"} {
		writeSized(t, installs.InstalledDir(installed.Dir, "pc", game, docker.PCInstalledFile), 0)
		if err := os.WriteFile(installs.InstalledDir(installed.Dir, "pc", game, docker.PCSourceFile), []byte(game+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	wukong := storage.RomID("pc", "Black Myth Wukong")
	proton, ok := docker.EmulatorParamsRef("pc", "Proton (streamex)")
	if !ok {
		t.Fatal("Proton n'a pas de paramètres")
	}
	if err := (emuparams.Store{Root: paramsRoot}).InstallPatch(proton, "", wukong, "Black Myth Wukong", "", emuparams.Choices{}, nil); err != nil {
		t.Fatal(err)
	}
	server := &Server{}
	withDisks(server, installed)

	roms, err := diskRoms(installed, "pc", "")
	if err != nil || len(roms) != 2 {
		t.Fatalf("la liste : %+v %v", roms, err)
	}
	server.withInstalledCores(context.Background(), "pc", roms)
	for _, rom := range roms {
		want := map[string]string{"Black Myth Wukong": "Proton (streamex)", "FC 27": ""}[rom.Title]
		if rom.InstalledWith != want {
			t.Fatalf("%s : installé avec %q, attendu %q", rom.Title, rom.InstalledWith, want)
		}
	}
}
