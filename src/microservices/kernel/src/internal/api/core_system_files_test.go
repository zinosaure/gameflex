package api

import (
	"bytes"
	"context"
	"debug/elf"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"gameflex/kernel/internal/retro_files"
	"gameflex/libretro/biosdir"
	"gameflex/libretro/coreabi"
)

// systemFilesFrom — un faux libretro pour les fichiers des émulateurs (biosdir.InstallSystemFiles).
func systemFilesFrom(t *testing.T, status int, file, content string) {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write(zipOf(t, file, []byte(content)))
	}))
	previous := biosdir.SystemFilesBase
	biosdir.SystemFilesBase = server.URL + "/"
	t.Cleanup(func() {
		biosdir.SystemFilesBase = previous
		server.Close()
	})
}

// UN ÉMULATEUR S'INSTALLE AVEC SES FICHIERS (`#1059`), rangés à côté des BIOS ; s'ils ne viennent pas, rien ne s'installe et le geste
// se refait.
func TestAnEmulatorIsInstalledWithItsFiles(t *testing.T) {
	variantBuildbots(t, elfHeader(elf.EM_AARCH64))
	server, cores := coresServer(t)
	core := filepath.Join(cores, "wii", retro_files.CoreFileName("dolphin"))

	systemFilesFrom(t, http.StatusBadGateway, "", "")
	if status, answer := downloadVariants(t, server, "wii", "dolphin"); status != http.StatusBadGateway {
		t.Fatalf("libretro en panne : %d %v", status, answer)
	}
	if _, err := os.Stat(core); err == nil {
		t.Fatal("l'émulateur est installé sans ses fichiers")
	}

	systemFilesFrom(t, http.StatusOK, "dolphin-emu/Sys/Wii/setting.txt", "Wii")
	if status, answer := downloadVariants(t, server, "wii", "dolphin"); status != http.StatusOK {
		t.Fatalf("réponse %d %v", status, answer)
	}
	if content, err := os.ReadFile(filepath.Join(server.retroBiosRoot(), "dolphin-emu", "Sys", "Wii", "setting.txt")); err != nil || string(content) != "Wii" {
		t.Errorf("les fichiers de Dolphin : %q, %v", content, err)
	}
	if _, err := os.Stat(core); err != nil {
		t.Error("l'émulateur devait être installé")
	}
}

// PRIS D'UN DISQUE, IL LES CHERCHE AUSSI, et s'en passe quand libretro ne répond pas : l'émulateur est déjà là.
func TestAnEmulatorFromADiskGetsItsFilesToo(t *testing.T) {
	server, root := listingServer(t)
	withDisks(server, diskWith(t, "ssd", map[string]string{"cores/psp/ppsspp_libretro.so": "psp", "cores/gc/dolphin_libretro.so": "gc"}))
	router := diskStorageRouter(server)

	systemFilesFrom(t, http.StatusOK, "PPSSPP/ppge_atlas.zim", "police")
	if imported := call(router, http.MethodPost, "/disks/ssd/storage/cores", map[string]string{"consoleId": "psp", "name": "ppsspp"}); imported.Code != http.StatusOK {
		t.Fatalf("import : %d %s", imported.Code, imported.Body.String())
	}
	if _, err := os.Stat(filepath.Join(root, "bios", "PPSSPP", "ppge_atlas.zim")); err != nil {
		t.Error("PPSSPP est là sans ses polices")
	}
	systemFilesFrom(t, http.StatusBadGateway, "", "")
	if imported := call(router, http.MethodPost, "/disks/ssd/storage/cores", map[string]string{"consoleId": "gc", "name": "dolphin"}); imported.Code != http.StatusOK {
		t.Errorf("sans Internet, un émulateur du disque s'importe quand même : %d %s", imported.Code, imported.Body.String())
	}
}

// UN ÉMULATEUR QUI LIT SON PROPRE DOSSIER N'A PAS DE BIOS À CHOISIR (biosdir.OwnFolder) : ni sur la fiche d'un jeu, ni par défaut.
func TestNoBiosToChooseWhereTheEmulatorReadsItsOwnFolder(t *testing.T) {
	server, root := listingServer(t)
	for _, file := range []string{"psp/ppge_atlas.zim", "ps1/scph5501.bin"} {
		path := filepath.Join(root, "bios", file)
		_ = os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for consoleID, wanted := range map[string]int{"psp": 0, "ps1": 1} {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		request.SetPathValue("consoleId", consoleID)
		server.handleRetroBios(recorder, request)
		var answer struct {
			Data []retro_files.BiosEntry `json:"data"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || len(answer.Data) != wanted {
			t.Errorf("%s : %s, attendu %d BIOS au choix", consoleID, recorder.Body, wanted)
		}
	}
	sections := []consoleSection{{ConsoleID: "psp", Items: []storeItem{{Name: "ppge_atlas.zim"}}}, {ConsoleID: "ps1", Items: []storeItem{{Name: "scph5501.bin"}}}}
	markChoices(sections, "bios")
	if sections[0].Items[0].Choose != "" || sections[1].Items[0].Choose != "bios" {
		t.Errorf("par défaut : %+v", sections)
	}
}

// UN AMI PEUT PRÊTER LE CŒUR D'UNE AUTRE MACHINE (`#1060`), celui d'un Raspberry Pi : il ne s'installe pas.
func TestACoreOfAnotherMachineFromAFriendIsRefused(t *testing.T) {
	target := filepath.Join(t.TempDir(), "nes", "fceumm_libretro.so")
	from := func(machine elf.Machine) func() (io.ReadCloser, error) {
		return func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(elfHeader(machine))), nil }
	}
	if _, err := importIntoLibrary(context.Background(), from(elf.EM_AARCH64), target, zipRefuse); !errors.Is(err, coreabi.ErrIncompatible) {
		t.Errorf("un cœur arm64 : %v", err)
	}
	if left, _ := os.ReadDir(filepath.Dir(target)); len(left) > 0 {
		t.Errorf("laissé dans la bibliothèque : %v", left)
	}
	if _, err := importIntoLibrary(context.Background(), from(elf.EM_X86_64), target, zipRefuse); err != nil {
		t.Errorf("celui de ce serveur : %v", err)
	}
}
