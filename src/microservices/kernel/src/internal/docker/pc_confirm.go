package docker

// UNE INSTALLATION INTERROMPUE QUI A RÉUSSI (le porteur, 2026-12-09 : « tu peux aussi rajouter un option pour demander
// si le jeu s'est bien installé ou pas ici dans Danger. On choisit si c'est bon ou pas. Si c'est pas bon on supprime
// les inachevé et si c'est bon ça passe en installed »). Une partie d'installation fermée avant que l'installateur et
// tout ce qu'il a lancé se ferment laisse son préfixe sans jeu installé (PCInstalledFile) : run-pc.sh n'a pas fini.
// L'administrateur qui sait que le jeu est installé le dit ; le kernel fait alors ce que run-pc.sh aurait fait à la fin
// de l'installation : il prend le raccourci que l'installateur a créé, et garde ce qu'il lance.

import (
	"encoding/binary"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf16"

	"golang.org/x/text/encoding/charmap"

	"gameflex/storage"
	"gameflex/storage/installs"
)

// PCInstallingFile — posé par run-pc.sh au début d'une installation (install_game), retiré à sa fin : resté seul, sans
// PCInstalledFile, l'installation a été interrompue. Les raccourcis plus récents que lui sont ceux de l'installateur.
const PCInstallingFile = ".gameflex-installing"

// ErrPCNoShortcut — l'installateur n'a créé aucun raccourci (ou aucun qui nomme un programme) : rien ne dit quel
// programme lance le jeu.
var ErrPCNoShortcut = errors.New("the installer made no shortcut: which program starts the game is unknown")

// pcShortcutSkipped — les raccourcis qui ne lancent pas le jeu : le même filtre que run-pc.sh (installer_shortcut).
var pcShortcutSkipped = regexp.MustCompile(`(?i)unins|uninstall|désinstall|readme|manual|manuel|website|help|support|licen|eula`)

// ConfirmPCInstall — l'installation `name` de `place`, interrompue, est réussie : ce que lance le raccourci de son
// installateur devient le jeu installé (PCInstalledFile, au format de run-pc.sh : la cible, le dossier de travail, puis
// un argument par ligne), et l'installation n'est plus en cours. `profiles` : les profils Windows des comptes pour ce
// jeu (PCProfiles), où un installateur range les raccourcis de l'utilisateur qui l'a lancé. Rend la cible.
func ConfirmPCInstall(place PCPlace, name string, profiles []string) (string, error) {
	installation, found := readPCInstallation(place, name)
	if !found {
		return "", installs.ErrUnknown
	}
	if installation.Installed {
		return "", ErrPCAlreadyInstalled
	}
	prefix := installation.Dir()
	marker, err := os.Stat(filepath.Join(prefix, PCInstallingFile))
	if err != nil {
		return "", ErrPCNoShortcut
	}
	shortcut := pcInstallShortcut(prefix, profiles, marker.ModTime())
	if shortcut == "" {
		return "", ErrPCNoShortcut
	}
	data, err := os.ReadFile(shortcut)
	if err != nil {
		return "", err
	}
	target, workdir, arguments, ok := shortcutTarget(data)
	if !ok {
		return "", ErrPCNoShortcut
	}
	game := filepath.Join(prefix, PCInstalledFile)
	if err := os.WriteFile(game, []byte(strings.Join(append([]string{target, workdir}, arguments...), "\n")+"\n"), 0o644); err != nil {
		return "", err
	}
	storage.AdoptParentOwner(game)
	if err := os.Remove(filepath.Join(prefix, PCInstallingFile)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}

	return target, nil
}

// PCProfiles — les profils Windows des comptes pour le jeu `name` : saves/<compte>/streamex/pc/profiles/<name>, sous
// `savesRoot` (pcGameDirs), ceux qui existent.
func PCProfiles(savesRoot, name string) []string {
	accounts, err := os.ReadDir(savesRoot)
	if err != nil {
		return nil
	}
	profiles := []string{}
	for _, account := range accounts {
		profile := streamexSaveDir(savesRoot, account.Name(), "pc", "profiles", name)
		if info, err := os.Stat(profile); err == nil && info.IsDir() {
			profiles = append(profiles, profile)
		}
	}

	return profiles
}

