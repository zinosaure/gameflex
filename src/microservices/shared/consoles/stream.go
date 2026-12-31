package consoles

import (
	"fmt"
	"slices"
	"strings"
)

// LES RÉGLAGES DE FLUX CHOISIS AVANT DE LANCER — une seule table pour les
// deux kernels (2026-10-11).
//
// Le panneau (`stream/shared/StreamSettings.jsx`) parle le même vocabulaire
// aux trois plateformes : « 540p » … « 1440p », 30, 60 ou 120 images par seconde,
// un débit en kbps. Le serveur le traduisait seul (`manager.resolutionEnvs`),
// et le téléphone l'ignorait : une PS3 lancée sur le S25 restait en 720p à 60
// images quoi qu'on choisisse. Plutôt que d'écrire une seconde table là-bas,
// elle vit ici — le serveur avait déjà vu deux tables écrites par nous dériver
// (360p et 540p manquaient d'un côté, 480p de l'autre).
//
// 360p, RETIRÉ le 2026-10-26 (« de nos jours 540p est assez bien partout »),
// revenu le 2026-11-06 (#636), RETIRÉ DE NOUVEAU le 2026-11-30 (le porteur :
// « on ne fait plus de 360p »), REVENU le 2026-12-26 avec la 4K (chantier 108,
// `#972`) : l'échelle est ce qu'un serveur PEUT proposer, et chaque console
// propose ce que son administrateur y allume (StreamSizesOf ; le porteur,
// 2026-12-25 : « On laisse le champ libre. L'admin rajoutera lui-même les
// résolutions qu'il a envie »). Un Pi 4 se contente d'un 360p pour une
// PlayStation, une NES y passe en 1440p.
//
// 480p A ÉTÉ RETIRÉ PARTOUT le 2026-09-20, sur décision de l'utilisateur.
//
// Un conteneur sait rendre du 640x480 ; une PS5, non — elle n'ouvre que ses
// quatre modes et refuse la partie sinon, en le disant elle-même (« AvCap
// failed to initialize video »). Plutôt que de garder un réglage qui marche
// d'un côté et tue une partie de l'autre, l'échelle est la MÊME pour les trois
// plateformes. Une entrée déjà enregistrée en « 480p » ne casse rien :
// `StreamSize` ne la connaît pas, et la console garde sa géométrie d'époque.
var streamSizes = map[string][2]int{
	"360p":  {640, 360},
	"540p":  {960, 540},
	"720p":  {1280, 720},
	"1080p": {1920, 1080},
	// 1440p (le porteur, 2026-11-26 : « on devrait aussi proposer le flux 1440p et 120fps ») — le Remote Play s'arrête
	// à 1080p (RemotePlayResolution).
	"1440p": {2560, 1440},
	// 4K (le porteur, 2026-12-25 : « Oui »), pour qui l'allume.
	"2160p": {3840, 2160},
}

// ConsoleResolution — « RÉSOLUTION DE LA CONSOLE » (chantier 108 ; #161, le
// porteur : « Résolution 1:1 de la console, même qualité image de la console
// (sans changement de notre part) ») : l'image du cœur telle quelle, au rétro
// seul. Le kernel ne pose alors aucune taille sur la partie : son canevas suit
// le jeu (doublé jusqu'aux pixels du 720p, canvasFor), et le cœur garde sa
// résolution interne. C'est le défaut du rétro (DefaultResolutionOf) ; une
// console récente ne la propose pas : son émulateur ouvre l'écran qu'on lui
// donne.
const ConsoleResolution = "console"

// streamScale — l'échelle dans son ordre, la taille de la console en tête :
// l'ordre des interrupteurs de la page, et celui des tailles proposées.
var streamScale = []string{ConsoleResolution, "360p", "540p", "720p", "1080p", "1440p", "2160p"}

// defaultOffered — CE QU'UNE CONSOLE PROPOSE tant que l'administrateur n'y a
// pas touché : l'échelle de la 0.24.1, de 540p à 1440p, la même sur toutes les
// machines (le Pi compris : « On laisse le champ libre »). C'est aussi ce que
// propose un serveur d'avant le chantier 108, qui ne dit pas ses tailles.
var defaultOffered = []string{"540p", "720p", "1080p", "1440p"}

