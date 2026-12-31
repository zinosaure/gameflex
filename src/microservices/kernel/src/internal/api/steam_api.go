package api

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"gameflex/consoles"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/manager"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage"
)

// LE COMPTE STEAM DU SERVEUR (chantier 98), pour Réglages › PC › Steam : le nom public du compte que Steam garde connecté,
// ou rien. GameFlex ne voit jamais l'identifiant ni le mot de passe : on se connecte dans Steam même, au cours d'une
// partie sans jeu (le QR code de l'application Steam, ou l'identifiant tapé dans Steam). Steam garde ensuite le compte
// dans config/loginusers.vdf de son dossier ; seul son nom public (PersonaName) en sort, pas le nom de connexion
// (AccountName), qui est la moitié de l'identifiant.
func (server *Server) handleSteam(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"account": steamAccount(steamLoginUsers(server.steamRoot())), "configured": config.SteamConfigured(), "disk": config.SteamOn(),
	})
}

// steamLoginUsers — le fichier où Steam garde les comptes connectés, sous la racine `storageRoot`. Le lanceur de Debian
// installe Steam dans ~/.steam/debian-installation (run-steam.sh).
func steamLoginUsers(storageRoot string) string {
	return filepath.Join(docker.SteamHome(storageRoot), ".steam", "debian-installation", "config", "loginusers.vdf")
}

// SE DÉCONNECTER DE STEAM (chantier 98, `#831` ; le porteur, 2026-12-10 : « Pour Steam tu peux le coder ») —
// POST /api/v1/steam/sign-out. Steam garde la connexion à trois endroits de son dossier, et les trois s'effacent :
//   - le jeton (`ConnectCache` de debian-installation/local.vdf), sans lequel Steam ne se reconnecte pas seul ;
//   - la connexion automatique (`AutoLoginUser` de registry.vdf), le compte que Steam ouvre au démarrage ;
//   - les comptes connus (config/loginusers.vdf), d'où la page tire le nom du compte.
//
// Refusé pendant une partie Steam : Steam réécrit ces fichiers en s'arrêtant, et le compte reviendrait.
func (server *Server) handleSteamSignOut(w http.ResponseWriter, r *http.Request) {
	for _, session := range server.manager.List() {
		if session.Console == "steam" {
			writeErrorCode(w, http.StatusConflict, "steam_running", "Steam is running: quit its game first")

			return
		}
	}
	if err := steamSignOut(server.steamRoot()); err != nil {
		writeErrorCode(w, http.StatusInternalServerError, "sign_out_failed", err.Error())

		return
	}
	server.handleSteam(w, r)
}

// steamSignOut — les trois effacements, sous la racine `storageRoot` ; un fichier absent n'a rien à effacer.
func steamSignOut(storageRoot string) error {
	base := filepath.Join(docker.SteamHome(storageRoot), ".steam")
	if err := rewriteSteamFile(filepath.Join(base, "debian-installation", "local.vdf"), func(text string) string {
		return emptyKeyValuesBlock(text, "ConnectCache")
	}); err != nil {
		return err
	}
	if err := rewriteSteamFile(filepath.Join(base, "registry.vdf"), func(text string) string {
		return blankKeyValuesValue(text, "AutoLoginUser")
	}); err != nil {
		return err
	}
	if err := os.Remove(steamLoginUsers(storageRoot)); err != nil && !os.IsNotExist(err) {
		return err
	}

	return nil
}

// rewriteSteamFile — le fichier relu, changé par `change`, réécrit en place (son propriétaire et ses droits gardés :
// Steam l'écrit sous l'utilisateur de la partie).
func rewriteSteamFile(path string, change func(string) string) error {
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if next := change(string(raw)); next != string(raw) {
		return os.WriteFile(path, []byte(next), 0o644)
	}

	return nil
}

// keyValuesNext — la position du prochain élément d'un fichier de Steam (KeyValues) à partir de `from` : une chaîne
// entre guillemets (`end` juste après le guillemet fermant), ou une accolade ; -1 à la fin. Les commentaires « // »
// sont sautés, comme storage.KeyValuesTokens.
func keyValuesNext(text string, from int) (start, end int) {
	for index := from; index < len(text); index++ {
		switch character := text[index]; {
		case character == '{' || character == '}':
			return index, index + 1
		case character == '/' && index+1 < len(text) && text[index+1] == '/':
			for index < len(text) && text[index] != '\n' {
				index++
			}
		case character == '"':
			for end = index + 1; end < len(text) && text[end] != '"'; end++ {
				if text[end] == '\\' {
					end++
				}
			}

			return index, min(end+1, len(text))
		}
	}

	return -1, -1
}

// keyValuesKey — la fin de la clé `key` (sans égard à la casse), et la position de ce qui la suit ; -1 sans elle.
func keyValuesKey(text, key string) (keyStart, valueStart, valueEnd int) {
	for start, end := keyValuesNext(text, 0); start >= 0; start, end = keyValuesNext(text, end) {
		if text[start] != '"' || !strings.EqualFold(text[start+1:end-1], key) {
			continue
		}
		valueStart, valueEnd = keyValuesNext(text, end)

		return start, valueStart, valueEnd
	}

	return -1, -1, -1
}

