package metadata

// LES CODES DE TRICHE DE libretro-database (`#884`, chantier 102, lot 2) — les `.cht` de la version exacte d'un jeu,
// sous `cht/<système>/` du même dépôt que les `.dat` (CC BY-SA 4.0). Relevé le 2026-12-08 :
//
//   - un fichier par version, nommé comme No-Intro ou Redump : « Super Mario World (USA).cht » ;
//   - souvent un fichier de plus par appareil, le nom de l'appareil en suffixe : « (Action Replay) », « (Game Genie) »
//     (SNES, NES, Mega Drive), « (GameShark) », « (Game Buster) », « (Xploder) » (PlayStation, où il n'y a que ceux-là),
//     « (Code Breaker) » (GBA) ; la casse peut différer du `.dat` (« Is » et « is ») ;
//   - un dossier par système, presque tous nommés comme dans `metadat/`. Ceux qui n'existent pas (PS2, GameCube, Wii,
//     Commodore 64…) n'ont pas de codes.
//
// LA VERSION EXACTE (réponse 1 du porteur, 2026-12-07 : les codes de la version exacte du jeu ; le plan en tire : sans
// nom approché) : une autre version aurait d'autres adresses. Elle se retrouve d'abord dans le `.dat`
// COMPLET qui nomme les versions comme les `.cht` : celui de No-Intro pour les cartouches (`metadat/no-intro/`), celui
// de Redump pour les disques (`metadat/redump/`). Par :
//
//   - l'empreinte du fichier (`crc-…`) ;
//   - l'empreinte d'une NES sans son en-tête iNES, que No-Intro donne à ses `.unh` : une copie GoodNES, dont seul
//     l'en-tête diffère, est reconnue par son contenu (*Super Mario Bros. (JU) (PRG0) [!]* est *Super Mario Bros.
//     (World)*) ; un hack, une traduction ou un mauvais vidage ne le sont pas, et c'est juste ;
//   - un numéro de série du nom (`[SCES-00868]`) : plusieurs versions Redump peuvent le partager (*Jackie Chan
//     Stuntmaster (Europe)* et sa première édition « (Recalled) ») ;
//   - un nom de fichier identique à un nom du `.dat`.
//
// Ses noms désignent ses fichiers : celui du nom même, et ceux du nom suivi d'un appareil ; ou ce nom SANS SA LISTE DE
// LANGUES, quand aucune autre version ne porte ce nom-là. Les `.cht` de la PlayStation la retirent souvent : « CTR -
// Crash Team Racing (Europe) » pour la version Redump « … (Europe) (En,Fr,De,Es,It,Nl) » (388 fichiers sur 2 738,
// relevé le 2026-12-08). Ce n'est pas un nom approché : un seul jeu porte ce nom. Et chacun de ces noms écrit comme
// libretro écrit ses noms de fichiers, les caractères interdits remplacés par « _ » (libretroForbidden, la règle des
// vignettes) : « Dungeons _ Dragons - Eye of the Beholder (USA) » pour « Dungeons & Dragons… ». 165 fichiers de plus
// sur sept consoles (46 NES, 39 SNES, 31 Game Boy, 26 Mega Drive, 16 Game Boy Color, 7 GBA, 0 PS1), relevé le
// 2026-12-08 dans libretro-database.
//
// LES `.cht` DE LA PSP ne suivent pas Redump : ils portent le numéro de série entre crochets, à la manière de PPSSPP
// (« Crisis Core - Final Fantasy VII [EU] [ULES-01045].cht », 2 654 fichiers). Un fichier qui porte un numéro de série
// de la version, selon le `.dat` complet, est aussi l'un des siens. Plusieurs versions qui partagent ce numéro mènent
// alors aux mêmes fichiers : le choix n'est pas ambigu. Trouvé le 2026-12-08 en éprouvant les cœurs (lot 5) : aucun
// jeu PSP n'avait de codes.
//
// Le `.dat` complet de la PS1 que lit la fiche (`metadat/Sony - PlayStation.dat`) vient de psxdatacenter et ne nomme
// pas les versions comme Redump (« Final Fantasy VII (Europe) (Disc 1 of 3) » pour la version française) : quand le
// `.dat` No-Intro ou Redump d'un système existe, lui seul décide. Sinon, les `.dat` de la fiche, comme au lot 2. Trouvé
// par le porteur le 2026-12-08 : ses PS1 (*Final Fantasy VII* et *VIII* en français, *CTR*, *Jackie Chan*) n'étaient
// pas reconnues.
//
// SUR DEMANDE SEULEMENT (réponse 4 : la source toujours là, les codes téléchargés quand on le demande) : la liste d'un
// dossier se garde 30 jours dans `cache/metadata/sources/libretro-database/cht/`, comme les `.dat` ; les codes, eux, ne
// passent pas par le cache, le kernel les écrit dans le dossier du jeu.