// StreamScale — l'échelle entière, la taille de la console en tête.
func StreamScale() []string {
	return slices.Clone(streamScale)
}

// DefaultStreamSizes — ce qu'une console propose sans réglage : l'échelle de la
// 0.24.1, et la taille de la console en tête pour le rétro.
func DefaultStreamSizes(id string) []string {
	if MethodOf(id) == MethodRetroGaming {
		return append([]string{ConsoleResolution}, defaultOffered...)
	}

	return slices.Clone(defaultOffered)
}

// CheckStreamSizes — les tailles réglées pour une console, dans l'ordre de
// l'échelle et sans doublon, ou ce qui ne va pas : une taille inconnue, la
// taille de la console hors du rétro, aucune taille (une console en garde au
// moins une).
func CheckStreamSizes(id string, sizes []string) ([]string, error) {
	chosen := map[string]bool{}
	for _, size := range sizes {
		label := strings.ToLower(strings.TrimSpace(size))
		if !slices.Contains(streamScale, label) {
			return nil, fmt.Errorf("%s: unknown size %q", id, size)
		}
		if label == ConsoleResolution && MethodOf(id) != MethodRetroGaming {
			return nil, fmt.Errorf("%s: the console's resolution is for a retro console", id)
		}
		chosen[label] = true
	}
	var ordered []string
	for _, label := range streamScale {
		if chosen[label] {
			ordered = append(ordered, label)
		}
	}
	if len(ordered) == 0 {
		return nil, fmt.Errorf("%s: one size at least", id)
	}

	return ordered, nil
}

// StreamSizesOf — ce qu'une console propose : les tailles réglées (`set`, déjà
// passées par CheckStreamSizes), sinon DefaultStreamSizes.
func StreamSizesOf(id string, set []string) []string {
	if checked, err := CheckStreamSizes(id, set); err == nil {
		return checked
	}

	return DefaultStreamSizes(id)
}

// StreamSizesTable — ce que propose chaque console de ce serveur (une console
// Remote Play exceptée : elle garde les modes de la PlayStation), d'après les
// tailles réglées (`set`) : ce que la fédération dit aux autres serveurs.
func StreamSizesTable(set map[string][]string) map[string][]string {
	table := map[string][]string{}
	for _, console := range List() {
		if console.Method != MethodRemotePlay {
			table[console.ID] = StreamSizesOf(console.ID, set[console.ID])
		}
	}

	return table
}

// DefaultResolutionOf — la taille d'un lancement sans choix : celle de la
// console pour le rétro (chantier 108 ; le porteur, 2026-12-25 : « Oui c'est
// ça »), 720p ailleurs (DefaultStreamResolution). Un choix déjà gardé dans un
// navigateur reste le sien : seul le défaut change.
func DefaultResolutionOf(id string) string {
	if MethodOf(id) == MethodRetroGaming {
		return ConsoleResolution
	}

	return DefaultStreamResolution
}

// OfferedResolution — LA TAILLE QU'UN LANCEMENT PREND, parmi celles que sa
// console propose (`offered`, StreamSizesOf) : celle demandée si elle y est ;
// rien de demandé (ou une taille inconnue, « 480p »), le défaut de la console ;
// sinon la plus grande proposée en dessous, ou la plus petite. La taille de la
// console qui n'est pas proposée compte pour 720p. La page fait le même calcul
// (GameSettings.jsx, `offeredOf`) : ce qu'elle montre est ce qui part.
func OfferedResolution(id, label string, offered []string) string {
	label = strings.ToLower(strings.TrimSpace(label))
	if !slices.Contains(streamScale, label) || (label == ConsoleResolution && MethodOf(id) != MethodRetroGaming) {
		label = DefaultResolutionOf(id)
	}
	if len(offered) == 0 {
		offered = DefaultStreamSizes(id)
	}
	if slices.Contains(offered, label) {
		return label
	}
	if label == ConsoleResolution {
		label = DefaultStreamResolution
		if slices.Contains(offered, label) {
			return label
		}
	}
	_, height, _ := StreamSize(label)
	below := ""
	for _, size := range offered {
		if _, candidate, known := StreamSize(size); known && candidate < height {
			below = size
		}
	}
	if below != "" {
		return below
	}

	return offered[0]
}

