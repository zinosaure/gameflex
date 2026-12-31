// Package cheats — LES CODES DE TRICHE DES JEUX RÉTRO (`#884`, chantier 102), sans cgo : le kernel, le runtime rétro
// et le kernel du téléphone le lisent tous.
//
//   - la forme d'un code, telle que les cœurs la lisent (Code) ;
//   - LE DOSSIER D'UN JEU, `cheats/<console>/<gameid>/` à la racine du dossier de GameFlex : `libretro.txt` (les codes de
//     libretro-database, téléchargés sur demande), `server-<id>.txt` (ceux d'un serveur fédéré, téléchargés de même,
//     lend.go), `<compte>.txt` (les codes qu'un compte a ajoutés à la main, que tous les comptes voient), et tout autre
//     `.txt` posé là. Tous au format des `.cht` de RetroArch, tous fusionnés en une
//     seule liste (ReadFolder) ; une ligne mal formée est sautée ;
//   - CE QU'UN COMPTE A ALLUMÉ, `saves/<compte>/cheats/<console>/<gameid>.txt`, un code par ligne. Un code n'est jamais
//     allumé tout seul : ni par le fichier qui le porte (`cheatN_enable` est ignoré), ni pour un autre compte (le
//     porteur, 2026-12-08 : « les cheats code ne s'activer jamais seul. C'est l'utilisateur qui choisit »).
//
// Le format d'un fichier :
//
//	cheats = 2
//
//	cheat0_desc = "Infinite Lives"
//	cheat0_code = "SLXPLOVS"
package cheats

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// MaxCode — la longueur d'un code, en octets, ses parties jointes : snes9x le copie par strcpy dans un tampon de 256
// octets, sans borne (fceumm a corrigé le même défaut, 1 024 octets).
const MaxCode = 255

// LibretroFile — le fichier des codes de libretro-database, dans le dossier d'un jeu. Le supprimer ramène
// « Télécharger les codes ».
const LibretroFile = "libretro.txt"

var (
	ErrEmpty   = errors.New("empty cheat code")
	ErrTooLong = errors.New("cheat code longer than 255 bytes")
	// ErrExists — Add : le code est déjà dans la liste du jeu (son fichier, la base, un autre compte).
	ErrExists = errors.New("this cheat code is already in the game's list")
	// ErrNotYours — Remove : le code n'est pas dans le fichier de ce compte ; seul son auteur le retire.
	ErrNotYours = errors.New("this cheat code was not added by this account")
)

// SaveRefusal — le code d'un refus de Save, que la page dit dans sa langue (kernelErrors, edge) : le code tapé, ou
// l'écriture.
func SaveRefusal(err error) string {
	if errors.Is(err, ErrEmpty) || errors.Is(err, ErrTooLong) {
		return "bad_cheat"
	}

	return "cheats_write"
}

// Code — un code d'une seule ligne : ses parties, une par ligne dans le panneau de la page, jointes par « + », comme
// dans les .cht de RetroArch. Aucun cœur ne coupe sur un retour à la ligne : fceumm et nestopia coupent sur « +,;._ »,
// snes9x sur « +,.; », genesis_plus_gx et picodrive sur « + », gambatte remplace « + » par « ; ». Vide ou trop long :
// une erreur.
func Code(raw string) (string, error) {
	var parts []string
	for _, line := range strings.FieldsFunc(raw, func(r rune) bool { return r == '\n' || r == '\r' }) {
		if part := strings.TrimSpace(line); part != "" {
			parts = append(parts, part)
		}
	}
	code := strings.Join(parts, "+")
	if code == "" {
		return "", ErrEmpty
	}
	if len(code) > MaxCode {
		return "", ErrTooLong
	}

	return code, nil
}

// inertCores — les cœurs dont retro_cheat_set ne fait rien (`#884`) : flycast le laisse vide (« Nothing to do here ») ;
// dolphin n'active qu'un code de ses propres fiches, et seulement avec ses options « Internal Cheats » et « Import
// Cheats ». Le symbole y est : sans cette liste, la tuile des codes s'allumerait pour des codes sans effet. Pas encore
// fait (NYI).
var inertCores = map[string]bool{
	"flycast": true,
	"dolphin": true,
}

