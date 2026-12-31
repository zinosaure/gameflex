package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gameflex/emuparams"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
	"gameflex/metadata"
	"gameflex/storage"
	"gameflex/storage/installs"
	"gameflex/storage/listing"
)

// pcInstallation — un préfixe de jeu PC sous `root` : sa source, et achevé ou non.
func pcInstallation(t *testing.T, root, name, source string, installed bool) {
	t.Helper()
	writeSized(t, installs.InstalledDir(root, "pc", name, "system.reg"), 4)
	if err := os.WriteFile(installs.InstalledDir(root, "pc", name, docker.PCSourceFile), []byte(source+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if installed {
		writeSized(t, installs.InstalledDir(root, "pc", name, docker.PCInstalledFile), 1)
	}
}

func pcNames(items []listing.Item) map[string]listing.Item {
	names := map[string]listing.Item{}
	for _, item := range items {
		names[item.Name] = item
	}

	return names
}

// withDisk — un disque interne présent, Nuxbox, dans un dossier de test.
func withDisk(server *Server, dir string) {
	server.internalDisks = func(context.Context) []docker.InternalDisk {
		return []docker.InternalDisk{{Name: "Nuxbox", Dir: dir, Present: true}}
	}
}

// LA BIBLIOTHÈQUE LISTE LES JEUX PC INSTALLÉS, PAS LEURS SOURCES (chantier 99 ; le porteur, 2026-12-06 : « pour un jeu
// pc non installé, il ne faut pas qu'on puisse le voir dans le front ») : une source qui n'est installée nulle part
// n'est pas listée, quelle qu'elle soit ; une installation achevée l'est, à son emplacement — un disque liste les
// siennes, comme il liste ses jeux. Sa source à côté, elle voyage avec lui ; partie, il ne se télécharge pas.
func TestTheLibraryListsTheInstalledPCGames(t *testing.T) {
	library, nuxbox := t.TempDir(), t.TempDir()
	writeSized(t, library+"/roms/pc/setup_audacity.exe", 2)
	writeSized(t, library+"/roms/pc/Godot/Godot.exe", 2)
	pcInstallation(t, library, "Gone", "Gone", true)
	pcInstallation(t, library, "Half", "Half.exe", false)
	pcInstallation(t, nuxbox, "setup_audacity", "setup_audacity.exe", true)

	roots := libraryRoots{Roms: library + "/roms", Installs: library}
	shown := pcNames(librarySection(roots, listing.Roms)["pc"])
	for _, name := range []string{"setup_audacity", "Godot", "Half"} {
		if _, found := shown[name]; found {
			t.Fatalf("%s est listé ici sans y être installé : %+v", name, shown)
		}
	}
	gone, found := shown["Gone"]
	if !found || !gone.InstalledOnly || gone.ID != storage.RomID("pc", "Gone") || gone.Size == 0 {
		t.Fatalf("un jeu installé sans sa source : %+v", shown)
	}

	// Sur Nuxbox, l'installation d'une source qui est sur ce serveur : listée là, sans ses fichiers.
	disk := pcNames(romItems(libraryRoots{Roms: nuxbox + "/roms", Installs: nuxbox}, "pc"))
	if item, found := disk["setup_audacity"]; !found || !item.InstalledOnly || item.ID != storage.RomID("pc", "setup_audacity.exe") {
		t.Fatalf("l'installation d'un disque : %+v", disk)
	}

	// Godot, sans installateur, marqué ici : listé avec sa source, qui voyage avec lui.
	if _, err := docker.MarkPCPortable(docker.PCPlace{Root: library}, "Godot/Godot.exe"); err != nil {
		t.Fatal(err)
	}
	godot, found := pcNames(romItems(roots, "pc"))["Godot"]
	if !found || godot.InstalledOnly || len(godot.Files) == 0 || godot.Size < 2 {
		t.Fatalf("un jeu sans installateur : %+v", godot)
	}
}

// RÉGLAGES › JEUX PC › JEUX À INSTALLER : chaque source de roms/pc, de ce serveur puis de chaque disque, avec ce qu'elle
// lance et les emplacements où elle est installée ; un jeu sans installateur se marque installé, une fois par
// emplacement.
func TestThePCSourcesAreListedAndMarked(t *testing.T) {
	storageRoot, nuxbox := t.TempDir(), t.TempDir()
	freshListing(t)
	server := &Server{storageRoot: storageRoot}
	withDisk(server, nuxbox)
	writeSized(t, server.retroRomsRoot()+"/pc/setup_audacity.exe", 2)
	writeSized(t, server.retroRomsRoot()+"/pc/Godot/Godot.exe", 2)
	writeSized(t, nuxbox+"/roms/pc/Godot/Godot.exe", 2)
	pcInstallation(t, nuxbox, "setup_audacity", "setup_audacity.exe", true)

	pending := server.pendingInstalls(context.Background())
	byPlace := map[string]pendingInstall{}
	for _, entry := range pending {
		byPlace[entry.Disk+"/"+entry.Title] = entry
	}
	if len(pending) != 3 {
		t.Fatalf("trois sources : %+v", pending)
	}
	if entry := byPlace["/setup_audacity"]; len(entry.InstalledOn) != 1 || entry.InstalledOn[0] != "Nuxbox" {
		t.Fatalf("Audacity, installé sur Nuxbox : %+v", entry)
	}
	if entry := byPlace["Nuxbox/Godot"]; len(entry.InstalledOn) != 0 {
		t.Fatalf("Godot de Nuxbox : %+v", entry)
	}

	router := installsRouter(server)
	mark := func(body string) int {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/storage/installs/pc/portable", strings.NewReader(body)))

		return recorder.Code
	}
	reference := storage.RomID("pc", "Godot")
	// Sans installateur, il est marqué là où est sa source, sans emplacement à choisir.
	if code := mark(`{"reference":"` + reference + `","source":"Nuxbox"}`); code != http.StatusOK {
		t.Fatalf("marqué : %d", code)
	}
	if code := mark(`{"reference":"` + reference + `","source":"Nuxbox"}`); code != http.StatusConflict {
		t.Fatalf("marqué deux fois : %d", code)
	}
	if code := mark(`{"reference":"` + reference + `","source":"Gamebox"}`); code != http.StatusConflict {
		t.Fatalf("un disque absent : %d", code)
	}
	for _, entry := range server.pendingInstalls(context.Background()) {
		if entry.Title == "Godot" && (len(entry.InstalledOn) != 1 || entry.InstalledOn[0] != "Nuxbox") {
			t.Fatalf("Godot, installé sur Nuxbox, où est sa source : %+v", entry)
		}
	}

	var places struct {
		Data struct {
			Places []installsPlace `json:"places"`
		} `json:"data"`
	}
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/storage/installs/pc/places", nil))
	if json.Unmarshal(recorder.Body.Bytes(), &places) != nil || len(places.Data.Places) != 2 || places.Data.Places[1].Disk != "Nuxbox" ||
		places.Data.Places[0].TotalBytes == 0 {
		t.Fatalf("les emplacements : %s", recorder.Body.String())
	}

	// Les installations, de chaque emplacement ; la désinstallation dit le sien.
	var answer installsAnswer
	recorder = httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/storage/installs/pc", nil))
	var envelope struct {
		Data installsAnswer `json:"data"`
	}
	if json.Unmarshal(recorder.Body.Bytes(), &envelope) != nil {
		t.Fatal(recorder.Body.String())
	}
	answer = envelope.Data
	disks := map[string]string{}
	for _, entry := range answer.Entries {
		disks[entry.Name] = entry.Disk
	}
	if disks["setup_audacity"] != "Nuxbox" || disks["Godot"] != "Nuxbox" || len(answer.Entries) != 2 {
		t.Fatalf("installations : %+v", answer.Entries)
	}
	recorder = httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodDelete, "/storage/installs/pc?name=setup_audacity&disk=Nuxbox", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("désinstallé : %d %s", recorder.Code, recorder.Body.String())
	}
}

// UN JEU INSTALLÉ CHANGE DE DISQUE (`#1065`) : une tâche suivie ; à sa fin il est au nouvel emplacement, et la bibliothèque le sait.
func TestAnInstalledGameMovesFromItsSheet(t *testing.T) {
	storageRoot, nuxbox := t.TempDir(), t.TempDir()
	freshListing(t)
	server := &Server{storageRoot: storageRoot}
	withDisk(server, nuxbox)
	pcInstallation(t, nuxbox, "Hades", "Hades", true)
	router := installsRouter(server)
	move := func(body string) (int, map[string]any) {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/storage/installs/pc/move", strings.NewReader(body)))
		answer := map[string]any{}
		_ = json.Unmarshal(recorder.Body.Bytes(), &answer)

		return recorder.Code, answer
	}
	for body, want := range map[string]string{
		`{"name":"Hades","disk":"Nuxbox","to":"Gamebox"}`: "installs_disk_absent",
		`{"name":"Absent","disk":"Nuxbox","to":""}`:       "not_found",
		`{"name":"Hades","disk":"Nuxbox","to":"Nuxbox"}`:  "installed_there",
	} {
		if status, answer := move(body); status < http.StatusBadRequest || answer["errorCode"] != want {
			t.Errorf("%s : %d %v, attendu %s", body, status, answer, want)
		}
	}
	server.ensureSelf()
	status, answer := move(`{"name":"Hades","disk":"Nuxbox","to":""}`)
	data, _ := answer["data"].(map[string]any)
	id, _ := data["downloadId"].(string)
	if status != http.StatusAccepted || id == "" {
		t.Fatalf("accepté : %d %v", status, answer)
	}
	steps, last, _, known := server.downloads.Subscribe(id, "")
	if !known {
		t.Fatal("la tâche ne se suit pas")
	}
	for step := range steps {
		last = step
	}
	if last.Type != "done" {
		t.Fatalf("la tâche : %+v", last)
	}
	if games := server.selfItems(listing.Roms, "pc"); len(games) != 1 || games[0].Name != "Hades" {
		t.Fatalf("la bibliothèque de ce serveur : %+v", games)
	}
	if games := pcRomEntries(diskRoots(docker.InternalDisk{Name: "Nuxbox", Dir: nuxbox, Present: true})); len(games) != 0 {
		t.Fatalf("l'ancien disque l'a encore : %+v", games)
	}
}

// L'EMPLACEMENT DE STEAM (chantier 99) : rien de choisi avant sa première configuration ; un disque absent est refusé ;
// choisi, Steam vit sous lui.
func TestTheSteamPlaceIsChosenOnce(t *testing.T) {
	storageRoot, nuxbox := t.TempDir(), t.TempDir()
	freshListing(t)
	server := &Server{storageRoot: storageRoot}
	withDisk(server, nuxbox)
	t.Cleanup(config.ForgetSteamPlace)
	put := func(disk string) int {
		recorder := httptest.NewRecorder()
		server.handlePutSteamPlace(recorder, httptest.NewRequest(http.MethodPut, "/api/v1/steam/place", strings.NewReader(`{"disk":"`+disk+`"}`)))

		return recorder.Code
	}
	if config.SteamConfigured() {
		t.Fatal("Steam configuré d'office")
	}
	if code := put("Gamebox"); code != http.StatusConflict {
		t.Fatalf("un disque absent : %d", code)
	}
	if code := put("Nuxbox"); code != http.StatusOK || !config.SteamConfigured() || config.SteamOn() != "Nuxbox" {
		t.Fatalf("Nuxbox : %d", code)
	}
	config.ForgetSteamPlace()
	LoadSteamPlace(storageRoot)
	if config.SteamOn() != "Nuxbox" || !config.SteamConfigured() {
		t.Fatal("relu au démarrage")
	}
}

// UNE SOURCE DIT SES MISES À JOUR ET SES INSTALLATIONS INACHEVÉES (chantier 99) : les programmes du dossier updates de
// sa source, à installer là où elle l'est par son installateur ; et ses installations inachevées, que sa
// pré-installation reprend ou supprime (Réglages › Consoles › PC › Installations est retirée).
func TestAPCSourceSaysItsUpdatesAndUnfinishedInstallations(t *testing.T) {
	storageRoot, nuxbox := t.TempDir(), t.TempDir()
	freshListing(t)
	server := &Server{storageRoot: storageRoot}
	withDisk(server, nuxbox)
	writeSized(t, server.retroRomsRoot()+"/pc/Hades/setup_hades.exe", 2)
	writeSized(t, server.retroRomsRoot()+"/pc/Hades/updates/patch_1.1.exe", 2)
	writeSized(t, server.retroRomsRoot()+"/pc/Hades/updates/readme.txt", 2)
	writeSized(t, server.retroRomsRoot()+"/pc/Godot/Godot.exe", 2)
	pcInstallation(t, storageRoot, "Hades", "Hades", true)
	pcInstallation(t, nuxbox, "Hades", "Hades", false)
	pcInstallation(t, storageRoot, "Godot", "Godot", true)
	writeSized(t, installs.InstalledDir(storageRoot, "pc", "Godot", docker.PCPortableFile), 1)

	byTitle := map[string]pendingInstall{}
	for _, entry := range server.pendingInstalls(context.Background()) {
		byTitle[entry.Title] = entry
	}
	hades := byTitle["Hades"]
	if len(hades.InstalledOn) != 1 || hades.InstalledOn[0] != "" || len(hades.Updatable) != 1 || hades.Updatable[0] != "" {
		t.Fatalf("Hades, installé ici par son installateur : %+v", hades)
	}
	if len(hades.Updates) != 1 || hades.Updates[0] != "patch_1.1.exe" {
		t.Fatalf("ses mises à jour : %+v", hades.Updates)
	}
	if len(hades.Unfinished) != 1 || hades.Unfinished[0] != (unfinishedInstall{Disk: "Nuxbox", Name: "Hades"}) {
		t.Fatalf("son installation inachevée sur Nuxbox : %+v", hades.Unfinished)
	}
	if godot := byTitle["Godot"]; len(godot.InstalledOn) != 1 || len(godot.Updatable) != 0 || len(godot.Updates) != 0 {
		t.Fatalf("Godot, sans installateur : rien à mettre à jour : %+v", godot)
	}
}

// « SI C'EST BON ÇA PASSE EN INSTALLED » (le porteur, 2026-12-09) : une installation inachevée de Nuxbox, dite réussie
// par l'administrateur, devient un jeu installé de Nuxbox — il est dans sa liste, plus parmi les inachevées. Sans
// raccourci de son installateur, c'est refusé (422) et elle reste inachevée.
func TestAnUnfinishedPCInstallationSaidGoodJoinsTheList(t *testing.T) {
	storageRoot, nuxbox := t.TempDir(), t.TempDir()
	freshListing(t)
	server := &Server{storageRoot: storageRoot}
	withDisk(server, nuxbox)
	writeSized(t, server.retroRomsRoot()+"/pc/Test Game/setup.exe", 2)
	writeSized(t, server.retroRomsRoot()+"/pc/Sans raccourci/setup.exe", 2)
	pcInstallation(t, nuxbox, "Test Game", "Test Game", false)
	pcInstallation(t, nuxbox, "Sans raccourci", "Sans raccourci", false)
	shortcut, err := os.ReadFile(filepath.Join("..", "docker", "testdata", "test-game.lnk"))
	if err != nil {
		t.Fatal(err)
	}
	started := time.Now().Add(-time.Hour)
	for _, name := range []string{"Test Game", "Sans raccourci"} {
		marker := installs.InstalledDir(nuxbox, "pc", name, docker.PCInstallingFile)
		writeSized(t, marker, 0)
		if err := os.Chtimes(marker, started, started); err != nil {
			t.Fatal(err)
		}
	}
	menu := installs.InstalledDir(nuxbox, "pc", "Test Game", "drive_c", "ProgramData", "Microsoft", "Windows", "Start Menu", "Programs", "Test Game.lnk")
	if err := os.MkdirAll(filepath.Dir(menu), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(menu, shortcut, 0o644); err != nil {
		t.Fatal(err)
	}

	router := installsRouter(server)
	confirm := func(body string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/storage/installs/pc/confirm", strings.NewReader(body)))

		return recorder
	}
	if recorder := confirm(`{"name":"Test Game","disk":"Nuxbox"}`); recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `TestGame\\game.exe`) {
		t.Fatalf("dite réussie : %d %s", recorder.Code, recorder.Body.String())
	}
	if recorder := confirm(`{"name":"Sans raccourci","disk":"Nuxbox"}`); recorder.Code != http.StatusUnprocessableEntity || !strings.Contains(recorder.Body.String(), "no_shortcut") {
		t.Fatalf("sans raccourci : %d %s", recorder.Code, recorder.Body.String())
	}
	if code := confirm(`{"name":"Test Game","disk":"Nuxbox"}`).Code; code != http.StatusConflict {
		t.Fatalf("une seconde fois : %d", code)
	}
	if code := confirm(`{"name":"Absent","disk":"Nuxbox"}`).Code; code != http.StatusNotFound {
		t.Fatalf("une installation absente : %d", code)
	}
	if code := confirm(`{"name":"Test Game","disk":"Gamebox"}`).Code; code != http.StatusConflict {
		t.Fatalf("un disque absent : %d", code)
	}

	byTitle := map[string]pendingInstall{}
	for _, entry := range server.pendingInstalls(context.Background()) {
		byTitle[entry.Title] = entry
	}
	if game := byTitle["Test Game"]; len(game.InstalledOn) != 1 || game.InstalledOn[0] != "Nuxbox" || len(game.Unfinished) != 0 {
		t.Fatalf("Test Game, installé sur Nuxbox : %+v", game)
	}
	if bare := byTitle["Sans raccourci"]; len(bare.InstalledOn) != 0 || len(bare.Unfinished) != 1 {
		t.Fatalf("Sans raccourci, toujours inachevé : %+v", bare)
	}
}

// L'INSTALLATION EN PLUSIEURS ÉTAPES (`#1103`), telle que sa page la propose : ce que sa source peut lancer ; son installateur puis ses mises à jour tant qu'on n'a rien
// choisi ; les étapes de sa dernière installation ensuite, sans celles qui ne sont plus là.
func TestTheStepsOfAPCInstallationAreOffered(t *testing.T) {
	freshListing(t)
	previous := paramsRoot
	paramsRoot = t.TempDir()
	t.Cleanup(func() { paramsRoot = previous })
	server := &Server{storageRoot: t.TempDir()}
	for _, name := range []string{"setup.exe", "updates/patch.exe", "Redist/PhysX.msi", "lisezmoi.txt"} {
		writeSized(t, server.retroRomsRoot()+"/pc/Hades/"+name, 2)
	}
	router, reference := installsRouter(server), storage.RomID("pc", "Hades")
	plan := func(query string) (int, pcInstallPlan) {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/storage/installs/pc/programs?"+query, nil))
		var answer struct {
			Data pcInstallPlan `json:"data"`
		}
		_ = json.Unmarshal(recorder.Body.Bytes(), &answer)

		return recorder.Code, answer.Data
	}
	code, first := plan("reference=" + reference)
	if code != http.StatusOK || first.Several || first.Core != "" || strings.Join(first.Programs, " ") != "setup.exe Redist/PhysX.msi updates/patch.exe" || strings.Join(first.Steps, " ") != "setup.exe updates/patch.exe" {
		t.Fatalf("rien de choisi : %d %+v", code, first)
	}
	wine := emuparams.Ref{ConsoleID: "pc", Emulator: "wine"}
	if err := (emuparams.Store{Root: paramsRoot}).InstallPatch(wine, "", reference, "Hades", "", emuparams.Choices{}, []string{"Redist/PhysX.msi", "setup.exe", "parti.exe"}); err != nil {
		t.Fatal(err)
	}
	if code, kept := plan("reference=" + reference); code != http.StatusOK || !kept.Several || strings.Join(kept.Steps, " ") != "Redist/PhysX.msi setup.exe" ||
		kept.Core != "Wine (streamex)" {
		t.Fatalf("celles de sa dernière installation, et son émulateur : %d %+v", code, kept)
	}
	if code, _ := plan("reference=" + storage.RomID("pc", "Inconnu")); code != http.StatusNotFound {
		t.Fatalf("un jeu inconnu : %d", code)
	}
	if code, _ := plan("source=Absent&reference=" + reference); code != http.StatusConflict {
		t.Fatalf("un disque absent : %d", code)
	}
}

// UN JEU PC DONT IL NE RESTE QUE L'INSTALLATION GARDE SA FICHE (`#1089`) : sa source partie, ses métadonnées se lisent encore, sur le serveur comme sur le disque où elles
// étaient, pour lui et pour un ami, et ne passent pas pour orphelines. Sa source revenue, rien ne change ; désinstallé, il n'a plus de fiche.
func TestAnInstalledPCGameKeepsItsSheetWithoutItsSource(t *testing.T) {
	server, root := listingServer(t, "roms/pc/Hades/setup.exe", "roms/pc/Autre/setup.exe")
	server.config.JWTSecret = facadeTestSecret
	nuxbox := testDisk(t, "Nuxbox", true, "pc/Braid/setup.exe")
	withDisks(server, nuxbox)
	pcInstallation(t, root, "Hades", "Hades", true)
	pcInstallation(t, root, "Braid", "Braid", true)
	hades, braid := storage.RomID("pc", "Hades"), storage.RomID("pc", "Braid")
	for path, title := range map[string]string{
		filepath.Join(root, "metadata", "pc", hades):       "Hades, corrigé",
		filepath.Join(nuxbox.Dir, "metadata", "pc", braid): "Braid, sur son disque",
	} {
		if err := os.MkdirAll(filepath.Join(path, "manual"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(path, "manual", "source.json"), []byte(`{"title":"`+title+`"}`), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	router, admin := server.retroRouter(), statusToken(t, "gino", auth.RoleAdmin)
	read := func(path string) (int, string) {
		request := httptest.NewRequest(http.MethodGet, path, nil)
		request.Header.Set("Authorization", "Bearer "+admin)
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, request)

		return recorder.Code, recorder.Body.String()
	}
	kept := func(when string) {
		t.Helper()
		for reference, title := range map[string]string{hades: "Hades, corrigé", braid: "Braid, sur son disque"} {
			if code, body := read("/pc/roms/" + reference + "/metadata"); code != http.StatusOK || !strings.Contains(body, title) {
				t.Fatalf("%s, la fiche de « %s » : %d %s", when, title, code, body)
			}
		}
	}
	kept("la source là")

	for _, source := range []string{filepath.Join(root, "roms", "pc", "Hades"), filepath.Join(nuxbox.Dir, "roms", "pc", "Braid")} {
		if err := os.RemoveAll(source); err != nil {
			t.Fatal(err)
		}
	}
	freshListing(t)
	kept("la source partie")
	if gamePath, _, err := server.sheetGame(context.Background(), "pc", hades); err != nil || metadata.GameName(gamePath) != "Hades" {
		t.Fatalf("le nom du jeu, d'après son installation : %q %v", gamePath, err)
	}
	orphans := listedOrphans(t, untilGamesRead(t, func() *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/pc/metadata/orphans", nil)
		request.Header.Set("Authorization", "Bearer "+admin)
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, request)

		return recorder
	}))
	if len(orphans) != 0 {
		t.Fatalf("leurs métadonnées passent pour orphelines : %+v", orphans)
	}

	// Jamais installé, ou désinstallé : personne ne l'a.
	if err := os.RemoveAll(installs.InstalledDir(root, "pc", "Hades")); err != nil {
		t.Fatal(err)
	}
	for _, reference := range []string{hades, storage.RomID("pc", "Inconnu")} {
		if code, _ := read("/pc/roms/" + reference + "/metadata"); code != http.StatusNotFound {
			t.Fatalf("un jeu que personne n'a : %d", code)
		}
	}
}
