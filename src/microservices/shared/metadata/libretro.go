package metadata

// LA SOURCE `libretro` (chantier 49, P3) — libretro-thumbnails, sans compte ni
// clé : des jaquettes (`Named_Boxarts`), des captures (`Named_Snaps`), des
// écrans-titres (`Named_Titles`) et des logos (`Named_Logos`), rangés par
// console sous le nom canonique du jeu (celui de No-Intro et de Redump).
//
// DANS LES DÉPÔTS GITHUB DE LIBRETRO, depuis le 2026-12-27 (`#1029`) : un par
// console, un dossier par sorte d'image. Leur site, une copie de ces dépôts
// (thumbnails.libretro.com), est tombé vers le 18 novembre 2026, faute de
// place et sans date de retour, et répondait « 404 » à tout. Cela se lisait
// « ce jeu n'a pas d'image », noté pour un mois : chez le porteur, 783
// jaquettes trouvées avant, aucune sur 627 depuis ; une installation neuve
// n'en avait pas une.
//
// Le nom se trouve dans la liste de chaque dossier, gardée dans
// `cache/metadata/sources/libretro/` et rafraîchie chaque semaine : exact
// quand le fichier porte déjà le nom canonique (`match: "gameid"`), sinon par
// le titre sans ses mentions (`match: "title+platform"`, « Banjo Kazooie » →
// « Banjo-Kazooie (USA) »). Les listes viennent de l'API de GitHub, comptées
// sans compte (60 par heure et par adresse) ; les images, non. Sans la liste,
// celle d'avant sert encore, et le nom du fichier s'essaie tel quel.
//
// À la demande, une image à la fois, et le résultat est noté dans
// `metadata/<console>/<gameid>/libretro/source.json` : une image absente ne se
// redemande qu'après 30 jours, une erreur du réseau après une heure.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
)

// libretroLists, libretroFiles — les listes et les images des dépôts ;
// remplaçables dans un test.
var (
	libretroLists = "https://api.github.com/repos/libretro-thumbnails"
	libretroFiles = "https://raw.githubusercontent.com/libretro-thumbnails"
)

// libretroSystems — les dépôts de chaque console du registre, dans l'ordre où
// on les essaie (libretroRepository).
var libretroSystems = map[string][]string{
	"nes":        {"Nintendo - Nintendo Entertainment System", "Nintendo - Family Computer Disk System"},
	"snes":       {"Nintendo - Super Nintendo Entertainment System"},
	"gbc":        {"Nintendo - Game Boy Color", "Nintendo - Game Boy"},
	"gba":        {"Nintendo - Game Boy Advance"},
	"vb":         {"Nintendo - Virtual Boy"},
	"n64":        {"Nintendo - Nintendo 64"},
	"nds":        {"Nintendo - Nintendo DS"},
	"gc":         {"Nintendo - GameCube"},
	"wii":        {"Nintendo - Wii"},
	"wiiu":       {"Nintendo - Wii U"},
	"sms":        {"Sega - Master System - Mark III", "Sega - Game Gear"},
	"megadrive":  {"Sega - Mega Drive - Genesis", "Sega - 32X", "Sega - Mega-CD - Sega CD"},
	"saturn":     {"Sega - Saturn"},
	"dreamcast":  {"Sega - Dreamcast"},
	"atari2600":  {"Atari - 2600"},
	"atari5200":  {"Atari - 5200"},
	"atari7800":  {"Atari - 7800"},
	"lynx":       {"Atari - Lynx"},
	"jaguar":     {"Atari - Jaguar"},
	"pce":        {"NEC - PC Engine - TurboGrafx 16", "NEC - PC Engine CD - TurboGrafx-CD"},
	"pcfx":       {"NEC - PC-FX"},
	"neogeo":     {"SNK - Neo Geo", "FBNeo - Arcade Games"},
	"ngp":        {"SNK - Neo Geo Pocket Color", "SNK - Neo Geo Pocket"},
	"cps1":       {"FBNeo - Arcade Games", "MAME"},
	"cps2":       {"FBNeo - Arcade Games", "MAME"},
	"wswan":      {"Bandai - WonderSwan Color", "Bandai - WonderSwan"},
	"coleco":     {"Coleco - ColecoVision"},
	"vectrex":    {"GCE - Vectrex"},
	"c64":        {"Commodore - 64"},
	"amstrad":    {"Amstrad - CPC"},
	"zxspectrum": {"Sinclair - ZX Spectrum"},
	"doom":       {"DOOM"},
	"scummvm":    {"ScummVM"},
	"ps1":        {"Sony - PlayStation"},
	"ps2":        {"Sony - PlayStation 2"},
	"psp":        {"Sony - PlayStation Portable"},
	"ps3":        {"Sony - PlayStation 3"},
	"ps4":        {"Sony - PlayStation 4"},
	"xbox":       {"Microsoft - Xbox"},
	"xbox360":    {"Microsoft - Xbox 360"},
}