// LE FLUX PAR DÉFAUT : 720p à 60 images par seconde, pour TOUTES les consoles —
// le rétro, les consoles de bureau, le Remote Play —, au serveur comme au
// téléphone (le porteur, 2026-11-23 : « Tu peux mettre pour tous le stream
// settings par défaut : 720p@60 »). Une définition ou une cadence absente, ou
// hors de l'échelle, prend celle-ci.
//
// C'était 540p à 30 depuis le 2026-11-16. À 30, une PS5 sous Kyty, qui rend 25 à
// 45 images irrégulières, perd celles qui passent 30 et attend jusqu'à deux
// périodes le tic du flux : des saccades (journal 808). À 60, chaque image part
// dans les 16,7 ms.
//
// Il n'y a plus de « défaut de l'appelant » : chacun avait le sien, et ils
// avaient dérivé — 720p à 60 pour le Remote Play et les consoles de bureau, la
// taille d'époque à 60 pour le rétro, alors que la page partait de 540p.
const (
	DefaultStreamResolution = "720p"
	DefaultStreamFPS        = 60
)

// StreamSize rend la taille d'un libellé du panneau, ou ok=false pour un
// libellé vide ou inconnu.
func StreamSize(label string) (width, height int, ok bool) {
	size, ok := streamSizes[strings.ToLower(strings.TrimSpace(label))]

	return size[0], size[1], ok
}

// StreamResolution rend le libellé d'un lancement à l'échelle (« 540P » →
// « 540p »), ou le défaut, 720p, pour un libellé vide ou inconnu (« 480p »).
func StreamResolution(label string) string {
	normalized := strings.ToLower(strings.TrimSpace(label))
	if _, ok := streamSizes[normalized]; ok {
		return normalized
	}

	return DefaultStreamResolution
}

// StreamFPS rend la cadence demandée si elle tient entre 15 et 120 images par
// seconde (120 depuis le 2026-11-26), le défaut (60) sinon.
func StreamFPS(fps int) int {
	if fps < 15 || fps > 120 {
		return DefaultStreamFPS
	}

	return fps
}

// LES PALIERS SOUS LE FLUX DE L'HÔTE — chantier 58 (le porteur, 2026-11-16 :
// « en mode que du downgrade. Si un jeu est lancé en 1080p alors on peut
// proposer 720 et 540. Si c'est lancé en 720 alors on propose que 540 et si
// c'est lancé en 540p alors pas d'autres propositions. La cadence suit la
// cadence originale »). Une partie encode, à côté de son flux, des flux plus
// petits pour ses invités — chacun seulement tant que quelqu'un le regarde.
//
// « On ne propose des adaptations de flux que si la console le propose aussi
// […] lié aux réglages de la console » : un palier ne dépasse jamais la
// hauteur que l'émulateur rend d'après ses réglages (renderedHeight). Une
// hauteur inconnue (0) vaut celle du flux : rien n'est inventé au-dessus.
var tierLadder = []int{1080, 720, 540}

// maxTierCount — deux paliers au plus (gatewayclient.MaxTiers) : 1080p et 720p
// sous un 1440p, 720p et 540p sous un 1080p.
const maxTierCount = 2

// TierHeights — les hauteurs des paliers d'un flux de cette hauteur, du plus
// grand au plus petit : les deux plus grandes de l'échelle strictement sous le
// flux, et pas au-dessus de ce que l'émulateur rend. Aucune sous 540p : un flux
// en 540p n'en a pas.
func TierHeights(streamHeight, renderedHeight int) []int {
	if renderedHeight <= 0 || renderedHeight > streamHeight {
		renderedHeight = streamHeight
	}
	var heights []int
	for _, height := range tierLadder {
		if len(heights) < maxTierCount && height < streamHeight && height <= renderedHeight {
			heights = append(heights, height)
		}
	}

	return heights
}

