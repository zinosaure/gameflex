package listing

// CHERCHER UN JEU PAR SON TITRE, LE PLUS PERTINENT D'ABORD (`#1018`) — la recherche d'un jeu sur mes serveurs
// (gameflex/federation, search.go), au serveur comme au téléphone. Elle ne lit que des titres, déjà en mémoire.
//
// CE QUI SE TAPE N'EST PAS CE QUI EST ÉCRIT : ni les accents, ni la casse, ni la ponctuation ne comptent (« pokémon » et
// « Pokemon », « spiderman » et « Spider-Man »), chaque mot tapé se cherche où qu'il soit (« zelda link » trouve « Zelda II
// - The Adventure of Link »), un numéro se tape en chiffres ou en romain (« final fantasy 7 » et « Final Fantasy VII »), et
// un jeu a ses initiales (« ff7 », « gta 5 », « botw »).
//
// UN RANG, ET NON L'ALPHABET : la page ne montre que les premiers, et « mario » en trouvait 694 dans une bibliothèque de
// 23 000 jeux, coupés à 200 par ordre alphabétique — aucun « Super Mario ». Le titre exact, puis ceux qui commencent par ce
// qui est tapé, ceux dont un mot le commence, les initiales, et le reste ; les copies altérées d'un jeu (un hack, une
// démonstration, un « bad dump ») après toutes les autres.

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"gameflex/consoles"
	"golang.org/x/text/unicode/norm"
)

// Le rang d'un titre, le meilleur d'abord.
const (
	rankTitle    = iota // tapé en entier
	rankStart           // il commence par ce qui est tapé
	rankWord            // ce qui est tapé commence à un autre de ses mots
	rankInitials        // ses initiales commencent ainsi
	rankOrder           // il commence par le premier mot tapé, les autres suivent dans l'ordre : « sonic 2 »
	rankWords           // chaque mot tapé commence un des siens, ou ses initiales le contiennent
	rankInside          // un mot tapé est à l'intérieur d'un des siens
	ranks               // le nombre de rangs : ce qu'une copie altérée ajoute au sien ; aussi « pas trouvé »
)

// initialsAtLeast — les initiales ne se cherchent pas en deux lettres : trop de titres les ont. insideAtLeast — en octets,
// ce qui se cherche à l'intérieur d'un mot : trois lettres, ou un seul caractère du japonais, qui n'a pas d'espaces.
const (
	initialsAtLeast = 3
	insideAtLeast   = 3
)

// Query — ce qu'une personne a tapé, prêt à se comparer à des titres.
type Query struct {
	words []string
	// numbered — les mêmes mots, un numéro romain en chiffres ; nil quand elle n'a tapé aucun numéro.
	numbered []string
}

// NewQuery lit ce qui est tapé.
func NewQuery(typed string) Query {
	query := Query{words: foldedWords(typed)}
	for _, word := range query.words {
		if isNumber(number(word)) {
			query.numbered = numbered(query.words)
			break
		}
	}

	return query
}

// TooShort — moins de deux caractères : rien à chercher.
func (query Query) TooShort() bool {
	return utf8.RuneCountInString(strings.Join(query.words, "")) < 2
}

// Rank — le rang de ce titre pour cette recherche, le plus petit d'abord ; faux quand il n'y répond pas.
func (query Query) Rank(title string) (int, bool) {
	words := foldedWords(title)
	rank := rankOf(words, query.words, title)
	if query.numbered != nil {
		rank = min(rank, rankOf(numbered(words), query.numbered, title))
	}
	if rank > rankInitials {
		rank = min(rank, initialsRank(title, strings.Join(query.words, "")))
	}
	if rank == ranks {
		return 0, false
	}
	if consoles.AlteredCopy(title) {
		rank += ranks
	}

	return rank, true
}

// rankOf — le rang des mots tapés dans ceux d'un titre, l'un et l'autre sous la même forme ; `ranks` : ils n'y sont pas.
// `title` est le titre tel qu'il est écrit : sans ses mentions, est-ce celui qui est tapé ?
func rankOf(words, typed []string, title string) int {
	glued := glue(words)
	switch glued.find(0, typed...) {
	case -1:
	case 0:
		bare, whole := foldedWords(mentions.ReplaceAllString(title, " ")), strings.Join(typed, "")
		if whole == strings.Join(bare, "") || whole == strings.Join(numbered(bare), "") {
			return rankTitle
		}

		return rankStart
	default:
		return rankWord
	}
	rank, end := rankOrder, 0
	for index, word := range typed {
		if glued.find(0, word) < 0 {
			// Un nombre, une ou deux lettres : seulement au début d'un mot. Le « 7 » de « SLES-01270 » n'est pas un 7, et
			// « r-type » n'est pas tout ce qui a un « r ».
			if isNumber(word) || len(word) < insideAtLeast || !strings.Contains(glued.text, word) {
				return ranks
			}
			rank = rankInside
			continue
		}
		next := glued.find(end, word)
		if rank == rankOrder && (next < 0 || index == 0 && next > 0) {
			rank = rankWords
		}
		end = max(next, 0) + len(word)
	}

	return rank
}