// Inert — ce cœur ignore-t-il les codes ? Le moteur grise la tuile de la partie, le kernel la section du préréglage.
func Inert(core string) bool {
	return inertCores[core]
}

// Cheat — un code de la liste d'un jeu, tel qu'il voyage jusqu'à la page.
type Cheat struct {
	Code        string `json:"code"`
	Enabled     bool   `json:"enabled"`
	Description string `json:"description,omitempty"`
	// Origin — le fichier du dossier du jeu qui le porte (« libretro.txt », « gino.txt ») ; vide pour un code que la
	// page vient d'ajouter.
	Origin string `json:"origin,omitempty"`
	// Mine — un code que ce compte a ajouté (son fichier) : lui seul le modifie ou le retire. Posé par Load et Save ;
	// ignoré à l'arrivée, c'est l'origine qui décide.
	Mine bool `json:"mine,omitempty"`
}

// OwnFile — le fichier des codes qu'un compte a ajoutés à la main. Un compte nommé « libretro » ou « server-<n> » ne
// prend pas le fichier des codes téléchargés (de libretro-database, d'un serveur fédéré, ServerFile) : un
// téléchargement l'écraserait.
func OwnFile(username string) string {
	name := pathSafe.Replace(username) + ".txt"
	if strings.EqualFold(name, LibretroFile) || IsServerFile(name) {
		return "@" + name
	}

	return name
}

// pathSafe — un nom qui reste un seul élément de chemin.
var pathSafe = strings.NewReplacer("/", "_", "\\", "_")

// Folder — le dossier des codes d'un jeu, sous la racine du dossier de GameFlex : `cheats/<console>/<gameid>`.
func Folder(storageRoot, consoleID, gameKey string) string {
	return filepath.Join(storageRoot, "cheats", pathSafe.Replace(consoleID), pathSafe.Replace(gameKey))
}

// ActivationFile — ce qu'un compte a allumé dans les codes d'un jeu.
func ActivationFile(savesRoot, username, consoleID, gameKey string) string {
	return filepath.Join(savesRoot, pathSafe.Replace(username), "cheats", pathSafe.Replace(consoleID), pathSafe.Replace(gameKey)+".txt")
}

// maxLine — une ligne plus longue est mal formée : sautée jusqu'à sa fin, sans tout garder en mémoire.
const maxLine = 64 * 1024

