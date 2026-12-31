package consoles

import (
	"cmp"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// LES COPIES D'UN JEU (`#1057`). Le même jeu circule en plusieurs copies : ses régions, ses révisions, des mauvaises copies, des
// copies retouchées ou traduites. Leurs noms le disent, à la façon de No-Intro (« (Europe) (En,Fr,De) (Rev 1) ») ou de GoodTools
// (« (E) (M5) (V1.1) [!] », « (U) [b1] »).

// alteredCopy — une copie altérée, à ses mentions : « (SMB1 Hack) », « (Font Hack by V1.0 …) », « (Mega Man (U) Hack) »,
// « (Beta 2) », « (Demo) », « (Wi-Fi Kiosk) » des noms de No-Intro ; « [b1] » (abîmée), « [o1] », « [a1] », « [p1] », « [h1C] »,
// « [hI] », « [hFFE] », « [t1] », « [f_2] », « [T+Fre] » (traduite) de ceux de GoodTools. En capitales, une lettre seule est une langue ou
// une machine : « [F] » est un jeu français, « [C] » un jeu pour la Game Boy Color.
var alteredCopy = regexp.MustCompile(`(?i:\([^()]*\b(?:hack|alpha|beta|pre-release|demo|display-unit|proto|prototype|sample|pirate|kiosk)\b[^()]*\)|\bhack\))|\[(?:[abfhopt](?:_?\d\w*)?|h[A-Z]\w*|T[+-][^\]]*)\]`)

// AlteredCopy — ce nom est-il celui d'une copie altérée ?
func AlteredCopy(name string) bool {
	return alteredCopy.MatchString(name)
}

// copyRegions — les régions que nomment les mentions, dans les deux écritures. Une lettre seule est une région de GoodTools.
var copyRegions = map[string][]string{
	"U": {"us"}, "USA": {"us"}, "US": {"us"}, "E": {"eu"}, "Europe": {"eu"}, "J": {"jp"}, "Japan": {"jp"}, "W": {"world"}, "World": {"world"},
	"UE": {"us", "eu"}, "JU": {"jp", "us"}, "JE": {"jp", "eu"}, "JUE": {"jp", "us", "eu"},
	"UK": {"uk"}, "United Kingdom": {"uk"}, "A": {"au"}, "Australia": {"au"}, "Canada": {"ca"},
	"F": {"fr"}, "France": {"fr"}, "G": {"de"}, "Germany": {"de"}, "S": {"es"}, "Spain": {"es"}, "I": {"it"}, "Italy": {"it"},
	"B": {"br"}, "Brazil": {"br"}, "D": {"nl"}, "NL": {"nl"}, "Netherlands": {"nl"}, "Sw": {"se"}, "Sweden": {"se"},
	"K": {"kr"}, "Korea": {"kr"}, "C": {"cn"}, "Ch": {"cn"}, "China": {"cn"}, "iQue": {"cn"}, "HK": {"asia"}, "Asia": {"asia"}, "Tw": {"asia"}, "Taiwan": {"asia"},
}

// homeRegion — le pays d'une langue de GameFlex ; laterRegions, celles qui servent ensuite, la plus proche d'abord. Un jeu vendu en
// Europe parle souvent plusieurs langues ; un jeu en anglais vaut mieux qu'un jeu en japonais pour qui n'a pas sa région.
var (
	homeRegion   = map[string]string{"fr": "fr", "en": "us", "de": "de", "es": "es", "it": "it", "pt": "br", "nl": "nl", "sv": "se", "ja": "jp", "ko": "kr", "zh": "cn"}
	laterRegions = []string{"eu", "world", "uk", "us", "au", "ca"}
	farRegions   = []string{"jp", "kr", "cn", "asia"}
)

var (
	copyMention  = regexp.MustCompile(`\(([^()]*)\)`)
	copyRevision = regexp.MustCompile(`^(?i:v|rev ?)(\d+(?:\.\d+)*|[A-Z])$`)
	copyTongues  = regexp.MustCompile(`^M([3-9]|\d\d)$`)
	copyLanguage = regexp.MustCompile(`^[A-Z][a-z](?:-[A-Za-z]+)?$`)
)

// gameCopy — ce qu'un nom de fichier dit de sa copie, pour un joueur d'une langue.
type gameCopy struct {
	altered  bool
	region   int // la place de sa meilleure région, la plus proche d'abord
	speaks   bool
	revision []int
	verified bool
}

func readCopy(name, language string) gameCopy {
	order := append([]string{homeRegion[language]}, laterRegions...)
	place := func(region string) int {
		switch {
		case slices.Contains(order, region):
			return slices.Index(order, region)
		case slices.Contains(farRegions, region):
			return len(order) + 2
		default: // un autre pays : dans sa langue
			return len(order) + 1
		}
	}
	found := gameCopy{altered: AlteredCopy(name), region: len(order), verified: strings.Contains(name, "[!]")}
	placed := false
	for _, mention := range copyMention.FindAllStringSubmatch(name, -1) {
		if revision := copyRevision.FindStringSubmatch(mention[1]); revision != nil {
			found.revision = revisionOf(revision[1])

			continue
		}
		if copyTongues.MatchString(mention[1]) {
			found.speaks = true
		}
		for _, part := range strings.Split(mention[1], ",") {
			part = strings.TrimSpace(part)
			if copyLanguage.MatchString(part) && strings.EqualFold(part[:2], language) {
				found.speaks = true
			}
			for _, region := range copyRegions[part] {
				if at := place(region); !placed || at < found.region {
					found.region, placed = at, true
				}
			}
		}
	}

	return found
}

// revisionOf — « 1.1 » est 1 puis 1 ; « B » est 2. Sans mention, un jeu est dans sa première version.
func revisionOf(text string) []int {
	if letter := text[0]; letter >= 'A' {
		return []int{int(letter|0x20) - 'a' + 1}
	}
	numbers := []int{}
	for _, part := range strings.Split(text, ".") {
		number, _ := strconv.Atoi(part)
		numbers = append(numbers, number)
	}

	return numbers
}

// CompareCopies — LAQUELLE DE DEUX COPIES JOUER, pour un joueur de cette langue (« fr », « en ») ; négatif : la première. Une copie sans
// altération avant tout ; puis celle de sa région, ou la plus proche ; puis celle qui parle sa langue ; puis la dernière révision ; puis la
// copie vérifiée. Zéro : leurs noms ne les départagent pas.
func CompareCopies(one, other, language string) int {
	first, second := readCopy(one, language), readCopy(other, language)

	return cmp.Or(
		falseFirst(first.altered, second.altered),
		cmp.Compare(first.region, second.region),
		falseFirst(!first.speaks, !second.speaks),
		slices.Compare(second.revision, first.revision),
		falseFirst(!first.verified, !second.verified),
	)
}

func falseFirst(one, other bool) int {
	switch {
	case one == other:
		return 0
	case other:
		return -1
	default:
		return 1
	}
}