// libretroFolders — la sorte d'image, et son dossier dans le dépôt.
var libretroFolders = map[string]string{
	KindCover:      "Named_Boxarts",
	KindScreenshot: "Named_Snaps",
	KindTitle:      "Named_Titles",
	KindLogo:       "Named_Logos",
}

const (
	libretroIndexAge  = 7 * 24 * time.Hour
	libretroAbsentAge = 30 * 24 * time.Hour
	libretroErrorAge  = time.Hour
	// libretroRest — GitHub a refusé une liste (sa limite atteinte) ou ne répond pas : plus aucune demandée d'ici là.
	// Chaque jeu d'une grille la redemandait.
	libretroRest = 10 * time.Minute
)

// libretroFormat — la forme de `source.json`. 2 : les images viennent de GitHub ; une absence notée avant ne compte plus
// (`#1029`).
const libretroFormat = 2

var libretroClient = &http.Client{Timeout: 30 * time.Second}

// libretroSlots — quatre téléchargements à la fois au plus : une grille de
// jaquettes ne doit pas assaillir un service gratuit.
var libretroSlots = make(chan struct{}, 4)

// libretroSource — ce que `source.json` garde de la source.
type libretroSource struct {
	Source string                   `json:"source"`
	Format int                      `json:"format,omitempty"`
	Images map[string]libretroImage `json:"images"`
}

type libretroImage struct {
	Result    string    `json:"result"` // found, notFound, error
	FetchedAt time.Time `json:"fetchedAt"`
	Match     string    `json:"match,omitempty"`
	System    string    `json:"system,omitempty"`
	Name      string    `json:"name,omitempty"`
	File      string    `json:"file,omitempty"`
}

// Libretro — le fichier d'origine de l'image `kind` du jeu, téléchargé au
// premier appel dans `<gameDir>/libretro/`. os.ErrNotExist si la console n'a
// pas de dépôt ou le jeu pas cette image.
func Libretro(ctx context.Context, cacheRoot, gameDir, consoleID, gameName, kind string) (string, error) {
	folder, known := libretroFolders[kind]
	systems := libretroSystems[consoleID]
	if !known || len(systems) == 0 || gameName == "" {
		return "", os.ErrNotExist
	}

	sourceDir := filepath.Join(gameDir, "libretro")
	lock := lockFor(sourceDir)
	lock.Lock()
	defer lock.Unlock()

	state := readLibretroSource(sourceDir)
	if previous, found := state.Images[kind]; found {
		switch {
		case previous.Result == "found" && previous.File != "":
			path := filepath.Join(sourceDir, previous.File)
			if _, kept := written(path); kept {
				return path, nil
			}
		case previous.Result == "notFound" && timeNow().Sub(previous.FetchedAt) < libretroAbsentAge:
			return "", os.ErrNotExist
		case previous.Result == "error" && timeNow().Sub(previous.FetchedAt) < libretroErrorAge:
			return "", os.ErrNotExist
		}
	}

	record := libretroImage{Result: "notFound", FetchedAt: timeNow().UTC()}
	var fetchErr error
	for _, system := range systems {
		// SANS LA LISTE, LE NOM DU FICHIER TEL QUEL : un jeu qui porte le nom canonique a son image quand même. Absent,
		// c'est la liste qui manque, pas l'image.
		name, exact := libretroForbidden.Replace(gameName), true
		index, listErr := libretroIndex(ctx, cacheRoot, system, folder)
		if listErr == nil {
			name, exact = index.match(gameName)
		} else {
			fetchErr = listErr
		}
		if name == "" {
			continue
		}
		file := kind + ".png"
		if err := libretroDownload(ctx, system, folder, name, filepath.Join(sourceDir, file)); err != nil {
			if listErr != nil && errors.Is(err, os.ErrNotExist) {
				continue
			}
			fetchErr = err
			break
		}
		record = libretroImage{Result: "found", FetchedAt: record.FetchedAt, Match: "title+platform", System: system, Name: name, File: file}
		if exact {
			record.Match = "gameid"
		}
		break
	}
	// PERSONNE NE L'ATTEND PLUS (une grille qu'on fait défiler vite) : rien n'est noté. Chaque jeu dépassé l'était en erreur, et
	// restait une heure sans jaquette.
	if record.Result != "found" && ctx.Err() != nil {
		return "", ctx.Err()
	}
	if record.Result != "found" && fetchErr != nil {
		record.Result = "error"
	}
	state.Images[kind] = record
	if err := writeLibretroSource(sourceDir, state); err != nil {
		return "", err
	}
	if record.Result != "found" {
		if fetchErr != nil {
			return "", fmt.Errorf("libretro: %w", fetchErr)
		}
		return "", os.ErrNotExist
	}

	return filepath.Join(sourceDir, record.File), nil
}