import (
	"archive/zip"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"gameflex/libretro/archive"
	"gameflex/libretro/discs"
)

// libretroCheatsTrees, libretroCheatsBase — la liste d'un dossier de `cht/` (l'API des arbres de GitHub, un appel par
// dossier, sans la borne des 1 000 entrées de l'API des contenus) et ses fichiers ; remplaçables dans un test.
var (
	libretroCheatsTrees = "https://api.github.com/repos/libretro/libretro-database/git/trees"
	libretroCheatsBase  = "https://raw.githubusercontent.com/libretro/libretro-database/master/cht"
)

const (
	// maxEntryNames — les noms gardés pour une version : le `.dat` complet, ceux des champs, ses fichiers.
	maxEntryNames = 8
	// libretroCheatsLimit — un `.cht` : celui de Super Mario Bros. (World), 725 codes, pèse 50 Ko.
	libretroCheatsLimit = 4 << 20
	// libretroListingLimit — la liste d'un dossier : 2 773 fichiers pour la SNES, 400 Ko.
	libretroListingLimit = 16 << 20
)

// ErrNoCheats — libretro-database ne connaît pas cette version du jeu, ou n'a pas de codes pour elle.
var ErrNoCheats = errors.New("libretro-database has no cheats for this version of the game")

// cheatDevices — les appareils qui suivent le nom d'une version dans celui d'un `.cht` (« (Action Replay) »), en
// minuscules. Tout autre suffixe est une autre version (« (Rev 1) », « (Beta) »).
var cheatDevices = map[string]bool{
	"action replay": true, "game genie": true, "gameshark": true, "game buster": true, "xploder": true,
	"code breaker": true, "codebreaker": true, "duckstation": true, "retroarch": true, "rumbles": true, "rumble": true,
}

// LibretroCheats — les `.cht` de la version exacte du jeu, un par appareil, dans l'ordre de leur nom. `serverRoot` : la
// racine du serveur (le cache des `.dat` et des listes) ; `played` : la copie jouée d'une archive qui en tient plusieurs
// (PlayedCopy), dont les codes ne valent pas pour les autres. ErrNoCheats si la base ne connaît pas la version ou n'a pas de
// codes pour elle ; une autre erreur si elle n'a pas pu être lue (réseau, limite de GitHub).
func LibretroCheats(ctx context.Context, serverRoot, consoleID, gamePath, reference, played string) ([][]byte, error) {
	cacheRoot := filepath.Join(serverRoot, "cache", "metadata", "sources")
	version, err := exactVersion(ctx, cacheRoot, consoleID, gamePath, reference, played)
	if err != nil {
		return nil, err
	}
	listing, err := cheatListing(ctx, cacheRoot, version.system)
	if err != nil {
		return nil, err
	}
	// Un numéro de série peut désigner plusieurs versions (une révision, une réédition) : celle qui a des codes, si une
	// seule en a. Si plusieurs en ont, la version exacte n'est pas connue : rien.
	var files []string
	for _, names := range version.candidates {
		found := cheatFilesFor(listing, names, version.unlanguaged)
		for _, file := range cheatFilesBySerial(listing, version.serialsOf(names)) {
			if !slices.Contains(found, file) {
				found = append(found, file)
			}
		}
		if len(found) > 0 {
			if files != nil && !slices.Equal(files, found) {
				return nil, ErrNoCheats
			}
			files = found
		}
	}
	if len(files) == 0 {
		return nil, ErrNoCheats
	}

	var contents [][]byte
	for _, file := range files {
		content, err := fetchCheatFile(ctx, version.system, file)
		if err != nil {
			return nil, err
		}
		contents = append(contents, content)
	}

	return contents, nil
}