// Parse — les codes d'un fichier, dans l'ordre de leurs numéros. Sont sautés sans faire échouer le reste : une ligne
// qui n'est pas `cheatN_champ = valeur`, un code vide ou trop long, un code « mémoire » de RetroArch
// (`cheatN_handler = "1"`, une adresse et une valeur, sans code), que notre moteur n'applique pas. `cheatN_enable` est
// ignoré : seul le joueur allume un code. Seule une lecture qui échoue rend une erreur, avec ce qui a été lu.
func Parse(r io.Reader) ([]Cheat, error) {
	entries := map[int]*Cheat{}
	reader := bufio.NewReaderSize(r, maxLine)
	first := true
	var readErr error
	for {
		line, isPrefix, err := reader.ReadLine()
		if err != nil {
			if err != io.EOF {
				readErr = err
			}
			break
		}
		if isPrefix {
			for isPrefix && err == nil {
				_, isPrefix, err = reader.ReadLine()
			}
			continue
		}
		text := string(line)
		if first {
			text = strings.TrimPrefix(text, "\uFEFF")
			first = false
		}
		key, value, ok := strings.Cut(text, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		if len(value) >= 2 && strings.HasPrefix(value, `"`) && strings.HasSuffix(value, `"`) {
			value = value[1 : len(value)-1]
		}
		rest, ok := strings.CutPrefix(key, "cheat")
		if !ok {
			continue
		}
		number, field, ok := strings.Cut(rest, "_")
		index, err := strconv.Atoi(number)
		if !ok || err != nil || index < 0 {
			continue
		}
		entry := entries[index]
		if entry == nil {
			entry = &Cheat{}
			entries[index] = entry
		}
		switch field {
		case "desc":
			entry.Description = oneLine(value)
		case "code":
			entry.Code = value
		}
	}

	indexes := make([]int, 0, len(entries))
	for index := range entries {
		indexes = append(indexes, index)
	}
	sort.Ints(indexes)
	var list []Cheat
	for _, index := range indexes {
		entry := entries[index]
		code, err := Code(entry.Code)
		if err != nil {
			continue
		}
		entry.Code = code
		list = append(list, *entry)
	}

	return list, readErr
}

func oneLine(text string) string {
	return strings.TrimSpace(strings.NewReplacer("\r\n", " ", "\n", " ", "\r", " ").Replace(text))
}

// folderFiles — les `.txt` du dossier d'un jeu : `libretro.txt` d'abord, puis les autres par ordre de nom.
func folderFiles(dir string) ([]string, error) {
	items, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var names []string
	for _, item := range items {
		name := item.Name()
		if item.Type().IsRegular() && strings.EqualFold(filepath.Ext(name), ".txt") && !strings.HasPrefix(name, ".") {
			names = append(names, name)
		}
	}
	sort.Slice(names, func(a, b int) bool {
		if (names[a] == LibretroFile) != (names[b] == LibretroFile) {
			return names[a] == LibretroFile
		}
		return names[a] < names[b]
	})

	return names, nil
}

// ReadFolder — la liste d'un jeu : tous les `.txt` de son dossier fusionnés, chacun avec son origine. Un code déjà lu
// dans un fichier précédent est sauté. Un dossier absent n'a aucun code ; un fichier illisible est sauté, et l'erreur
// rendue avec ce qui a été lu.
func ReadFolder(dir string) ([]Cheat, error) {
	names, err := folderFiles(dir)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	var list []Cheat
	var firstErr error
	for _, name := range names {
		file, err := os.Open(filepath.Join(dir, name))
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		codes, err := Parse(file)
		file.Close()
		if err != nil && firstErr == nil {
			firstErr = fmt.Errorf("%s: %w", name, err)
		}
		for _, cheat := range codes {
			if seen[cheat.Code] {
				continue
			}
			seen[cheat.Code] = true
			cheat.Origin = name
			list = append(list, cheat)
		}
	}

	return list, firstErr
}

// Downloaded — le dossier a-t-il `libretro.txt` ?
func Downloaded(dir string) bool {
	info, err := os.Stat(filepath.Join(dir, LibretroFile))

	return err == nil && info.Mode().IsRegular()
}

// WriteFile — remplace un fichier de codes par la liste, écrit à côté puis renommé : une coupure n'en laisse jamais une
// moitié. Une liste vide le retire. L'état allumé n'y est pas écrit : il est au compte.
func WriteFile(path string, list []Cheat) error {
	if len(list) == 0 {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	var text strings.Builder
	fmt.Fprintf(&text, "cheats = %d\n", len(list))
	for i, cheat := range list {
		fmt.Fprintf(&text, "\ncheat%d_desc = \"%s\"\ncheat%d_code = \"%s\"\n", i, oneLine(cheat.Description), i, oneLine(cheat.Code))
	}

	return writeAtomically(path, text.String())
}

func writeAtomically(path, text string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	temporary := filepath.Join(filepath.Dir(path), "."+filepath.Base(path)+".tmp")
	if err := os.WriteFile(temporary, []byte(text), 0o644); err != nil {
		return err
	}

	return os.Rename(temporary, path)
}

// ReadActivation — les codes qu'un compte a allumés. Pas de fichier : aucun.
func ReadActivation(path string) (map[string]bool, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return map[string]bool{}, nil
		}
		return map[string]bool{}, err
	}
	on := map[string]bool{}
	for _, line := range strings.Split(string(data), "\n") {
		if code := strings.TrimSpace(line); code != "" {
			on[code] = true
		}
	}

	return on, nil
}

// WriteActivation — remplace ce qu'un compte a allumé ; rien d'allumé retire le fichier.
func WriteActivation(path string, codes []string) error {
	if len(codes) == 0 {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}

	return writeAtomically(path, strings.Join(codes, "\n")+"\n")
}

// Load — la liste d'un jeu pour un compte : le dossier fusionné, chaque code allumé s'il l'a allumé, ses propres codes
// marqués.
func Load(dir, activation, username string) ([]Cheat, error) {
	list, err := ReadFolder(dir)
	on, activationErr := ReadActivation(activation)
	if err == nil {
		err = activationErr
	}
	own := OwnFile(username)
	for i := range list {
		list[i].Enabled = on[list[i].Code]
		list[i].Mine = list[i].Origin == own
	}

	return list, err
}

