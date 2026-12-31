package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage/listing"
)

// drop — un fichier copié à la main, en deux fois.
func drop(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, err := file.WriteString("la moitié"); err != nil {
			t.Fatal(err)
		}
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
}

func eventually(t *testing.T, what string, done func() bool) {
	t.Helper()
	for deadline := time.Now().Add(15 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		if done() {
			return
		}
	}
	t.Fatal(what)
}

// CE QU'ON POSE APPARAÎT DE LUI-MÊME (`#1038`) : un jeu et un BIOS dans le dossier du serveur, un jeu sur un disque ; les pages
// ouvertes sont prévenues, console par console, et rien ne s'écrit pour un fichier qui n'est pas un jeu.
func TestFilesDroppedInTheLibraryAppearByThemselves(t *testing.T) {
	server, root := listingServer(t, "roms/nes/Metroid.nes", "bios/ps1/un.bin")
	disk := testDisk(t, "gamebox", true, "nes/Zelda.nes")
	withDisks(server, disk)
	listedRoms(t, server, "nes")
	server.startLibraryWatch()
	watcher := server.watch.Load()
	if watcher == nil {
		t.Skip("inotify indisponible ici")
	}
	t.Cleanup(watcher.Close)
	wake, stop := server.gamesChanged.Watch()
	defer stop()
	time.Sleep(200 * time.Millisecond)

	drop(t, filepath.Join(root, "roms", "nes", "Mario.nes"))
	drop(t, filepath.Join(root, "roms", "snes", "Zelda.sfc"))
	drop(t, filepath.Join(root, "roms", "gba", "lisez-moi.txt"))
	drop(t, filepath.Join(root, "bios", "ps1", "deux.bin"))
	drop(t, filepath.Join(disk.RomsDir(), "gbc", "Tetris.gb"))
	eventually(t, "les jeux posés ne sont pas dans la liste", func() bool {
		return len(server.selfItems(listing.Roms, "nes")) == 2 && len(server.selfItems(listing.Roms, "snes")) == 1
	})
	eventually(t, "le BIOS posé n'est pas dans la liste", func() bool { return len(server.selfItems(listing.Bios, "ps1")) == 2 })
	eventually(t, "le disque n'a pas prévenu", func() bool { return server.gamesChanged.Read()["gbc"] != 0 })
	changed := server.gamesChanged.Read()
	if changed["nes"] == 0 || changed["snes"] == 0 || changed["gba"] != 0 {
		t.Fatalf("les consoles changées : %v", changed)
	}
	select {
	case <-wake:
	default:
		t.Fatal("les pages n'ont pas été prévenues")
	}
	if size := listedRoms(t, server, "nes")[0]["sizeBytes"]; size != float64(len("la moitiéla moitié")) {
		t.Fatalf("la taille de Mario : %v", size)
	}

	// Retiré à la main, il part de la liste.
	if err := os.Remove(filepath.Join(root, "roms", "snes", "Zelda.sfc")); err != nil {
		t.Fatal(err)
	}
	eventually(t, "le jeu retiré est encore dans la liste", func() bool { return len(server.selfItems(listing.Roms, "snes")) == 0 })
}

// CE QUI A ÉTÉ POSÉ PENDANT L'ARRÊT se retrouve au démarrage ; sans rien de neuf, la date qu'un ami compare n'avance pas.
func TestFilesDroppedWhileTheServerWasStopped(t *testing.T) {
	server, root := listingServer(t, "roms/nes/Metroid.nes")
	listedRoms(t, server, "nes")
	before, err := listing.LoadHeader(listingCacheDir, listing.SelfKey)
	if err != nil {
		t.Fatal(err)
	}

	// Un serveur qui démarre, puis s'arrête : rien ne regarde plus le dossier.
	started := func() *Server {
		next := &Server{storageRoot: root}
		// Ce serveur-là s'arrête avec l'épreuve : la suivante a le sien.
		t.Cleanup(func() {
			retro_files.KeepIn("")
			retro_files.OnChange(nil)
			retro_files.Sizes.Open("", nil)
		})
		next.startSelfListing()
		eventually(t, "le démarrage n'est pas fini", func() bool { _, known := next.listingUpdatedAt(); return known })
		if watcher := next.watch.Load(); watcher != nil {
			watcher.Close()
		}

		return next
	}
	started()
	if header, _ := listing.LoadHeader(listingCacheDir, listing.SelfKey); !header.Sections[listing.Roms].UpdatedAt.Equal(before.Sections[listing.Roms].UpdatedAt) {
		t.Fatalf("la section a été réécrite : %v", header.Sections[listing.Roms])
	}

	drop(t, filepath.Join(root, "roms", "nes", "Zelda.nes"))
	time.Sleep(20 * time.Millisecond)
	again := started()
	if roms := listedRoms(t, again, "nes"); len(roms) != 2 {
		t.Fatalf("après le démarrage : %+v", roms)
	}
	if again.gamesChanged.Read()["nes"] == 0 {
		t.Fatal("une page restée ouverte doit relire la console")
	}
}

// OÙ POSER UN JEU, UN BIOS : les dossiers tels que la machine les voit.
func TestTheStorageFoldersAreTheOnesOfTheMachine(t *testing.T) {
	for _, one := range []struct{ host, roms, bios string }{{"/srv/gameflex", "/srv/gameflex/roms", "/srv/gameflex/bios"}, {"", "", ""}} {
		server := &Server{config: config.Config{StorageHostDir: one.host}}
		recorder := httptest.NewRecorder()
		server.handleStorageFolders(recorder, httptest.NewRequest(http.MethodGet, "/storage/folders", nil))
		var answer struct {
			Data struct {
				Roms string `json:"roms"`
				Bios string `json:"bios"`
			} `json:"data"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || answer.Data.Roms != one.roms || answer.Data.Bios != one.bios {
			t.Errorf("%q : %s", one.host, recorder.Body.String())
		}
	}
}