// cheatVersion — la version exacte d'un jeu dans libretro-database : son système, et les noms de chaque version
// candidate (une seule, sauf un numéro de série partagé). `unlanguaged` : combien de versions du `.dat` complet portent
// chaque nom sans sa liste de langues, en minuscules (vide hors d'un `.dat` complet : la règle ne s'applique pas).
type cheatVersion struct {
	system      string
	candidates  [][]string
	unlanguaged map[string]int
	// serials — les numéros de série de chaque version, par son nom, selon le `.dat` complet (vide hors de lui).
	serials map[string][]string
}

// serialsOf — les numéros de série des noms d'une version candidate.
func (version cheatVersion) serialsOf(names []string) []string {
	var serials []string
	for _, name := range names {
		serials = append(serials, version.serials[name]...)
	}

	return serials
}

// cheatNamingFields — les `.dat` complets qui nomment les versions comme les `.cht` : No-Intro pour les cartouches,
// Redump pour les disques. Un système n'a que l'un des deux ; l'autre est gardé vide, comme tout fichier absent.
var cheatNamingFields = []string{"no-intro", "redump"}

// exactVersion — le système où la base connaît le jeu, et sa version : dans le `.dat` No-Intro ou Redump du système
// s'il existe, sinon dans ceux de la fiche (par l'empreinte ou un numéro de série, sinon par un nom de fichier
// identique). os.ErrNotExist n'est jamais rendu : ErrNoCheats le dit.
func exactVersion(ctx context.Context, cacheRoot, consoleID, gamePath, reference, played string) (cheatVersion, error) {
	systems := libretroSystems[consoleID]
	if len(systems) == 0 {
		return cheatVersion{}, ErrNoCheats
	}
	crcs := []uint32{}
	if played != "" {
		if crc, ok := romCRC(gamePath, 0, played); ok {
			crcs = append(crcs, crc)
		}
	} else if hexadecimal, found := strings.CutPrefix(GameKey(gamePath, reference), "crc-"); found {
		if value, err := strconv.ParseUint(hexadecimal, 16, 32); err == nil {
			crcs = append(crcs, uint32(value))
		}
	}
	if headerless, ok := headerlessCRC(gamePath, played); ok {
		crcs = append(crcs, headerless)
	}
	fileNames := []string{GameName(gamePath), strings.TrimSuffix(filepath.Base(gamePath), filepath.Ext(gamePath))}
	if played != "" {
		fileNames = append([]string{strings.TrimSuffix(filepath.Base(played), filepath.Ext(played))}, fileNames...)
	}
	serials := []string{}
	for _, name := range fileNames {
		serials = append(serials, discs.SerialsIn(name)...)
	}

	// 1. Le `.dat` No-Intro ou Redump : s'il existe pour un des systèmes, lui seul décide.
	named := false
	var loadErr error
	for _, system := range systems {
		dat, err := cheatNamingDat(ctx, cacheRoot, system)
		if err != nil {
			loadErr = err
			continue
		}
		if dat == nil {
			continue
		}
		named = true
		if candidates := dat.find(crcs, serials, fileNames); len(candidates) > 0 {
			return cheatVersion{system: system, candidates: candidates, unlanguaged: dat.unlanguaged, serials: dat.serialsOf}, nil
		}
	}
	if named {
		return cheatVersion{}, ErrNoCheats
	}
	// Un `.dat` complet qui n'a pas pu venir : ceux de la fiche ne le remplacent pas (leurs noms peuvent ne pas être
	// ceux des `.cht`), la base est injoignable.
	if loadErr != nil {
		return cheatVersion{}, fmt.Errorf("libretro-database: %w", loadErr)
	}

	// 2. Sinon, les `.dat` de la fiche.
	type loaded struct {
		system string
		index  *databaseIndex
	}
	var indexes []loaded
	for _, system := range systems {
		index, err := libretroDatabase(ctx, cacheRoot, system)
		if err != nil {
			loadErr = err
			continue
		}
		indexes = append(indexes, loaded{system, index})
		for _, crc := range crcs {
			if entry := index.byIdentifier(crc, true, nil); entry != nil && len(entry.names) > 0 {
				return cheatVersion{system: system, candidates: [][]string{entry.names}}, nil
			}
		}
		if entry := index.byIdentifier(0, false, serials); entry != nil && len(entry.names) > 0 {
			return cheatVersion{system: system, candidates: [][]string{entry.names}}, nil
		}
	}
	for _, each := range indexes {
		for _, name := range fileNames {
			if entry := each.index.byName[name]; entry != nil && len(entry.names) > 0 {
				return cheatVersion{system: each.system, candidates: [][]string{entry.names}}, nil
			}
		}
	}
	if len(indexes) == 0 && loadErr != nil {
		return cheatVersion{}, fmt.Errorf("libretro-database: %w", loadErr)
	}

	return cheatVersion{}, ErrNoCheats
}