// Save — la liste que la page envoie, entière (`setcheats`), rangée à sa place :
//   - les codes de ce compte (son fichier, et ceux que la page vient d'ajouter, sans origine) vont dans `<compte>.txt`,
//     dans l'ordre de la liste ; un code retiré de la liste en est retiré ;
//   - les codes des autres fichiers ne se retirent pas d'ici : ils reviennent à la relecture ;
//   - les codes allumés vont au fichier du compte.
//
// Chaque code passe par Code : un code vide ou trop long refuse toute la liste, avant toute écriture. Rend la liste
// relue, telle que la page doit l'afficher.
func Save(dir, activation, username string, wanted []Cheat) ([]Cheat, error) {
	own := OwnFile(username)
	var mine []Cheat
	var lit []string
	seen := map[string]bool{}
	for i, cheat := range wanted {
		code, err := Code(cheat.Code)
		if err != nil {
			return nil, fmt.Errorf("code %d: %w", i+1, err)
		}
		if cheat.Origin == "" || cheat.Origin == own {
			mine = append(mine, Cheat{Code: code, Description: oneLine(cheat.Description)})
		}
		if cheat.Enabled && !seen[code] {
			seen[code] = true
			lit = append(lit, code)
		}
	}
	if err := WriteFile(filepath.Join(dir, own), mine); err != nil {
		return nil, err
	}
	// Seuls les codes qui existent encore restent allumés : un code retiré ne se rallume pas s'il revient un jour.
	list, err := ReadFolder(dir)
	exists := map[string]bool{}
	for _, cheat := range list {
		exists[cheat.Code] = true
	}
	var kept []string
	for _, code := range lit {
		if exists[code] {
			kept = append(kept, code)
		}
	}
	if writeErr := WriteActivation(activation, kept); writeErr != nil {
		return nil, writeErr
	}
	on := map[string]bool{}
	for _, code := range kept {
		on[code] = true
	}
	for i := range list {
		list[i].Enabled = on[list[i].Code]
		list[i].Mine = list[i].Origin == own
	}

	return list, err
}

// HORS D'UNE PARTIE (`#902`, Réglages › Consoles › un jeu › Codes de triche) : ajouter un code, ou en retirer un, sans
// envoyer toute la liste. Lue, changée d'un code, rangée par Save : ce que le compte a allumé ne bouge pas, et un code
// ajouté d'ici ne s'allume pas (le porteur, 2026-12-08 : « C'est l'utilisateur qui choisit », dans sa partie). Un dossier
// mal lu refuse le geste : Save réécrirait le fichier du compte sans les codes qu'il n'a pas pu lire.

// Add — un code ajouté au fichier de ce compte, à la fin de ses codes ; rend la liste relue. ErrExists s'il y est déjà.
func Add(dir, activation, username, raw, description string) ([]Cheat, error) {
	code, err := Code(raw)
	if err != nil {
		return nil, err
	}
	list, err := Load(dir, activation, username)
	if err != nil {
		return nil, err
	}
	for _, cheat := range list {
		if cheat.Code == code {
			return list, ErrExists
		}
	}

	return Save(dir, activation, username, append(list, Cheat{Code: code, Description: oneLine(description)}))
}

// Remove — un code retiré du fichier de ce compte (et de ce qu'il a allumé) ; rend la liste relue. ErrNotYours s'il n'y
// est pas : un code de la base ou d'un autre compte ne se retire pas d'ici.
func Remove(dir, activation, username, raw string) ([]Cheat, error) {
	code, err := Code(raw)
	if err != nil {
		return nil, err
	}
	list, err := Load(dir, activation, username)
	if err != nil {
		return nil, err
	}
	own := OwnFile(username)
	kept := make([]Cheat, 0, len(list))
	for _, cheat := range list {
		if cheat.Code != code || cheat.Origin != own {
			kept = append(kept, cheat)
		}
	}
	if len(kept) == len(list) {
		return list, ErrNotYours
	}

	return Save(dir, activation, username, kept)
}
