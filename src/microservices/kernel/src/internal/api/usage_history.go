package api

// L'HISTORIQUE DES PARTIES, FERMÉ PAR LE KERNEL (chantier 109, `#989`) : la page qui joue ouvre sa ligne au début du
// flux et la ferme en partant (le service des comptes, usage.go). Une page tuée (un onglet fermé net, un téléphone qui
// coupe l'application) ne la ferme pas : sa partie compterait jusqu'à maintenant, pour toujours. Le kernel, qui sait
// quand une partie finit, ferme les lignes encore ouvertes de sa session ; à son démarrage, celles de toutes les
// parties qui ne tournent plus (un kernel arrêté pendant une partie n'a rien pu fermer).

import (
	"io"
	"log/slog"
	"net/http"
	"time"
)

// closeSessionHistory — la partie `sessionID` a quitté la liste : ses lignes encore ouvertes se ferment.
func (server *Server) closeSessionHistory(sessionID string) {
	go server.closeHistory(map[string]any{"session_id": sessionID}, 1)
}

// closeStoppedHistory — au démarrage, une fois les parties retrouvées : toutes les autres lignes ouvertes se ferment.
// Le service des comptes démarre avec le kernel : il a une minute pour répondre.
func (server *Server) closeStoppedHistory() {
	running := []string{}
	for _, session := range server.pool.List() {
		running = append(running, session.ID)
	}
	server.closeHistory(map[string]any{"running": running}, 12)
}

func (server *Server) closeHistory(body map[string]any, attempts int) {
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return
	}
	for attempt := 1; attempt <= attempts; attempt++ {
		response, err := server.identityPost("/internal/history/close", body)
		if err == nil {
			io.Copy(io.Discard, response.Body)
			response.Body.Close()
			if response.StatusCode == http.StatusOK {
				return
			}
			err = errStatus(response.StatusCode)
		}
		if attempt == attempts {
			slog.Warn("l'historique des parties ne se ferme pas", "error", err)
			return
		}
		time.Sleep(5 * time.Second)
	}
}

// errStatus — une réponse refusée, comme une erreur.
type errStatus int

func (status errStatus) Error() string {
	return http.StatusText(int(status))
}
