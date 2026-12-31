package storage

// LA SÉRIE QUE LE NOM D'UN JEU LAISSE DEVINER (chantier 49, pour le launcher du
// chantier 51) — le porteur veut les jeux d'une même série ensemble (« tous
// les Final Fantasy »). Le disque que son nom désigne est à côté :
// gameflex/libretro/discs.
//
// Une seule règle pour le serveur et le téléphone. Elle ne lit que des noms,
// rien sur le disque : une liste de 10 783 NES la passe à chaque affichage.

import (
	"regexp"
	"strings"
	"unicode"
)

// mentionPattern — un groupe entre crochets ou parenthèses.
var mentionPattern = regexp.MustCompile(`\s*[\(\[]([^\)\]]*)[\)\]]`)

// SeriesFromName — la série que le nom d'un jeu laisse deviner : sans ses
// mentions entre crochets ou parenthèses (« [PS1] », « (USA) »), la partie
// avant « - » ou « : », sans numéro final, en chiffres ou en romain, et
// l'article rejeté remis devant (« Legend of Zelda, The »).
//
//	« [PS1] Final Fantasy IX [F] [Disc1of4][SLES-02966] » → « Final Fantasy »
//	« [PS1] Gran Turismo 2 - GT Mode [E-F-G-I-S] »          → « Gran Turismo »
//	« Final Fantasy Anthology - Final Fantasy IV »          → « Final Fantasy Anthology » (FoldSeries le rattache)
func SeriesFromName(name string) string {
	title := strings.Join(strings.Fields(mentionPattern.ReplaceAllString(name, " ")), " ")
	for _, separator := range []string{" - ", ": "} {
		if before, _, found := strings.Cut(title, separator); found && strings.TrimSpace(before) != "" {
			title = before
		}
	}
	title = strings.TrimSpace(title)
	lower := strings.ToLower(title)
	for _, article := range []string{", the", ", a", ", an", ", le", ", la", ", les"} {
		if strings.HasSuffix(lower, article) {
			title = title[len(title)-len(article)+2:] + " " + title[:len(title)-len(article)]
			break
		}
	}

	words := strings.Fields(title)
	if len(words) > 1 && isSequenceNumber(words[len(words)-1]) {
		words = words[:len(words)-1]
	}

	return strings.Join(words, " ")
}

// isSequenceNumber — un numéro d'épisode : « 2 », « 2000 », « IX ».
func isSequenceNumber(word string) bool {
	if word == "" {
		return false
	}
	digits, roman := true, true
	for _, character := range word {
		digits = digits && unicode.IsDigit(character)
		roman = roman && strings.ContainsRune("IVXLC", character)
	}

	return digits || roman
}

// FoldSeries — la série rattachée à la plus courte des séries `known` dont
// elle prolonge les mots : « Final Fantasy Anthology » et « Final Fantasy
// Origins » vont avec « Final Fantasy ». `known` : les séries de la liste,
// par leur nom en minuscules. « Crash Team Racing » reste seul tant qu'aucune
// série « Crash » n'existe.
func FoldSeries(series string, known map[string]string) string {
	words := strings.Fields(series)
	for length := 1; length < len(words); length++ {
		if shorter, found := known[strings.ToLower(strings.Join(words[:length], " "))]; found {
			return shorter
		}
	}

	return series
}
