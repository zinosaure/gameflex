package catalog

import (
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// LES JEUX STEAM (chantier 98, S3) : ceux que Steam a installés dans son dossier, un par manifeste. Steam écrit, pour
// chaque jeu, steamapps/appmanifest_<identifiant>.acf : son nom, son état, sa taille. Ils se jouent ici et depuis un
// serveur ami (le porteur, 2026-12-06 : « en Fédération on doit pouvoir y jouer »), et ne se téléchargent jamais : ils
// sont au compte Steam du serveur, et c'est Steam qui les installe.
//
// Le manifeste est le jeu : la référence d'un jeu Steam est celle de son manifeste (storage.RomID("steam",
// "appmanifest_<identifiant>.acf")), et streamex le reçoit pour le lancer (run-steam.sh en tire l'identifiant).

// steamFullyInstalled — le bit de StateFlags qui dit un jeu entièrement installé (StateFullyInstalled de Steam) ; un
// jeu en cours de téléchargement ne l'a pas encore.
const steamFullyInstalled = 4

// SteamLibrary — le dossier des manifestes sous le dossier de Steam `home` (installs/steam sur le serveur) : là où
// le lanceur de Debian installe Steam (~/.steam/debian-installation, run-steam.sh).
func SteamLibrary(home string) string {
	return filepath.Join(home, ".steam", "debian-installation", "steamapps")
}

// Steam — le catalogue des jeux Steam installés sous le dossier que rend `library` (SteamLibrary), relu à chaque usage :
// il suit l'emplacement de Steam (chantier 99). Un jeu s'y trouve par son nom, sa référence ou l'identifiant court de
// son manifeste, comme un jeu d'une autre console.
func Steam(library func() string) *Catalog {
	return &Catalog{console: "steam", locate: library, scan: scanSteam}
}

// SteamGame — un jeu Steam installé, lu dans son manifeste : le jeu du catalogue (RelPath : le nom du manifeste), et
// la place qu'il prend sur le disque.
type SteamGame struct {
	Game
	SizeBytes int64
	// InstallDir — son dossier sous steamapps/common/.
	InstallDir string
}

// SteamGames — les jeux Steam entièrement installés sous `library`, par ordre de nom ; aucun sans dossier. Les outils
// de Steam (steamTool) n'en sont pas.
func SteamGames(library string) []SteamGame {
	manifests, err := filepath.Glob(filepath.Join(library, "appmanifest_*.acf"))
	if err != nil {
		return nil
	}
	games := []SteamGame{}
	for _, path := range manifests {
		fields := steamManifest(path)
		name := strings.TrimSpace(fields["name"])
		flags, _ := strconv.Atoi(fields["stateflags"])
		if name == "" || flags&steamFullyInstalled == 0 || steamTool(name) {
			continue
		}
		size, _ := strconv.ParseInt(fields["sizeondisk"], 10, 64)
		file := filepath.Base(path)
		games = append(games, SteamGame{
			Game:       Game{ID: shortID(file), Title: name, Folder: strings.TrimSuffix(file, filepath.Ext(file)), RelPath: file},
			SizeBytes:  size,
			InstallDir: strings.TrimSpace(fields["installdir"]),
		})
	}
	sort.Slice(games, func(i, j int) bool { return strings.ToLower(games[i].Title) < strings.ToLower(games[j].Title) })

	return games
}

func scanSteam(_, library string) []Game {
	games := []Game{}
	for _, game := range SteamGames(library) {
		games = append(games, game.Game)
	}

	return games
}

// steamTool — un outil que Steam installe comme un jeu, avec son manifeste, pour faire tourner les autres : Proton,
// ses environnements (« Steam Linux Runtime »), les bibliothèques communes. Il n'a rien à montrer seul.
func steamTool(name string) bool {
	return strings.HasPrefix(name, "Proton ") || strings.HasPrefix(name, "Steam Linux Runtime") || name == "Steamworks Common Redistributables"
}

// steamManifest — les valeurs du bloc « AppState » d'un manifeste, clés en minuscules (appid, name, stateflags,
// sizeondisk…) ; les blocs qu'il contient (les dépôts installés…) sont sautés. Vide sans fichier.
func steamManifest(path string) map[string]string {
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
