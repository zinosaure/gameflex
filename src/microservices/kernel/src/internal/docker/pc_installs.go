package docker

// LES INSTALLATIONS DE JEUX PC (chantier 99) : un préfixe Wine par jeu et par emplacement, sous
// <emplacement>/installs/pc/<jeu>, nommé d'après sa source (pcGame). Le kernel y garde le nom de la source à chaque
// partie (PCSourceFile) ; run-pc.sh y écrit ce que lance le jeu installé quand son installateur a fini
// (PCInstalledFile) ; un jeu sans installateur y a son marqueur (PCPortableFile).
//
// L'EMPLACEMENT SE CHOISIT À L'INSTALLATION (le porteur, 2026-12-06 : « pas besoin d'avoir la possibilité de changer
// l'emplacement. Ce qu'il faut c'est juste avant d'installer le jeu, une étape qui demande où installer le jeu ») : ce
// serveur, ou un disque interne présent (/mnt/<nom>). Un même jeu peut s'installer sur plusieurs : chaque installation
// est un jeu de son emplacement, comme un jeu d'une autre console est un jeu de sa source (« Ça liste les jeux avec la
// source. Vu que le même jeu peut être sur différentes sources. Alors pour pc c'est pareil »). Il se joue depuis celui que la
// page montrait (PCPlaceFirst), sinon depuis le premier qui l'a, comme tout jeu : ce serveur, puis les disques dans leur ordre.

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"gameflex/kernel/internal/catalog"
	"gameflex/storage"
	"gameflex/storage/installs"
)

// PCPlace — un emplacement où s'installent les jeux PC : ce serveur (Disk vide), ou un disque interne présent.
type PCPlace struct {
	// Disk — le nom du disque interne ; vide : le dossier de ce serveur.
	Disk string
	// Root — la racine sous laquelle vit installs/, vue du kernel (installs.InstalledDir).
	Root string
}

// PCPlaces — les emplacements des jeux PC : le dossier de ce serveur `storageRoot`, puis chaque disque interne présent
// de `disks`, dans leur ordre.
func PCPlaces(storageRoot string, disks []InternalDisk) []PCPlace {
	places := []PCPlace{{Root: storageRoot}}
	for _, disk := range disks {
		if disk.Present {
			places = append(places, PCPlace{Disk: disk.Name, Root: disk.Dir})
		}
	}

	return places
}

// PCPlaceNamed — l'emplacement `disk` parmi `places` (vide : ce serveur).
func PCPlaceNamed(places []PCPlace, disk string) (PCPlace, bool) {
	for _, place := range places {
		if place.Disk == disk {
			return place, true
		}
	}

	return PCPlace{}, false
}

// PCPlaceFirst — ces emplacements, le disque de ce nom en tête (DiskFirst).
func PCPlaceFirst(places []PCPlace, disk string) []PCPlace {
	return first(places, func(place PCPlace) bool { return disk != "" && place.Disk == disk })
}

// PCInstallation — l'installation d'un jeu PC à un emplacement, lue sans parcourir son contenu.
type PCInstallation struct {
	// Place — son emplacement.
	Place PCPlace
	// Name — son dossier sous installs/pc/ : le nom du jeu que la liste montre.
	Name string
	// Source — le nom de sa source sous roms/pc (PCSourceFile) ; vide sans lui.
	Source string
	// Installed — le jeu se lance : son installateur a fini (PCInstalledFile), ou il n'en a pas (Portable).
	Installed bool
	// Portable — un jeu sans installateur (PCPortableFile) : il se lance depuis sa source.
	Portable bool
}

// Reference — sa référence de bibliothèque, celle de sa source (storage.RomID) ; vide sans source connue.
func (installation PCInstallation) Reference() string {
	if installation.Source == "" {
		return ""
	}

	return storage.RomID("pc", installation.Source)
}

