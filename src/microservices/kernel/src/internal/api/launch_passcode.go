package api

// LE CODE DE CONNEXION D'UNE CONSOLE PROTÉGÉE (`#1071` ; le porteur, 2026-12-28 : « Normalement on devrait avoir l'écran
// code pin car la PS5 est protégée par un code pin »).
//
// La poignée de main l'annonce (`passcode`) : la console est là, et ne jouera pas sans ses quatre chiffres. Le kernel les
// demande à la page qui lance, sur la commande même (facade.Questions), les donne à la partie
// (`/internal/remoteplay/passcode`, avec le secret de cette session), et repose la question tant que la console les refuse.
// Le lancement finit ensuite comme les autres.
//
// ILS NE SE GARDENT NULLE PART : ni ici, ni dans un journal, ni dans la base. Chaque partie les redemande, comme la console.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	sharedauth "gameflex/auth"
	"gameflex/facade"
)

const (
	// consolePasscodePatience — le temps de taper le code, ou d'aller le chercher. La page partie, on n'attend pas.
	consolePasscodePatience = 3 * time.Minute
	// consolePasscodeAnswer — l'avis de la console, que la partie attend une quinzaine de secondes (session.EnterPasscode).
	consolePasscodeAnswer = 25 * time.Second
)

// enterConsolePasscode demande le code à la page et le donne à la partie, jusqu'à ce que la console l'accepte. `exited` :
// le conteneur est sorti, la console a raccroché ; il n'y a plus rien à demander.
func (server *Server) enterConsolePasscode(ctx context.Context, launchID, sessionID string, port int, exited <-chan struct{}) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() {
		select {
		case <-exited:
			cancel()
		case <-ctx.Done():
		}
	}()

	for refused := false; ; refused = true {
		typed, err := server.questions.Ask(ctx, launchID, facade.Question{Name: "console.passcode", Refused: refused}, consolePasscodePatience)
		if err != nil {
			return err
		}
		accepted, err := server.giveConsolePasscode(ctx, sessionID, port, typed)
		if err != nil {
			return err
		}
		slog.Info("console passcode judged", "session_id", sessionID, "accepted", accepted)
		if accepted {
			return nil
		}
	}
}

// giveConsolePasscode donne le code à la partie, qui tient la connexion de la console ; vrai : elle l'a accepté.
func (server *Server) giveConsolePasscode(ctx context.Context, sessionID string, port int, passcode string) (bool, error) {
	body, err := json.Marshal(map[string]string{"passcode": passcode})
	if err != nil {
		return false, fmt.Errorf("encode the console passcode: %w", err)
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost,
		fmt.Sprintf("http://%s:%d/internal/remoteplay/passcode", server.config.PublicHost, port), bytes.NewReader(body))
	if err != nil {
		return false, fmt.Errorf("build the console passcode request: %w", err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Internal-Secret", sharedauth.SessionSecret(server.config.InternalSecret, sessionID))
	response, err := (&http.Client{Timeout: consolePasscodeAnswer}).Do(request)
	if err != nil {
		return false, fmt.Errorf("give the console its passcode: %w", err)
	}
	defer response.Body.Close()

	var answer struct {
		ErrorMessage string `json:"errorMessage"`
		Data         struct {
			Status string `json:"status"`
		} `json:"data"`
	}
	_ = json.NewDecoder(response.Body).Decode(&answer)
	if response.StatusCode != http.StatusOK {
		return false, fmt.Errorf("give the console its passcode: %d %s", response.StatusCode, answer.ErrorMessage)
	}

	return answer.Data.Status == "connected", nil
}

// remoteplayRefusal — le statut et le code d'un lancement Remote Play qui n'aboutit pas. Un code que personne n'a tapé
// n'est pas une panne : rien n'a cassé, et la page ne propose pas de le signaler (launch_progress.go, settle).
func remoteplayRefusal(err error) (status int, code string) {
	if errors.Is(err, facade.ErrNoAnswer) {
		return http.StatusForbidden, "rp_passcode_required"
	}

	return http.StatusBadGateway, "rp_failed"
}