func readLibretroSource(sourceDir string) libretroSource {
	state := libretroSource{Source: "libretro", Images: map[string]libretroImage{}}
	if content, err := os.ReadFile(filepath.Join(sourceDir, "source.json")); err == nil {
		_ = json.Unmarshal(content, &state)
	}
	if state.Images == nil {
		state.Images = map[string]libretroImage{}
	}
	if state.Format < libretroFormat {
		for kind, image := range state.Images {
			if image.Result == "notFound" {
				delete(state.Images, kind)
			}
		}
	}
	state.Source, state.Format = "libretro", libretroFormat

	return state
}

func writeLibretroSource(sourceDir string, state libretroSource) error {
	content, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}

	return writeAtomically(filepath.Join(sourceDir, "source.json"), content)
}

// writeAtomically — écrit à côté puis renomme.
func writeAtomically(target string, content []byte) error {
	return writeStreamAtomically(target, bytes.NewReader(content))
}

// writeStreamAtomically — la même chose depuis un flux, sans le garder en
// mémoire : un `.dat` de la libretro-database pèse jusqu'à 7 Mo.
func writeStreamAtomically(target string, content io.Reader) error {
	if err := makeOwnedDir(filepath.Dir(target)); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(filepath.Dir(target), ".write-*")
	if err != nil {
		return err
	}
	defer os.Remove(temporary.Name())
	if _, err := io.Copy(temporary, content); err != nil {
		temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}

	return renameOwned(temporary.Name(), target)
}

// libretroRepository — le dépôt d'une console : « Nintendo - Game Boy » est
// `Nintendo_-_Game_Boy`.
func libretroRepository(system string) string {
	return url.PathEscape(strings.ReplaceAll(system, " ", "_"))
}

// libretroURL — l'adresse de l'image `name` d'un dossier.
func libretroURL(system, folder, name string) string {
	return libretroFiles + "/" + libretroRepository(system) + "/HEAD/" + folder + "/" + url.PathEscape(name+".png")
}

// libretroGet — le contenu d'une adresse de libretro, `limit` octets au plus ;
// os.ErrNotExist quand elle n'existe pas.
func libretroGet(ctx context.Context, address string, limit int64) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", fetchUserAgent)
	response, err := libretroClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK:
		return io.ReadAll(io.LimitReader(response.Body, limit))
	case http.StatusNotFound:
		return nil, os.ErrNotExist
	default:
		return nil, errors.New(response.Status)
	}
}