// StreamTier — un palier : sa taille, et son débit en kbps (0 : celui que
// l'encodeur déduit de l'image).
type StreamTier struct {
	Width, Height, Bitrate int
}

// StreamTiers — les paliers d'un flux width×height à kbps (TierHeights) : la
// largeur dans les mêmes proportions, paire, et un débit au rapport des
// surfaces, borné de 1 000 à 15 000 kbps — ou 0 quand le flux n'a pas de débit
// choisi. Une seule règle pour streamex et le téléphone.
func StreamTiers(width, height, kbps, renderedHeight int) []StreamTier {
	var tiers []StreamTier
	for _, tierHeight := range TierHeights(height, renderedHeight) {
		tierWidth := (width * tierHeight / height) &^ 1
		rate := 0
		if kbps > 0 {
			rate = max(1000, min(maxStreamBitrate, kbps*tierWidth*tierHeight/max(1, width*height)))
		}
		tiers = append(tiers, StreamTier{Width: tierWidth, Height: tierHeight, Bitrate: rate})
	}

	return tiers
}

// maxStreamBitrate — le plus haut débit d'un flux, en kbps : de quoi porter un
// 1440p à 120 images par seconde (20 000 jusqu'au 2026-11-26, le 1080p à 60).
const maxStreamBitrate = 40000

// StreamBitrate rend le débit demandé, en kbps, s'il tient entre 500 et
// 40 000, 0 sinon. « Auto » se mesure dans la page, au lancement : le débit
// entre le navigateur et le serveur de la partie, dont le flux prend une part
// (edge, `engine/stream/shared/libs/network-probe.js`), et il arrive ici comme
// un débit choisi. Zéro ne reste que quand la mesure a manqué : l'encodeur
// prend alors son propre repli.
func StreamBitrate(kbps int) int {
	if kbps < 500 || kbps > maxStreamBitrate {
		return 0
	}

	return kbps
}

// LE REMOTE PLAY S'ARRÊTE À 1080p ET 60 IMAGES PAR SECONDE : une PlayStation
// n'ouvre que ses modes (de 540p à 1080p pour nous, 30 ou 60) et refuse la partie sinon
// (« AvCap failed to initialize video »). Plus haut, elle prend son plus grand ;
// plus bas (le 360p revenu à l'échelle des consoles, chantier 108), 540p : le
// service du Remote Play ne le connaît pas.

// RemotePlayResolution — StreamResolution, ramenée entre 540p et 1080p.
func RemotePlayResolution(label string) string {
	resolution := StreamResolution(label)
	switch _, height, _ := StreamSize(resolution); {
	case height > 1080:
		return "1080p"
	case height < 540:
		return "540p"
	}

	return resolution
}

// RemotePlayFPS — StreamFPS, ramenée à 60 au-delà.
func RemotePlayFPS(fps int) int {
	return min(60, StreamFPS(fps))
}

// appLanguages — les langues de l'application (webapp, i18n/index.js), les
// seules qu'une console reçoit au lancement (chantier 21). Une langue de plus
// dans l'application s'ajoute ici, puis dans la table de chaque émulateur.
var appLanguages = map[string]bool{"en": true, "fr": true}

// Language — la langue d'un lancement, ramenée à son code (« fr-FR » → « fr »),
// vide pour une langue que l'application ne connaît pas : la console garde
// alors la sienne. La console démarre par défaut dans la langue de la page qui
// la lance (le porteur, 2026-10-22 : « il faut que ça soit par défaut la
// langue de l'application. Car sinon c'est par défaut en anglais »).
func Language(raw string) string {
	code := strings.ToLower(strings.TrimSpace(raw))
	if base, _, found := strings.Cut(code, "-"); found {
		code = base
	}
	if appLanguages[code] {
		return code
	}

	return ""
}