// namingDat — le `.dat` complet d'un système, une entrée par version (jamais fusionnées : un numéro de série peut en
// désigner plusieurs), et combien de versions portent chaque nom sans sa liste de langues.
type namingDat struct {
	byCRC       map[uint32][]string
	bySerial    map[string][]string
	serialsOf   map[string][]string // les numéros de série d'une version, par son nom
	byName      map[string]bool
	unlanguaged map[string]int
}

// find — les versions du jeu, par l'empreinte, sinon un numéro de série, sinon un nom identique ; chacune par son nom.
func (dat *namingDat) find(crcs []uint32, serials, fileNames []string) [][]string {
	var names []string
	for _, crc := range crcs {
		if names == nil {
			names = dat.byCRC[crc]
		}
	}
	for _, serial := range serials {
		if names == nil {
			names = dat.bySerial[serial]
		}
	}
	for _, name := range fileNames {
		if names == nil && dat.byName[name] {
			names = []string{name}
		}
	}
	candidates := make([][]string, 0, len(names))
	for _, name := range names {
		candidates = append(candidates, []string{name})
	}

	return candidates
}

// cheatNamingDat — le `.dat` No-Intro ou Redump d'un système, lu des fichiers gardés (téléchargés au premier besoin,
// refaits après 30 jours, comme ceux de la fiche). Nil quand le dépôt n'a ni l'un ni l'autre. Pas gardé en mémoire : il
// ne sert qu'à un téléchargement.
func cheatNamingDat(ctx context.Context, cacheRoot, system string) (*namingDat, error) {
	dat := &namingDat{byCRC: map[uint32][]string{}, bySerial: map[string][]string{}, serialsOf: map[string][]string{}, byName: map[string]bool{},
		unlanguaged: map[string]int{}}
	add := func(block datBlock) {
		name := block.values["name"]
		if name == "" {
			return
		}
		if !dat.byName[name] {
			dat.byName[name] = true
			dat.unlanguaged[strings.ToLower(withoutLanguages(name))]++
		}
		for _, values := range append([]map[string]string{block.values}, block.roms...) {
			if value, err := strconv.ParseUint(values["crc"], 16, 32); err == nil && !slices.Contains(dat.byCRC[uint32(value)], name) {
				dat.byCRC[uint32(value)] = append(dat.byCRC[uint32(value)], name)
			}
			if serial := serialKey(values["serial"]); serial != "" && !slices.Contains(dat.bySerial[serial], name) {
				dat.bySerial[serial] = append(dat.bySerial[serial], name)
			}
			if serial := serialKey(values["serial"]); serial != "" && !slices.Contains(dat.serialsOf[name], serial) {
				dat.serialsOf[name] = append(dat.serialsOf[name], serial)
			}
		}
	}
	for _, field := range cheatNamingFields {
		lock := lockFor(filepath.Join(cacheRoot, "libretro-database", field, system))
		lock.Lock()
		path, err := libretroDatabaseFile(ctx, cacheRoot, field, system)
		lock.Unlock()
		if path == "" {
			if err != nil {
				return nil, err
			}
			continue
		}
		if info, statErr := os.Stat(path); statErr != nil || info.Size() == 0 {
			continue
		}
		if err := eachDatGame(path, add); err != nil {
			return nil, err
		}
	}
	if len(dat.byName) == 0 {
		return nil, nil
	}

	return dat, nil
}

