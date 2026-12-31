package api

// MON CODE PIN DE FÉDÉRATION (le porteur, 2026-12-23 : « au lieu de faire une déconnexion pour empêcher les autres
// utilisateurs du kiosque d'utiliser notre compte, on peut rajouter une sécurité de code PIN » ; puis « "My Federation
// PIN code" (Mon code PIN Fédération). Comme ça dans le titre on comprend ce que ça fait et pour qui c'est destiné »).
//
// Quatre chiffres par compte (`users.pin`), tirés au hasard la première fois qu'on les lit, et qui se changent dans
// Mon compte › Sécurité. Une connexion vers le compte (account_tokens.go) peut les exiger avant chaque partie
// (`pin_required`, choisi à « Fédérer mon compte » et changé à tout moment dans Mes fédérations) : le kernel refuse alors
// une partie sans eux, et les fait juger ici (POST /internal/federation/pin) — jamais par le kiosque, devant lequel
// n'importe qui peut être.
//
// EXIGÉ, IL SE TAPE AVANT CHAQUE LANCEMENT, SANS EXCEPTION (le porteur, 2026-12-23 : « Le code PIN FE, s'il est
// exigé, alors avant chaque lancement il faut le taper. Pas d'exception. ») : chaque lancement le fait juger ici, et un
// bon code n'ouvre aucune fenêtre pour le suivant. JAMAIS PAR CONSOLE : l'exigence vaut pour toutes celles de la
// connexion ; qui veut des consoles sans code et d'autres avec fait plusieurs comptes (« un compte @retrogaming qui
// n'exige pas de code PIN FE et un autre compte @streamex qui exigent le code PIN FE »), chacun ses consoles.
//
// Gardés TELS QUELS : les hacher ne protégerait rien (dix mille valeurs), et leur propriétaire doit pouvoir les relire.
// Ce qui les protège, c'est le frein : un essai à la fois (Server.guesses), et après cinq codes faux de suite, la
// connexion refuse tout code pendant quinze minutes — sa page le dit. Ni le code ni l'exigence ne se changent depuis une
// session ouverte par une connexion (refuseFederated) : le kiosque ne retire pas ce qui le garde.

import (
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"gameflex/credential/internal/auth"
)

const (
	// pinMaxFailures — les codes faux de suite après lesquels une connexion attend.
	pinMaxFailures = 5
	// pinWait — cette attente.
	pinWait = 15 * time.Minute
)

// pinForm — quatre chiffres, rien d'autre.
var pinForm = regexp.MustCompile(`^\d{4}$`)

var (
	// ErrPinRequired — la partie demande le code, et il n'est pas venu.
	ErrPinRequired = errors.New("pin required")
	// ErrPinRefused — ce n'est pas le code du compte.
	ErrPinRefused = errors.New("pin refused")
	// ErrNoConnection — aucune connexion de ce compte n'a cette génération : révoquée entre-temps.
	ErrNoConnection = errors.New("no such connection")
)

// PinBlockedError — trop de codes faux : la connexion attend jusqu'à Until.
type PinBlockedError struct{ Until time.Time }

func (e PinBlockedError) Error() string { return "too many wrong pins" }

// randomPin — quatre chiffres au hasard.
func randomPin() (string, error) {
	value, err := rand.Int(rand.Reader, big.NewInt(10_000))
	if err != nil {
		return "", err
	}

	return fmt.Sprintf("%04d", value.Int64()), nil
}

// accountPin — le code PIN de fédération de ce compte ; tiré et gardé la première fois (« par défaut il y a déjà 4 chiffres
// aléatoire »).
func (server *Server) accountPin(userID int64) (string, error) {
	var pin string
	if err := server.db.QueryRow(`SELECT pin FROM users WHERE id = ?`, userID).Scan(&pin); err != nil {
		return "", err
	}
	if pinForm.MatchString(pin) {
		return pin, nil
	}
	drawn, err := randomPin()
	if err != nil {
		return "", err
	}
	if _, err := server.db.Exec(`UPDATE users SET pin = ? WHERE id = ? AND pin = ?`, drawn, userID, pin); err != nil {
		return "", err
	}
	if err := server.db.QueryRow(`SELECT pin FROM users WHERE id = ?`, userID).Scan(&pin); err != nil {
		return "", err
	}

	return pin, nil
}

// handleMyPin — GET /api/v1/auth/me/pin : mon code PIN de fédération, pour le relire (la page le masque jusqu'au geste).
func (server *Server) handleMyPin(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if refuseFederated(w, principal) {
		return
	}
	pin, err := server.accountPin(principal.ID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusOK, map[string]string{"pin": pin})
}

