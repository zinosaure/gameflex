package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"gameflex/consoles"
	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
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
	tokens := catalog.KeyValuesTokens(string(raw))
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
	running := map[string]string{}
	for range server.manager.Subscribe() {
		current := map[string]string{}
		for _, session := range server.manager.List() {
			if consoles.HasInstalls(session.Console) {
				current[session.SessionID] = session.Console
			}
		}
		ended := map[string]bool{}
		for sessionID, consoleID := range running {
			if _, goesOn := current[sessionID]; !goesOn {
				ended[consoleID] = true
			}
		}
		running = current
		for consoleID := range ended {
			server.refreshConsoleRoms(consoleID)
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
