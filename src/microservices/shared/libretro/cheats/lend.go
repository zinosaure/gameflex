package cheats

// LES CODES D'UN JEU, PRÊTÉS ET EMPRUNTÉS PAR LA FÉDÉRATION (`#884`, `#902` ; le porteur, 2026-12-09 : « il faut aussi
// rajouter dans la section "Base de codes libretro" qui en passant devient "Télécharger". Les liens pour télécharger
// depuis les fédérations. Tu auras donc, télécharger depuis Libreto, télécharger depuis (nom de la fédération) » et « ce
// qui fait que les codes de triches doit pouvoir être partagé par federation aussi »). Les deux bouts, que les deux
// kernels partagent :
//
// LE PAIR PRÊTE TOUS LES CODES DU JEU (sa réponse : « Tous ses codes ») — la liste fusionnée de son dossier, la base de
// libretro et les codes de ses comptes, chacun une fois (Lent) —, par le `gameId` du jeu : le même jeu porte le même
// sur toutes les machines (metadata.GameKey), et le dossier des codes en porte le nom. Rien d'autre ne sort : ni de quel
// fichier vient un code (le nom de ses comptes), ni ce qu'un compte a allumé.
//
// LE KERNEL QUI TÉLÉCHARGE (Borrow) range la liste dans le dossier du jeu, `server-<id>.txt` (ServerFile, l'identifiant du
// serveur dans son registre), remplacé entier comme `libretro.txt` : c'est une copie, le jeu garde ses codes quand le
// pair s'éteint. Chaque code repasse par Code (une ligne, 255 octets au plus) ; un code mal formé est sauté, comme une
// ligne mal formée d'un fichier. Un compte ne prend jamais ce nom (OwnFile).

import (
	"context"
	"regexp"
	"strconv"
	"strings"
)

// Lender — la route des codes d'un serveur fédéré (remote.Server) : `into` reçoit sa liste. Un refus de notre jeton se
// lit fs.ErrPermission ; une route absente (une version plus ancienne), fs.ErrNotExist ; le reste, un pair qui ne répond
// pas.
type Lender interface {
	GameCheats(ctx context.Context, consoleID, gameKey string, into any) error
}

// serverFilePattern — le fichier des codes téléchargés d'un serveur fédéré.
var serverFilePattern = regexp.MustCompile(`(?i)^server-[0-9]+\.txt$`)

// ServerFile — le fichier des codes téléchargés du serveur `id` de mon registre.
func ServerFile(id int64) string {
	return "server-" + strconv.FormatInt(id, 10) + ".txt"
}

// IsServerFile — ce nom est-il celui des codes d'un serveur fédéré ?
func IsServerFile(name string) bool {
	return serverFilePattern.MatchString(name)
}

// gameKeyPattern — un `gameId` venu d'un pair : un seul élément de chemin, des lettres, des chiffres, « . », « _ » et
// « - » (`crc-…`, un identifiant de titre, une référence).
var gameKeyPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)

// ValidGameKey — ce `gameId` désigne-t-il bien un dossier de jeu, et rien au-dessus ?
func ValidGameKey(key string) bool {
	return gameKeyPattern.MatchString(key) && !strings.Contains(key, "..")
}

// Lent — la liste que le pair prête pour le dossier `dir` : chaque code et son nom, une fois, sans son fichier ni son
// état. Un dossier absent prête une liste vide ; un fichier illisible est sauté, l'erreur rendue avec le reste.
func Lent(dir string) ([]Cheat, error) {
	list, err := ReadFolder(dir)
	lent := make([]Cheat, 0, len(list))
	for _, cheat := range list {
		lent = append(lent, Cheat{Code: cheat.Code, Description: cheat.Description})
	}

	return lent, err
}

// Borrow — les codes du jeu `gameKey` chez un pair, vérifiés : chaque code repasse par Code, un code mal formé ou déjà
// lu est sauté. Vide quand le pair n'en a pas.
func Borrow(ctx context.Context, lender Lender, consoleID, gameKey string) ([]Cheat, error) {
	var lent []Cheat
	if err := lender.GameCheats(ctx, consoleID, gameKey, &lent); err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	var list []Cheat
	for _, cheat := range lent {
		code, err := Code(cheat.Code)
		if err != nil || seen[code] {
			continue
		}
		seen[code] = true
		list = append(list, Cheat{Code: code, Description: oneLine(cheat.Description)})
	}

	return list, nil
}