// Dir — son préfixe, vu du kernel.
func (installation PCInstallation) Dir() string {
	return installs.InstalledDir(installation.Place.Root, "pc", installation.Name)
}

// PCInstalledAt — quand le jeu du préfixe `prefix` a été installé (son marqueur), ou, inachevé, quand son dossier a bougé : ce
// qu'il pèse se remesure alors (storage/foldersize). Une partie n'y change rien, elle qui réécrit le registre de Wine toutes
// les trente secondes ; sa fin le fait remesurer (api, followInstallSessions).
func PCInstalledAt(prefix string) time.Time {
	for _, name := range []string{PCInstalledFile, PCPortableFile, ""} {
		if info, err := os.Stat(filepath.Join(prefix, name)); err == nil {
			return info.ModTime()
		}
	}

	return time.Time{}
}

// readPCInstallation — l'installation du dossier `name` sous `place` ; fausse quand il n'existe pas.
func readPCInstallation(place PCPlace, name string) (PCInstallation, bool) {
	installation := PCInstallation{Place: place, Name: name}
	prefix := installation.Dir()
	if info, err := os.Stat(prefix); err != nil || !info.IsDir() {
		return installation, false
	}
	installation.Source = PCInstallSource(prefix)
	if _, err := os.Stat(filepath.Join(prefix, PCPortableFile)); err == nil {
		installation.Installed, installation.Portable = true, true
	} else if _, err := os.Stat(filepath.Join(prefix, PCInstalledFile)); err == nil {
		installation.Installed = true
	}

	return installation, true
}

// PCInstallations — les installations de jeux PC d'un emplacement, par ordre de nom.
func PCInstallations(place PCPlace) []PCInstallation {
	children, err := os.ReadDir(installs.InstalledDir(place.Root, "pc"))
	if err != nil {
		return nil
	}
	found := []PCInstallation{}
	for _, child := range children {
		if !child.IsDir() || strings.HasPrefix(child.Name(), ".") {
			continue
		}
		if installation, ok := readPCInstallation(place, child.Name()); ok {
			found = append(found, installation)
		}
	}
	sort.Slice(found, func(i, j int) bool { return strings.ToLower(found[i].Name) < strings.ToLower(found[j].Name) })

	return found
}