// languageList — la liste des langues d'un nom No-Intro ou Redump : « (En,Fr,De,Es,It,Nl) », ou une seule langue.
var languageList = regexp.MustCompile(` \((?:[A-Z][a-z](?:-[A-Za-z]+)?)(?:,[A-Z][a-z](?:-[A-Za-z]+)?)+\)| \((?:En|Fr|De|Es|It|Nl|Ja|Pt|Sv|No|Da|Fi|Zh|Ko|Pl|Ru)\)`)

func withoutLanguages(name string) string {
	return languageList.ReplaceAllString(name, "")
}

// headerlessCRC — l'empreinte d'une ROM NES sans son en-tête iNES (16 octets), celle que No-Intro donne à ses `.unh`.
// Faux pour tout autre fichier : seuls les 16 premiers octets en sont lus.
func headerlessCRC(gamePath, played string) (uint32, bool) {
	info, err := os.Stat(gamePath)
	if err != nil || info.IsDir() {
		return 0, false
	}
	var reader io.ReadCloser
	if archive.Is(gamePath) {
		opened, err := zip.OpenReader(gamePath)
		if err != nil {
			return 0, false
		}
		defer opened.Close()
		game := cmp.Or(archive.Named(opened.File, played), archive.Game(opened.File))
		if game == nil || game.UncompressedSize64 > crcSizeLimit {
			return 0, false
		}
		if reader, err = game.Open(); err != nil {
			return 0, false
		}
	} else {
		if info.Size() > crcSizeLimit {
			return 0, false
		}
		file, err := os.Open(gamePath)
		if err != nil {
			return 0, false
		}
		reader = file
	}
	defer reader.Close()
	header := make([]byte, 16)
	if _, err := io.ReadFull(reader, header); err != nil || string(header[:4]) != "NES\x1a" {
		return 0, false
	}
	hash := crc32.NewIEEE()
	if _, err := io.Copy(hash, reader); err != nil {
		return 0, false
	}

	return hash.Sum32(), true
}

// cheatFilesFor — les fichiers de la liste qui sont ceux d'une version : un de ses noms, ou ce nom sans sa liste de
// langues quand une seule version du `.dat` complet le porte (`unlanguaged`) ; tel quel ou écrit comme un nom de
// fichier de libretro (libretroForbidden) ; seul ou suivi d'un appareil, sans égard à la casse. Dans l'ordre de la
// liste.
func cheatFilesFor(listing, names []string, unlanguaged map[string]int) []string {
	wanted := map[string]bool{}
	want := func(name string) {
		wanted[strings.ToLower(name)] = true
		wanted[strings.ToLower(libretroForbidden.Replace(name))] = true
	}
	for _, name := range names {
		want(name)
		if bare := withoutLanguages(name); unlanguaged[strings.ToLower(bare)] == 1 {
			want(bare)
		}
	}
	var files []string
	for _, file := range listing {
		base, found := strings.CutSuffix(file, ".cht")
		if !found {
			continue
		}
		base = strings.ToLower(base)
		if wanted[base] {
			files = append(files, file)
			continue
		}
		if open := strings.LastIndex(base, " ("); open > 0 && strings.HasSuffix(base, ")") && cheatDevices[base[open+2:len(base)-1]] && wanted[base[:open]] {
			files = append(files, file)
		}
	}

	return files
}

// bracketed — un mot entre crochets d'un nom de fichier : « [EU] », « [ULES-01045] ».
var bracketed = regexp.MustCompile(`\[([^\[\]]+)\]`)