// gluedTitle — les mots d'un titre, collés, et où chacun commence : « spiderman » se lit dans « Spider-Man 2 ».
type gluedTitle struct {
	text   string
	starts []int
}

func glue(words []string) gluedTitle {
	title := gluedTitle{text: strings.Join(words, ""), starts: make([]int, len(words))}
	start := 0
	for index, word := range words {
		title.starts[index] = start
		start += len(word)
	}

	return title
}

// find — où ces mots tapés, collés, commencent un mot du titre, à partir de `from` ; -1 : nulle part. Ils finissent avec
// un mot du titre (« spiderman »), ou le dernier y est commencé (« mario ka ») : « gta » n'est pas « GT Advance ».
func (title gluedTitle) find(from int, typed ...string) int {
	text := strings.Join(typed, "")
	if text == "" || !strings.Contains(title.text, text) {
		return -1
	}
	for _, start := range title.starts {
		end := start + len(text)
		if start >= from && strings.HasPrefix(title.text[start:], text) && (title.wordEnd(end) >= 0 || end == len(title.text) || title.wordEnd(end-len(typed[len(typed)-1])) >= end) {
			return start
		}
	}

	return -1
}

// wordEnd — où finit le mot du titre qui commence à `at` ; -1 quand aucun n'y commence.
func (title gluedTitle) wordEnd(at int) int {
	for index, start := range title.starts {
		if start == at {
			if index+1 < len(title.starts) {
				return title.starts[index+1]
			}

			return len(title.text)
		}
	}

	return -1
}

// initialsRank — « ff7 », « gta5 », « botw » : les initiales des mots du titre, sans ses mentions, ses nombres entiers, un
// numéro romain en chiffres ou tel qu'il est écrit.
func initialsRank(title, typed string) int {
	if utf8.RuneCountInString(typed) < initialsAtLeast {
		return ranks
	}
	var digits, roman strings.Builder
	for _, word := range foldedWords(mentions.ReplaceAllString(title, " ")) {
		first, _ := utf8.DecodeRuneInString(word)
		switch value := number(word); {
		case value != word:
			digits.WriteString(value)
			roman.WriteString(word)
		case unicode.IsDigit(first):
			digits.WriteString(word)
			roman.WriteString(word)
		default:
			digits.WriteRune(first)
			roman.WriteRune(first)
		}
	}
	switch {
	case strings.HasPrefix(digits.String(), typed), strings.HasPrefix(roman.String(), typed):
		return rankInitials
	case strings.Contains(digits.String(), typed), strings.Contains(roman.String(), typed):
		return rankWords
	}

	return ranks
}

// foldedWords — les mots d'un texte, pliés : en minuscules, sans accents ni apostrophes, coupés à toute autre ponctuation.
func foldedWords(text string) []string {
	return strings.Fields(strings.Map(func(character rune) rune {
		switch {
		case unicode.IsLetter(character), unicode.IsDigit(character):
			return unicode.ToLower(character)
		case unicode.Is(unicode.Mn, character), character == '\'', character == '’':
			return -1
		}

		return ' '
	}, norm.NFD.String(text)))
}

// romanNumbers — les numéros d'épisode qui s'écrivent en romain ; « I » n'en est pas un : c'est un mot.
var romanNumbers = map[string]string{
	"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6", "vii": "7", "viii": "8", "ix": "9", "x": "10",
	"xi": "11", "xii": "12", "xiii": "13", "xiv": "14", "xv": "15", "xvi": "16",
}

func number(word string) string {
	if digits, roman := romanNumbers[word]; roman {
		return digits
	}

	return word
}

func numbered(words []string) []string {
	out := make([]string, len(words))
	for index, word := range words {
		out[index] = number(word)
	}

	return out
}

func isNumber(word string) bool {
	return word != "" && strings.Trim(word, "0123456789") == ""
}

// mentions — ce qu'un nom de fichier ajoute au titre : « (USA) », « [!] ».
var mentions = regexp.MustCompile(`\s*[(\[][^)\]]*[)\]]`)
