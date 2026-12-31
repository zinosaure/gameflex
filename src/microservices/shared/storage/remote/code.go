package remote

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// LE CODE D'UN SERVEUR FÉDÉRÉ (chantier 107 ; le porteur, 2026-12-16 : « dans la base de données, chaque serveur fédéré
// rajouté aura un code hexadécimal […] qui se crée depuis le lien ») : six caractères hexadécimaux, l'adresse de ses
// pages (`/<code>/…`, la page edge). Tirés d'un hachage du lien sans ses barres de fin : le même ami a le même code sur
// chaque appareil qui l'ajoute, et une adresse copiée de l'un vaut sur l'autre. Deux liens qui tomberaient sur le même
// code : le second prend les six caractères suivants du hachage, puis les suivants. Le service des comptes le range
// avec le serveur (federation_servers.code) ; le kernel le calcule pour un serveur relayé, qui n'a pas de ligne.
const CodeLength = 6

// Code rend le code du lien, le premier que `taken` ne connaît pas encore (`taken` nil : le premier).
func Code(link string, taken func(code string) bool) string {
	sum := sha256.Sum256([]byte(strings.TrimRight(strings.TrimSpace(link), "/")))
	digest := hex.EncodeToString(sum[:])
	for start := 0; start+CodeLength <= len(digest); start += CodeLength {
		if code := digest[start : start+CodeLength]; taken == nil || !taken(code) {
			return code
		}
	}

	return digest[:CodeLength]
}

// AccountCode — LE CODE D'UN COMPTE FÉDÉRÉ (le porteur, 2026-12-23 : « un seul serveur peut servir plusieurs comptes en
// FE ») : chaque compte d'un même serveur est une entrée, avec ses pages — son code se tire du lien ET du nom du compte
// (en minuscules, comme il se compare), pour que deux comptes du même serveur n'aient jamais la même adresse. Sans compte
// (un jumelage, un serveur relayé), le code du lien.
func AccountCode(link, account string, taken func(code string) bool) string {
	account = strings.ToLower(strings.TrimSpace(account))
	if account == "" {
		return Code(link, taken)
	}

	return Code(strings.TrimRight(strings.TrimSpace(link), "/")+"#"+account, taken)
}