// libretroDownload — l'image `name` d'un dossier. UN ALIAS SE SUIT : une
// édition qui a l'image d'une autre est, dans le dépôt, un lien vers elle, que
// GitHub donne comme un texte, son nom.
func libretroDownload(ctx context.Context, system, folder, name, target string) error {
	libretroSlots <- struct{}{}
	defer func() { <-libretroSlots }()

	for range 3 {
		content, err := libretroGet(ctx, libretroURL(system, folder, name), 16<<20)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		if ImageExtension(content) != "" {
			return writeAtomically(target, content)
		}
		other, alias := strings.CutSuffix(strings.TrimSpace(string(content)), ".png")
		if !alias || len(other) > 255 {
			break
		}
		name = path.Base(other)
	}

	return fmt.Errorf("%s: not an image", name)
}

// ── La liste des noms d'un dossier ──────────────────────────────────────

type libretroNames struct {
	exact   map[string]string   // nom tel quel → nom
	loose   map[string][]string // titre sans mentions → noms
	aliases map[string]bool     // les noms qui ont l'image d'un autre
	until   time.Time           // à relire après cette heure
}

var (
	indexesMutex sync.Mutex
	indexes      = map[string]*libretroNames{}
	// indexesRest — aucune liste demandée avant cette heure (libretroRest).
	indexesRest time.Time
)

// libretroAlias — ce qui suit un alias, dans la liste gardée.
const libretroAlias = "\t@"

// libretroIndex — les noms d'un dossier : en mémoire, sinon le fichier gardé
// s'il a moins d'une semaine, sinon l'API de GitHub. SANS RÉPONSE, LA LISTE
// D'AVANT SERT ENCORE, une heure à la fois. Une liste vide ne se garde pas :
// celles que le site tombé a laissées ne comptent plus (`#1029`).
func libretroIndex(ctx context.Context, cacheRoot, system, folder string) (*libretroNames, error) {
	key := system + "/" + folder
	cached := filepath.Join(cacheRoot, "libretro", system, folder+".txt")
	lock := lockFor(cached)
	lock.Lock()
	defer lock.Unlock()
	now := timeNow()
	indexesMutex.Lock()
	names, found := indexes[key]
	indexesMutex.Unlock()
	if found && now.Before(names.until) {
		return names, nil
	}

	list, until := []string{}, now
	if info, err := os.Stat(cached); err == nil {
		content, _ := os.ReadFile(cached)
		if text := strings.TrimSpace(string(content)); text != "" {
			list, until = strings.Split(text, "\n"), info.ModTime().Add(libretroIndexAge)
		}
	}
	if !now.Before(until) {
		fetched, err := fetchLibretroIndex(ctx, system, folder)
		switch {
		case err == nil:
			list, until = fetched, now.Add(libretroIndexAge)
			if len(list) > 0 {
				err = writeAtomically(cached, []byte(strings.Join(list, "\n")+"\n"))
			}
			if err != nil {
				return nil, err
			}
		case len(list) == 0:
			return nil, err
		default:
			slog.Warn("libretro: the former list still serves", "system", system, "folder", folder, "error", err)
			until = now.Add(libretroErrorAge)
		}
	}

	names = newLibretroNames(list)
	names.until = until
	indexesMutex.Lock()
	indexes[key] = names
	indexesMutex.Unlock()

	return names, nil
}

// errLibretroRest — GitHub se repose (libretroRest).
var errLibretroRest = errors.New("GitHub gives no list for now")

// fetchLibretroIndex — les noms d'un dossier, par l'API de GitHub. Un dossier
// que le dépôt n'a pas (une console sans logos) n'en a aucun. Lue jusqu'au
// bout même si la jaquette qui la demandait n'est plus attendue : elle sert à
// toute la console.
func fetchLibretroIndex(ctx context.Context, system, folder string) ([]string, error) {
	indexesMutex.Lock()
	rests := timeNow().Before(indexesRest)
	indexesMutex.Unlock()
	if rests {
		return nil, errLibretroRest
	}
	content, err := libretroGet(context.WithoutCancel(ctx), libretroLists+"/"+libretroRepository(system)+"/git/trees/HEAD:"+folder, 64<<20)
	if errors.Is(err, os.ErrNotExist) {
		return []string{}, nil
	}
	if err != nil {
		indexesMutex.Lock()
		indexesRest = timeNow().Add(libretroRest)
		indexesMutex.Unlock()

		return nil, fmt.Errorf("list %s/%s: %w", system, folder, err)
	}
	var listing struct {
		Tree []struct {
			Path string `json:"path"`
			Mode string `json:"mode"`
		} `json:"tree"`
	}
	if err := json.Unmarshal(content, &listing); err != nil {
		return nil, fmt.Errorf("list %s/%s: %w", system, folder, err)
	}
	list := []string{}
	for _, entry := range listing.Tree {
		name, picture := strings.CutSuffix(entry.Path, ".png")
		if !picture {
			continue
		}
		if entry.Mode == "120000" {
			name += libretroAlias
		}
		list = append(list, name)
	}

	return list, nil
}