// pcInstallShortcut — le raccourci que l'installateur a créé depuis `since` : le premier des bureaux, puis du menu
// Démarrer de tous, puis de ceux des comptes, hors désinstallation, aide et licence — l'ordre de run-pc.sh
// (installer_shortcut). Le dossier de l'utilisateur de Wine dans le préfixe est un lien vers le profil du compte, que
// le kernel ne voit pas par là : les profils viennent de `profiles`. Vide sans lui.
func pcInstallShortcut(prefix string, profiles []string, since time.Time) string {
	users := filepath.Join(prefix, "drive_c", "users")
	homes := []string{}
	if entries, err := os.ReadDir(users); err == nil {
		for _, entry := range entries {
			if entry.IsDir() {
				homes = append(homes, filepath.Join(users, entry.Name()))
			}
		}
	}
	homes = append(homes, profiles...)
	places := []string{}
	for _, home := range homes {
		places = append(places, filepath.Join(home, "Desktop"))
	}
	places = append(places, filepath.Join(prefix, "drive_c", "ProgramData", "Microsoft", "Windows", "Start Menu"))
	for _, home := range homes {
		places = append(places, filepath.Join(home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu"))
	}
	for _, place := range places {
		found := []string{}
		_ = filepath.WalkDir(place, func(path string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() || !strings.EqualFold(filepath.Ext(path), ".lnk") || pcShortcutSkipped.MatchString(path) {
				return nil
			}
			if info, err := entry.Info(); err == nil && info.Mode().IsRegular() && info.ModTime().After(since) {
				found = append(found, path)
			}

			return nil
		})
		if len(found) > 0 {
			sort.Strings(found)

			return found[0]
		}
	}

	return ""
}

// Les drapeaux d'un raccourci Windows qui disent ce qu'il contient ([MS-SHLLINK], 2.1.1).
const (
	shortcutHasIDList       = 0x1
	shortcutHasLinkInfo     = 0x2
	shortcutHasName         = 0x4
	shortcutHasRelativePath = 0x8
	shortcutHasWorkingDir   = 0x10
	shortcutHasArguments    = 0x20
	shortcutIsUnicode       = 0x80
)

// shortcutTarget — ce que lance un raccourci Windows : sa cible (un chemin Windows), son dossier de travail (vide s'il
// n'en a pas) et ses arguments ; faux s'il ne nomme aucune cible. La lecture de lnk-target.py, que run-pc.sh emploie à
// la fin d'une installation : un en-tête de 76 octets, la liste d'identifiants de la cible (sautée), le LinkInfo, où
// est le chemin local de la cible, puis les chaînes (nom, chemin relatif, dossier de travail, arguments).
func shortcutTarget(data []byte) (target, workdir string, arguments []string, ok bool) {
	if len(data) < 76 || binary.LittleEndian.Uint32(data) != 0x4C {
		return "", "", nil, false
	}
	flags := binary.LittleEndian.Uint32(data[0x14:])
	wide := flags&shortcutIsUnicode != 0
	offset := 76
	if flags&shortcutHasIDList != 0 {
		if offset+2 > len(data) {
			return "", "", nil, false
		}
		offset += 2 + int(binary.LittleEndian.Uint16(data[offset:]))
	}
	if flags&shortcutHasLinkInfo != 0 {
		if offset+28 > len(data) {
			return "", "", nil, false
		}
		info := data[offset:]
		size, header, infoFlags := binary.LittleEndian.Uint32(info), binary.LittleEndian.Uint32(info[4:]), binary.LittleEndian.Uint32(info[8:])
		base, suffix := binary.LittleEndian.Uint32(info[16:]), binary.LittleEndian.Uint32(info[24:])
		if infoFlags&0x1 != 0 { // VolumeIDAndLocalBasePath
			if header >= 0x24 && len(info) >= 36 {
				baseWide, suffixWide := binary.LittleEndian.Uint32(info[28:]), binary.LittleEndian.Uint32(info[32:])
				target = shortcutString(info, int(baseWide), true) + shortcutString(info, int(suffixWide), true)
			} else {
				target = shortcutString(info, int(base), false) + shortcutString(info, int(suffix), false)
			}
		}
		offset += int(size)
	}
	texts := map[uint32]string{}
	for _, flag := range []uint32{shortcutHasName, shortcutHasRelativePath, shortcutHasWorkingDir, shortcutHasArguments} {
		if flags&flag == 0 {
			continue
		}
		if offset+2 > len(data) {
			break
		}
		count := int(binary.LittleEndian.Uint16(data[offset:]))
		width := 1
		if wide {
			width = 2
		}
		end := offset + 2 + count*width
		if end > len(data) {
			break
		}
		// Certains écrivent le zéro final dans le compte (Wine) : la chaîne s'arrête au premier.
		value, _, _ := strings.Cut(decodeShortcut(data[offset+2:end], wide), "\x00")
		texts[flag] = value
		offset = end
	}
	if target == "" {
		return "", "", nil, false
	}

	return target, texts[shortcutHasWorkingDir], splitWindowsArguments(texts[shortcutHasArguments]), true
}

// shortcutString — une chaîne terminée par un zéro à `offset` de `data`, en UTF-16 ou en ANSI (cp1252).
func shortcutString(data []byte, offset int, wide bool) string {
	if offset < 0 || offset >= len(data) {
		return ""
	}
	end := offset
	if wide {
		for end+1 < len(data) && (data[end] != 0 || data[end+1] != 0) {
			end += 2
		}
	} else {
		for end < len(data) && data[end] != 0 {
			end++
		}
	}

	return decodeShortcut(data[offset:end], wide)
}

// decodeShortcut — des octets d'un raccourci en texte : UTF-16 petit-boutiste, ou ANSI (cp1252).
func decodeShortcut(raw []byte, wide bool) string {
	if !wide {
		text, err := charmap.Windows1252.NewDecoder().Bytes(raw)
		if err != nil {
			return string(raw)
		}

		return string(text)
	}
	units := make([]uint16, 0, len(raw)/2)
	for index := 0; index+1 < len(raw); index += 2 {
		units = append(units, binary.LittleEndian.Uint16(raw[index:]))
	}

	return string(utf16.Decode(units))
}

// splitWindowsArguments — une ligne de commande Windows en arguments : des blancs entre eux, des guillemets autour d'un
// argument qui en contient (la règle de CommandLineToArgvW, sans ses barres obliques inverses doublées, que les
// raccourcis de jeux n'emploient pas) — celle de lnk-target.py.
func splitWindowsArguments(line string) []string {
	arguments := []string{}
	current, quoted, started := "", false, false
	for _, character := range line {
		switch {
		case character == '"':
			quoted, started = !quoted, true
		case (character == ' ' || character == '\t') && !quoted:
			if started {
				arguments = append(arguments, current)
			}
			current, started = "", false
		default:
			current, started = current+string(character), true
		}
	}
	if started {
		arguments = append(arguments, current)
	}

	return arguments
}