// handleSetMyPin — PUT /api/v1/auth/me/pin {pin} : le changer, quatre chiffres. Les connexions qui attendaient après
// des codes faux reprennent : le code qu'on cherchait à deviner n'est plus le même.
func (server *Server) handleSetMyPin(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	if refuseFederated(w, principal) {
		return
	}
	var body struct {
		Pin string `json:"pin"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	pin := strings.TrimSpace(body.Pin)
	if !pinForm.MatchString(pin) {
		respondErrorCode(w, http.StatusBadRequest, "pinFourDigits", "The PIN has four digits.")
		return
	}
	if _, err := server.db.Exec(`UPDATE users SET pin = ? WHERE id = ?`, pin, principal.ID); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	_, _ = server.db.Exec(`UPDATE account_tokens SET pin_failures = 0, pin_blocked_until = NULL WHERE user_id = ?`, principal.ID)
	slog.Info("pin changed", "username", principal.Username)
	respondItem(w, http.StatusOK, map[string]string{"pin": pin})
}

// VerifyConnectionPin — UNE PARTIE LANCÉE AVEC CETTE CONNEXION peut-elle partir ? `generation` : celle de la session
// (les huit premiers caractères du jeton de la connexion). Nil si la connexion n'exige pas le code, ou si c'est le bon ;
// ErrPinRequired sans code, ErrPinRefused pour un code faux, PinBlockedError pendant l'attente, ErrNoConnection pour une
// connexion qui n'est plus là. Exporté pour le téléphone (embed).
func (server *Server) VerifyConnectionPin(username, generation, pin string) error {
	server.guesses.Lock()
	defer server.guesses.Unlock()

	var (
		tokenID, userID int64
		required        bool
		failures        int
		blocked         sql.NullString
	)
	err := server.db.QueryRow(`SELECT t.id, u.id, t.pin_required, t.pin_failures, t.pin_blocked_until
		FROM account_tokens t JOIN users u ON u.id = t.user_id WHERE u.username = ? AND substr(t.token, 1, 8) = ?`,
		username, generation).Scan(&tokenID, &userID, &required, &failures, &blocked)
	if errors.Is(err, sql.ErrNoRows) || len(generation) != 8 {
		return ErrNoConnection
	}
	if err != nil {
		return err
	}
	if !required {
		return nil
	}
	if until, dated := parseStoredTime(blocked); dated && time.Now().Before(until) {
		return PinBlockedError{Until: until}
	}
	pin = strings.TrimSpace(pin)
	if pin == "" {
		return ErrPinRequired
	}
	expected, err := server.accountPin(userID)
	if err != nil {
		return err
	}
	if pinForm.MatchString(pin) && subtle.ConstantTimeCompare([]byte(pin), []byte(expected)) == 1 {
		_, _ = server.db.Exec(`UPDATE account_tokens SET pin_failures = 0, pin_blocked_until = NULL WHERE id = ?`, tokenID)

		return nil
	}
	failures++
	if failures >= pinMaxFailures {
		until := time.Now().Add(pinWait).UTC()
		if _, err := server.db.Exec(`UPDATE account_tokens SET pin_failures = 0, pin_blocked_until = ? WHERE id = ?`,
			until.Format(time.RFC3339), tokenID); err != nil {
			return err
		}
		slog.Warn("pin blocked", "username", username, "connection", tokenID, "until", until)

		return PinBlockedError{Until: until}
	}
	if _, err := server.db.Exec(`UPDATE account_tokens SET pin_failures = ?, pin_blocked_until = NULL WHERE id = ?`, failures, tokenID); err != nil {
		return err
	}
	slog.Info("pin refused", "username", username, "connection", tokenID, "failures", failures)

	return ErrPinRefused
}

// handleVerifyPin — POST /internal/federation/pin {username, generation, pin} : le kernel, avant une partie lancée par
// une session fédérée dont la connexion exige le code (VerifyConnectionPin). 204 : elle part.
func (server *Server) handleVerifyPin(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Username   string `json:"username"`
		Generation string `json:"generation"`
		Pin        string `json:"pin"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	respondPinVerdict(w, server.VerifyConnectionPin(strings.TrimSpace(body.Username), strings.TrimSpace(body.Generation), body.Pin))
}

// respondPinVerdict — le verdict du code, tel que le kernel le repasse à la page.
func respondPinVerdict(w http.ResponseWriter, err error) {
	var blocked PinBlockedError
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.As(err, &blocked):
		w.Header().Set("Retry-After", strconv.Itoa(int(time.Until(blocked.Until).Seconds())+1))
		respondErrorCode(w, http.StatusTooManyRequests, "pinBlocked", "Too many wrong PINs. Try again later.")
	case errors.Is(err, ErrPinRequired):
		respondErrorCode(w, http.StatusForbidden, "pinRequired", "This connection asks for the PIN before a game.")
	case errors.Is(err, ErrPinRefused):
		respondErrorCode(w, http.StatusForbidden, "pinRefused", "This is not the PIN of this account.")
	case errors.Is(err, ErrNoConnection):
		respondErrorCode(w, http.StatusUnauthorized, "auth_required", "This connection is gone.")
	default:
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
	}
}
