package api

// LE FICHIER D'ÉMULATEUR QU'ATTEND CHAQUE CONSOLE RÉCENTE (chantier 29).
//
// Les images des consoles ne portent plus leur émulateur, pour pouvoir se
// publier : chacune le déballe au lancement depuis `cores/<console>/`, et dit
// lequel par une étiquette (docker.RequiredEmulator). Trois endroits en
// tiennent compte :
//
//   - le lancement le refuse quand le fichier manque, en le nommant, plutôt
//     qu'un conteneur qui s'arrête au démarrage ;
//   - la fiche d'un jeu grise l'émulateur, comme un cœur libretro absent ;
//   - l'écran Émulateurs le montre manquant, et le télécharge chez son
//     éditeur, comme un cœur chez libretro.
//
// LA PRÉSENCE SE LIT SUR LE DISQUE, pas dans le listing : c'est le disque que
// le conteneur lira, et un fichier copié à la main doit compter tout de suite.

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/retro_files"
)

// requiredEmulators — les fichiers qu'attendent les images installées ici. Un
// test les donne par `server.emulatorsRequired` ; sinon c'est le manager qui
// lit les étiquettes des images.
//
// GARDÉS QUELQUES SECONDES (chantier 53) : lire les étiquettes inspecte chaque
// image Streamex par Docker, et la liste des émulateurs le faisait pour CHACUNE
// des quelque quarante-cinq consoles du registre — 4,7 s par liste sur la dev.
// Une image reconstruite se voit au plus `requiredEmulatorsFresh` après.
func (server *Server) requiredEmulators(ctx context.Context) []docker.RequiredEmulator {
	if server.emulatorsRequired != nil {
		return server.emulatorsRequired(ctx)
	}
	if server.manager == nil {
		return nil
	}
	items, _ := server.readImages(ctx)

	return items
}

// notInstalled — les consoles récentes dont l'image n'est pas sur cette machine (docker.NotInstalled) : la page d'une console
// donne à l'administrateur la commande qui l'y met (`#1053`).
func (server *Server) notInstalled(ctx context.Context) []string {
	switch {
	case server.consolesAbsent != nil:
		return server.consolesAbsent(ctx)
	case server.manager == nil:
		return []string{}
	}

	_, absent := server.readImages(ctx)

	return absent
}

// portsHere — un port tourne-t-il sur ce serveur (docker.PortsInstalled, `#1102`) ? Oui sans Docker à qui le demander (un essai).
func (server *Server) portsHere() bool {
	return server.manager == nil || server.manager.PortsInstalled(context.Background())
}

// requireImage — l'image de la console, avant le BIOS et l'émulateur (docker.ImageReady).
func (server *Server) requireImage(ctx context.Context, consoleID, core string) error {
	switch {
	case server.imageReady != nil:
		return server.imageReady(ctx, consoleID, core)
	case server.manager == nil:
		return nil
	}

	return server.manager.ImageReady(ctx, consoleID, core)
}

// readImages — ce qu'attendent les images, et les consoles qui n'en ont pas, relus quand la dernière lecture a vieilli.
func (server *Server) readImages(ctx context.Context) ([]docker.RequiredEmulator, []string) {
	cache := &server.requiredCache
	cache.mu.Lock()
	defer cache.mu.Unlock()
	if cache.items == nil || time.Since(cache.at) > requiredEmulatorsFresh {
		cache.items, cache.absent = server.manager.RequiredEmulators(ctx), server.manager.NotInstalled(ctx)
		cache.at = time.Now()
	}

	return slices.Clone(cache.items), slices.Clone(cache.absent)
}

// requiredEmulatorsFresh — combien de temps les étiquettes lues restent bonnes.
const requiredEmulatorsFresh = 15 * time.Second

// requiredEmulatorsCache — la dernière lecture des étiquettes. Zéro-valeur
// utilisable.
type requiredEmulatorsCache struct {
	mu     sync.Mutex
	at     time.Time
	items  []docker.RequiredEmulator
	absent []string
}

// requiredEmulatorFor — celui d'un lancement : l'émulateur choisi, ou le
// premier de la console, le même que le lancement prend.
func (server *Server) requiredEmulatorFor(ctx context.Context, consoleID, core string) (docker.RequiredEmulator, bool) {
	if core == "" {
		cores := docker.StreamexCores(consoleID)
		if len(cores) == 0 {
			return docker.RequiredEmulator{}, false
		}
		core = cores[0]
	}
	for _, need := range server.requiredEmulators(ctx) {
		if need.Console == consoleID && need.Core == core {
			return need, true
		}
	}

	return docker.RequiredEmulator{}, false
}

// emulatorInUse — le fichier qu'une partie prendrait : la version en service
// que l'administrateur a choisie (console_defaults.go) quand elle est de cet
// émulateur et toujours là ; sinon, parmi ceux qui répondent au motif de
// l'image, le dernier déposé. Le lancement passe ce nom au conteneur
// (GAMEFLEX_EMULATOR_CHOSEN), que consoles/unpack-emulator.sh déballe.
func (server *Server) emulatorInUse(need docker.RequiredEmulator) (string, os.FileInfo, bool) {
	dir := filepath.Join(server.retroCoresRoot(), need.Console)
	if chosen := server.consoleDefaultsOf(need.Console).EmulatorFile; chosen != "" {
		if matched, _ := filepath.Match(need.Pattern, chosen); matched {
			if info, err := os.Stat(filepath.Join(dir, chosen)); err == nil && !info.IsDir() {
				return chosen, info, true
			}
		}
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", nil, false
	}
	var (
		chosen string
		newest os.FileInfo
	)
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if matched, _ := filepath.Match(need.Pattern, entry.Name()); !matched {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		if newest == nil || info.ModTime().After(newest.ModTime()) {
			chosen, newest = entry.Name(), info
		}
	}

	return chosen, newest, newest != nil
}