// emptyKeyValuesBlock — le bloc de la clé `key` vidé (`"ConnectCache" { }`) ; le texte tel quel sans lui.
func emptyKeyValuesBlock(text, key string) string {
	keyStart, open, _ := keyValuesKey(text, key)
	if keyStart < 0 || open < 0 || text[open] != '{' {
		return text
	}
	depth := 0
	for start, end := open, open+1; start >= 0; start, end = keyValuesNext(text, end) {
		switch text[start] {
		case '{':
			depth++
		case '}':
			depth--
		}
		if depth == 0 {
			indent := text[strings.LastIndexByte(text[:keyStart], '\n')+1 : keyStart]

			return text[:open] + "{\n" + indent + "}" + text[end:]
		}
	}

	return text
}

// blankKeyValuesValue — la valeur de la clé `key` vidée (`"AutoLoginUser" ""`) ; le texte tel quel sans elle.
func blankKeyValuesValue(text, key string) string {
	keyStart, start, end := keyValuesKey(text, key)
	if keyStart < 0 || start < 0 || text[start] != '"' {
		return text
	}

	return text[:start] + `""` + text[end:]
}

// steamAccount — le nom public du compte le plus récent de loginusers.vdf (« MostRecent » à 1, sinon le premier) ; vide
// sans fichier ou sans compte.
//
// Le format est celui des fichiers de Steam (KeyValues) : des chaînes entre guillemets, et des accolades autour d'un
// bloc. "users" { "<identifiant Steam>" { "AccountName" "…" "PersonaName" "…" "MostRecent" "1" … } }.
func steamAccount(path string) string {
	raw, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	tokens := storage.KeyValuesTokens(string(raw))
	var (
		first, recent string
		depth         int
		persona       string
		mostRecent    bool
	)
	for index := 0; index < len(tokens); index++ {
		switch token := tokens[index]; {
		case token == "{":
			depth++
		case token == "}":
			// La fin du bloc d'un compte.
			if depth == 2 {
				if first == "" {
					first = persona
				}
				if mostRecent && recent == "" {
					recent = persona
				}
				persona, mostRecent = "", false
			}
			depth--
		case depth == 2 && index+1 < len(tokens) && tokens[index+1] != "{":
			value := tokens[index+1]
			index++
			switch strings.ToLower(token) {
			case "personaname":
				persona = value
			case "mostrecent":
				mostRecent = value == "1"
			}
		}
	}
	if recent != "" {
		return recent
	}

	return first
}

// followInstallSessions — LES JEUX STEAM ET PC CHANGENT PENDANT LEURS PARTIES (chantiers 98, 99) : on installe un jeu
// dans Steam, on en désinstalle un ; l'installateur d'un jeu PC laisse un jeu installé, qui quitte alors Réglages ›
// PC › Jeux à installer pour la bibliothèque. À la fin de chaque partie d'une de ces consoles, sa section des jeux
// du listing se refait : la bibliothèque, et celle d'un serveur ami, les voient tels que la partie les a laissés.
// « Tout relire » (Réglages) fait de même.
func (server *Server) followInstallSessions() {
	running := map[string]manager.Session{}
	for range server.manager.Subscribe() {
		current := map[string]manager.Session{}
		for _, session := range server.manager.List() {
			if consoles.HasInstalls(session.Console) {
				current[session.SessionID] = session
			}
		}
		ended := map[string]bool{}
		for sessionID, session := range running {
			if _, goesOn := current[sessionID]; !goesOn {
				ended[session.Console] = true
				server.weighInstalled(session.Reference)
			}
		}
		running = current
		for consoleID := range ended {
			server.refreshConsoleRoms(consoleID)
		}
	}
}

// weighInstalled — les installations du jeu PC de cette référence ont pu grossir (un installateur, une mise à jour, une
// partie) : ce qu'elles pèsent se remesure.
func (server *Server) weighInstalled(reference string) {
	for _, place := range server.pcPlaces(context.Background()) {
		for _, installation := range docker.PCInstallations(place) {
			if installation.Reference() == reference {
				retro_files.Sizes.Again(installation.Dir())
			}
		}
	}
}

// refuseStoreDownload — UN JEU STEAM NE SE TÉLÉCHARGE PAS (chantier 98, S3 ; le porteur, 2026-12-06 : « Je suis
// d'accord avec le fait de ne pas partager les jeux à télécharger ») : il est au compte Steam du serveur, et se joue
// chez lui, ici ou depuis un serveur ami. Le refus est écrit, et vrai : la console est une boutique.
func refuseStoreDownload(w http.ResponseWriter, consoleID string) bool {
	if !consoles.IsStore(consoleID) {
		return false
	}
	writeErrorCode(w, http.StatusForbidden, "not_downloadable", consoles.NameOf(consoleID)+" games play on their server and are never downloaded")

	return true
}