func newLibretroNames(list []string) *libretroNames {
	names := &libretroNames{exact: map[string]string{}, loose: map[string][]string{}, aliases: map[string]bool{}}
	for _, name := range list {
		name, alias := strings.CutSuffix(name, libretroAlias)
		if name == "" {
			continue
		}
		if alias {
			names.aliases[name] = true
		}
		names.exact[name] = name
		loose := looseTitle(name)
		names.loose[loose] = append(names.loose[loose], name)
	}

	return names
}

// libretroForbidden — les caractères que libretro remplace par « _ » dans ses
// noms de fichiers.
var libretroForbidden = strings.NewReplacer("&", "_", "*", "_", "/", "_", ":", "_", "`", "_", "<", "_", ">", "_", "?", "_", `\`, "_", "|", "_")

// match — le nom de libretro pour ce jeu, et s'il est exact.
func (names *libretroNames) match(gameName string) (string, bool) {
	for _, candidate := range []string{gameName, libretroForbidden.Replace(gameName)} {
		if name, found := names.exact[candidate]; found {
			return name, true
		}
	}
	candidates := names.loose[looseTitle(gameName)]
	if len(candidates) == 0 {
		return "", false
	}

	return bestCandidate(candidates, gameName), false
}

// bestCandidate — parmi les éditions d'un même titre : celle qui partage la
// région du fichier, sinon la plus courante (USA, World, Europe), et jamais
// une préversion quand il y a mieux.
func bestCandidate(candidates []string, gameName string) string {
	wanted := strings.ToLower(gameName)
	score := func(name string) int {
		lower := strings.ToLower(name)
		value := 0
		for _, region := range []string{"(usa", "(world", "(europe", "(japan", "(france"} {
			if strings.Contains(lower, region) && strings.Contains(wanted, region) {
				value += 100
			}
		}
		switch {
		case strings.Contains(lower, "(usa"):
			value += 30
		case strings.Contains(lower, "(world"):
			value += 25
		case strings.Contains(lower, "(europe"):
			value += 20
		}
		for _, unwanted := range []string{"(beta", "(proto", "(sample", "(demo", "(kiosk", "(pirate", "(unl"} {
			if strings.Contains(lower, unwanted) {
				value -= 200
			}
		}

		return value - len(name)/10
	}
	best := candidates[0]
	for _, candidate := range candidates[1:] {
		if score(candidate) > score(best) {
			best = candidate
		}
	}

	return best
}

// looseTitle — le titre sans ses mentions entre parenthèses ou crochets, sans
// ponctuation ni casse : « Banjo-Kazooie (USA) » et « Banjo Kazooie » donnent
// le même. Un article rejeté (« Saga, The ») est remis devant.
func looseTitle(name string) string {
	name = libretroMentions.ReplaceAllString(name, "")
	name = strings.TrimSpace(name)
	lower := strings.ToLower(name)
	for _, article := range []string{", the", ", a", ", an", ", le", ", la", ", les", ", l'"} {
		if strings.HasSuffix(lower, article) {
			lower = strings.TrimSpace(article[2:]) + " " + strings.TrimSuffix(lower, article)
			break
		}
	}
	var builder strings.Builder
	for _, character := range lower {
		if unicode.IsLetter(character) || unicode.IsDigit(character) {
			builder.WriteRune(character)
		}
	}

	return builder.String()
}

var libretroMentions = regexp.MustCompile(`\s*[\(\[][^\)\]]*[\)\]]`)