// requireEmulator — avant une partie d'une console récente. Rien à exiger
// quand l'image manque : son lancement dit déjà qu'elle n'est pas installée.
func (server *Server) requireEmulator(ctx context.Context, consoleID, core string) error {
	need, ok := server.requiredEmulatorFor(ctx, consoleID, core)
	if !ok {
		return nil
	}
	if _, _, present := server.emulatorInUse(need); present {
		return nil
	}

	return fmt.Errorf("this console's emulator is missing from cores/%s/ — "+
		"download %s from Settings › Emulators", need.Console, need.File)
}

// requiredEmulatorItems — les lignes de l'écran Émulateurs pour ce
// qu'attendent les images, quand le listing ne les a pas déjà : la version
// testée quand le dossier n'en a aucune, à télécharger ; ou celle qu'une partie
// prendrait, copiée à la main depuis le dernier parcours.
func (server *Server) requiredEmulatorItems(ctx context.Context, consoleID string, listed map[string]bool) []storeItem {
	items := []storeItem{}
	for _, need := range server.requiredEmulators(ctx) {
		if need.Console != consoleID {
			continue
		}
		item := storeItem{Name: need.File, File: need.File, Scoped: true, Package: "server", Source: server.streamexIndexURL()}
		if name, info, present := server.emulatorInUse(need); present {
			item.Name, item.File, item.Installed, item.SizeBytes = name, name, true, info.Size()
		}
		if listed[item.Name] {
			continue
		}
		listed[item.Name] = true
		items = append(items, item)
	}

	return items
}

// markEmulatorFiles — sur chaque fichier d'émulateur de console récente :
// éprouvé ou non avec l'image installée, et celui qu'une partie prendrait.
func (server *Server) markEmulatorFiles(ctx context.Context, sections []consoleSection) {
	for _, need := range server.requiredEmulators(ctx) {
		inUse, _, _ := server.emulatorInUse(need)
		for index := range sections {
			if sections[index].ConsoleID != need.Console {
				continue
			}
			for item := range sections[index].Items {
				row := &sections[index].Items[item]
				if row.Package != "server" {
					continue
				}
				if matched, _ := filepath.Match(need.Pattern, row.Name); !matched {
					continue
				}
				tested := slices.Contains(need.Tested, row.Name)
				row.Tested = &tested
				row.InUse = row.Installed && row.Name == inUse
				if row.Installed {
					row.Version = wildcardPart(need.Pattern, row.Name)
				}
			}
		}
	}
}

// downloadRequiredEmulator — le bouton de l'écran Émulateurs, pour la version
// testée avec une image : elle descend chez l'éditeur, à l'adresse que dit
// l'image, et se range sous son nom. Une autre version déjà là n'empêche rien :
// la télécharger, c'est y revenir, puisqu'elle devient la dernière déposée.
// Faux pour un autre fichier : seule celle-là a une adresse connue.
func (server *Server) downloadRequiredEmulator(w http.ResponseWriter, r *http.Request, consoleID, name string) bool {
	var need docker.RequiredEmulator
	found := false
	for _, candidate := range server.requiredEmulators(r.Context()) {
		if candidate.Console == consoleID && candidate.File == name {
			need, found = candidate, true

			break
		}
	}
	if !found {
		return false
	}
	if _, err := os.Stat(filepath.Join(server.retroCoresRoot(), need.Console, need.File)); err == nil {
		writeErrorCode(w, http.StatusConflict, "already_installed", "this emulator is already here: delete it first to download it again")

		return true
	}
	// LE PAQUET STREAMEX QUI PORTE CE FICHIER (chantier 63) : son index, lu maintenant, le désigne ; il apporte aussi,
	// pour un émulateur que nous patchons, notre binaire posé par-dessus au lancement.
	index, err := fetchStreamexIndex(r.Context(), server.streamexIndexURL())
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "streamex_index_unreachable", err.Error())

		return true
	}
	pkg, ok := index.packageFor(need.Console, need.File)
	if !ok {
		writeErrorCode(w, http.StatusUnprocessableEntity, "emulator_no_package", "no streamex package offers "+need.File)

		return true
	}
	written, err := installStreamexPackage(r.Context(), pkg, filepath.Join(server.retroCoresRoot(), need.Console))
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "download_failed", err.Error())

		return true
	}
	writeJSON(w, http.StatusOK, map[string]any{"core": name, "consoleId": consoleID, "sizeBytes": written})

	return true
}

// markCoreVersions — la version d'un cœur libretro installé : la date de son
// fichier, sous sa console d'abord, puis à plat (emulatorVersion).
func (server *Server) markCoreVersions(sections []consoleSection) {
	for index := range sections {
		for item := range sections[index].Items {
			row := &sections[index].Items[item]
			if row.Package != "" || !row.Installed || row.Version != "" {
				continue
			}
			for _, path := range []string{
				filepath.Join(server.retroCoresRoot(), sections[index].ConsoleID, retro_files.CoreFileName(row.Name)),
				filepath.Join(server.retroCoresRoot(), retro_files.CoreFileName(row.Name)),
			} {
				if info, err := os.Stat(path); err == nil {
					row.Version = info.ModTime().UTC().Format("2006-01-02")

					break
				}
			}
		}
	}
}