// PCInstallSource — le nom de la source d'une installation PC (PCSourceFile, sous son préfixe `prefix`) ; vide sans
// lui, ou s'il ne nomme pas une entrée de roms/pc.
func PCInstallSource(prefix string) string {
	raw, err := os.ReadFile(filepath.Join(prefix, PCSourceFile))
	source := strings.TrimSpace(string(raw))
	if err != nil || source == "" || source == "." || source == ".." || strings.ContainsAny(source, `/\`) {
		return ""
	}

	return source
}

// PCInstallationOf — l'installation du jeu de source `relPath` (son RelPath au catalogue) à `place`, achevée ou non ;
// fausse quand rien n'y a été lancé.
func PCInstallationOf(place PCPlace, relPath string) (PCInstallation, bool) {
	return readPCInstallation(place, installs.PCGame(relPath))
}

// FindPCInstallation — l'installation achevée du jeu de source `relPath` au premier emplacement qui l'a.
func FindPCInstallation(places []PCPlace, relPath string) (PCInstallation, bool) {
	for _, place := range places {
		if installation, ok := PCInstallationOf(place, relPath); ok && installation.Installed {
			return installation, true
		}
	}

	return PCInstallation{}, false
}

// InstalledPCGame — un jeu installé dont la source n'est plus là, au premier emplacement qui l'a : par le nom que la
// liste montre (celui de son dossier), par sa référence, ou par le nom de sa source. Son RelPath est le nom de sa
// source : la partie retrouve ainsi le même préfixe (pcGame) et la même référence (pcSource).
func InstalledPCGame(places []PCPlace, identifier string) (catalog.Game, PCInstallation, bool) {
	needle := strings.TrimSpace(identifier)
	if needle == "" {
		return catalog.Game{}, PCInstallation{}, false
	}
	for _, place := range places {
		for _, installation := range PCInstallations(place) {
			if !installation.Installed || installation.Source == "" {
				continue
			}
			if strings.EqualFold(needle, installation.Name) || strings.EqualFold(needle, installation.Source) || needle == installation.Reference() {
				return catalog.Game{Title: installation.Name, Folder: installation.Name, RelPath: installation.Source}, installation, true
			}
		}
	}

	return catalog.Game{}, PCInstallation{}, false
}

// ErrPCAlreadyInstalled — le jeu est déjà installé à cet emplacement.
var ErrPCAlreadyInstalled = errors.New("this game is already installed there")

// MarkPCPortable — le jeu de source `relPath` est un jeu sans installateur (le porteur, 2026-12-06 : « on rajoute le
// switch "jeu sans installeur" ce qui va signaler le jeu comme jeu installé sans passer par l'écran d'installation ») :
// son préfixe à `place`, avec sa source et le marqueur. Rien d'autre : Wine le remplit à la première partie.
func MarkPCPortable(place PCPlace, relPath string) (PCInstallation, error) {
	if existing, ok := PCInstallationOf(place, relPath); ok && existing.Installed {
		return existing, ErrPCAlreadyInstalled
	}
	source := pcSource(relPath)
	if source == "" {
		return PCInstallation{}, fmt.Errorf("no source in %q", relPath)
	}
	installation := PCInstallation{Place: place, Name: installs.PCGame(relPath), Source: source, Installed: true, Portable: true}
	prefix := installation.Dir()
	if err := os.MkdirAll(prefix, 0o755); err != nil {
		return PCInstallation{}, err
	}
	for _, dir := range []string{filepath.Dir(filepath.Dir(prefix)), filepath.Dir(prefix), prefix} {
		storage.AdoptParentOwner(dir)
	}
	for name, content := range map[string]string{PCSourceFile: source + "\n", PCPortableFile: ""} {
		path := filepath.Join(prefix, name)
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			return PCInstallation{}, err
		}
		storage.AdoptParentOwner(path)
	}

	return installation, nil
}

// PCStepPath — où la partie voit l'étape `step` d'une installation (storage.PCPrograms) : dans le dossier `folder` de sa source, monté sous /opt/game ; ou dans
// l'ISO `program` que cette source lance, montée sur /opt/iso (run-pc.sh).
func PCStepPath(folder, program, step string) string {
	if inside, ok := strings.CutPrefix(step, program+"/"); ok {
		return "/opt/iso/" + inside
	}

	return "/opt/game/" + folder + "/" + step
}

// InstallsRootOn — la racine sous laquelle vit installs/ pour l'emplacement `disk`, vue du kernel : `serverRoot`, ou le
// disque interne (/mnt/<nom>).
func InstallsRootOn(serverRoot, disk string) string {
	if disk != "" {
		return filepath.Join(internalDisksDir, disk)
	}

	return serverRoot
}

// ErrInstallsDiskAbsent — le disque d'une installation n'est pas monté dans le kernel : rien ne s'y lance.
var ErrInstallsDiskAbsent = errors.New("the disk of this installation is not plugged in")

// installsHostRootOn — la même racine sur l'hôte, la source des montages des parties : `serverHostRoot`, ou le disque,
// lu sur les montages du kernel (comme InternalDisks).
func (dockerClient *Client) installsHostRootOn(ctx context.Context, serverHostRoot, disk string) (string, error) {
	if disk == "" {
		return serverHostRoot, nil
	}
	if hostRoot := dockerClient.selfMountSources(ctx)[filepath.Join(internalDisksDir, disk)]; hostRoot != "" {
		return hostRoot, nil
	}

	return "", fmt.Errorf("%w: %s", ErrInstallsDiskAbsent, disk)
}
