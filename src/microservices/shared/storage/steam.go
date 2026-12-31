package storage

import (
	"os"
	"path/filepath"
	"strings"
)

// LES FICHIERS DE STEAM (chantier 98) : le manifeste d'un jeu qu'il a installé, `steamapps/appmanifest_<identifiant>.acf`,
// et ses autres fichiers KeyValues (`loginusers.vdf`). Le kernel en tire ses jeux (catalog.SteamGames), la fiche d'un jeu son
// nom, son identifiant et ses images (shared/metadata).

const steamManifestPrefix, steamManifestSuffix = "appmanifest_", ".acf"

// SteamAppID — l'identifiant du jeu dont `path` est le manifeste ; vide pour tout autre fichier.
func SteamAppID(path string) string {
	name := filepath.Base(path)
	if !strings.HasPrefix(name, steamManifestPrefix) || !strings.HasSuffix(name, steamManifestSuffix) {
		return ""
	}
	id := strings.TrimSuffix(strings.TrimPrefix(name, steamManifestPrefix), steamManifestSuffix)
	if strings.Trim(id, "0123456789") != "" {
		return ""
	}

	return id
}

// SteamManifest — les valeurs du bloc « AppState » d'un manifeste, clés en minuscules (appid, name, stateflags,
// sizeondisk…) ; les blocs qu'il contient (les dépôts installés…) sont sautés. Vide sans fichier.
func SteamManifest(path string) map[string]string {
	fields := map[string]string{}
	raw, err := os.ReadFile(path)
	if err != nil {
		return fields
	}
	tokens := KeyValuesTokens(string(raw))
	depth := 0
	for index := 0; index < len(tokens); index++ {
		switch token := tokens[index]; {
		case token == "{":
			depth++
		case token == "}":
			depth--
		case depth == 1 && index+1 < len(tokens) && tokens[index+1] != "{" && tokens[index+1] != "}":
			fields[strings.ToLower(token)] = tokens[index+1]
			index++
		}
	}

	return fields
}

// KeyValuesTokens — les chaînes (sans leurs guillemets, \" et \\ rendus) et les accolades d'un fichier KeyValues de
// Steam (ses manifestes, loginusers.vdf) ; les commentaires « // » sont sautés.
func KeyValuesTokens(text string) []string {
	tokens := []string{}
	for index := 0; index < len(text); index++ {
		switch character := text[index]; {
		case character == '{' || character == '}':
			tokens = append(tokens, string(character))
		case character == '/' && index+1 < len(text) && text[index+1] == '/':
			for index < len(text) && text[index] != '\n' {
				index++
			}
		case character == '"':
			var value strings.Builder
			for index++; index < len(text) && text[index] != '"'; index++ {
				if text[index] == '\\' && index+1 < len(text) {
					index++
				}
				value.WriteByte(text[index])
			}
			tokens = append(tokens, value.String())
		}
	}

	return tokens
}