// cheatFilesBySerial — les fichiers de la liste qui portent entre crochets un des numéros de série (au format de
// serialKey), dans l'ordre de la liste : ceux de la PSP, nommés comme PPSSPP les range.
func cheatFilesBySerial(listing, serials []string) []string {
	var files []string
	if len(serials) == 0 {
		return files
	}
	for _, file := range listing {
		if !strings.HasSuffix(file, ".cht") {
			continue
		}
		for _, found := range bracketed.FindAllStringSubmatch(file, -1) {
			if slices.Contains(serials, serialKey(found[1])) {
				files = append(files, file)
				break
			}
		}
	}

	return files
}

// cheatListing — les fichiers du dossier `cht/<système>/`, gardés 30 jours, un par ligne. Un dossier que le dépôt n'a
// pas est gardé vide. Une liste qui n'a pas pu se refaire sert encore si elle existe.
func cheatListing(ctx context.Context, cacheRoot, system string) ([]string, error) {
	cached := filepath.Join(cacheRoot, "libretro-database", "cht", system+".txt")
	lock := lockFor(cached)
	lock.Lock()
	defer lock.Unlock()

	info, statErr := os.Stat(cached)
	if statErr != nil || timeNow().Sub(info.ModTime()) >= libretroDatabaseAge {
		if err := fetchCheatListing(ctx, system, cached); err != nil {
			if statErr != nil {
				return nil, err
			}
		}
	}
	data, err := os.ReadFile(cached)
	if err != nil {
		return nil, err
	}

	var files []string
	for _, line := range strings.Split(string(data), "\n") {
		if line != "" {
			files = append(files, line)
		}
	}

	return files, nil
}

func fetchCheatListing(ctx context.Context, system, target string) error {
	content, status, err := libretroCheatsGet(ctx, libretroCheatsTrees+"/"+url.PathEscape("master:cht/"+system), libretroListingLimit)
	if err != nil {
		return err
	}
	if status == http.StatusNotFound {
		return writeAtomically(target, nil)
	}
	var tree struct {
		Tree []struct {
			Path string `json:"path"`
			Type string `json:"type"`
		} `json:"tree"`
	}
	if err := json.Unmarshal(content, &tree); err != nil {
		return fmt.Errorf("cht/%s: %w", system, err)
	}
	var lines strings.Builder
	for _, entry := range tree.Tree {
		if entry.Type == "blob" && strings.HasSuffix(entry.Path, ".cht") && !strings.ContainsAny(entry.Path, "\n/") {
			lines.WriteString(entry.Path)
			lines.WriteByte('\n')
		}
	}

	return writeAtomically(target, []byte(lines.String()))
}

func fetchCheatFile(ctx context.Context, system, file string) ([]byte, error) {
	content, status, err := libretroCheatsGet(ctx, libretroCheatsBase+"/"+url.PathEscape(system)+"/"+url.PathEscape(file), libretroCheatsLimit)
	if err != nil {
		return nil, err
	}
	if status == http.StatusNotFound {
		return nil, ErrNoCheats
	}

	return content, nil
}

// libretroCheatsGet — une requête au dépôt, deux à la fois au plus pour tout le serveur (les mêmes places que les
// `.dat`). Rend le corps d'une réponse 200 et le statut ; 404 sans erreur, tout autre statut en erreur.
func libretroCheatsGet(ctx context.Context, address string, limit int64) ([]byte, int, error) {
	select {
	case libretroDatabaseSlots <- struct{}{}:
	case <-ctx.Done():
		return nil, 0, ctx.Err()
	}
	defer func() { <-libretroDatabaseSlots }()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, 0, err
	}
	response, err := libretroClient.Do(request)
	if err != nil {
		return nil, 0, err
	}
	defer response.Body.Close()
	switch {
	case response.StatusCode == http.StatusNotFound:
		return nil, http.StatusNotFound, nil
	case response.StatusCode != http.StatusOK:
		return nil, response.StatusCode, fmt.Errorf("libretro-database: %s", response.Status)
	case response.ContentLength > limit:
		return nil, response.StatusCode, fmt.Errorf("libretro-database: %d bytes", response.ContentLength)
	}
	content, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return nil, response.StatusCode, err
	}
	if int64(len(content)) > limit {
		return nil, response.StatusCode, fmt.Errorf("libretro-database: more than %d bytes", limit)
	}

	return content, http.StatusOK, nil
}
