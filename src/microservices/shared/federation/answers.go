package federation

import (
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"
)

// Refusal — UN REFUS QU'UN HOST REND TEL QUEL : son statut, son code (que la page traduit une fois,
// `kernelErrors.<code>` ou `common.errorCodes.<code>`), son message (en anglais, pour les journaux seulement). Le
// service des comptes refuse un compte suspendu, un code d'appairage échu, trop d'échecs… : le module ne les connaît
// pas, il les écrit.
type Refusal struct {
	Status  int
	Code    string
	Message string
	// RetryAfter — l'en-tête `Retry-After` d'un refus pour trop d'échecs (429).
	RetryAfter string
}

func (refusal *Refusal) Error() string {
	return refusal.Code + ": " + refusal.Message
}

// writeJSON — une réponse, dans l'enveloppe de tous les kernels : `{"success": true, "data": …}`.
func writeJSON(w http.ResponseWriter, data any) {
	writeStatus(w, http.StatusOK, data)
}

// writeStatus — la même, sous un autre statut (201 pour ce qui vient d'être rangé).
func writeStatus(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": data})
}

// stillThere — le pas des espaces de patiently ; une variable, pour que les tests le raccourcissent.
var stillThere = 10 * time.Second

// patiently — UNE RÉPONSE QUI SE CALCULE EN MINUTES (le manifeste d'un jeu de milliers de dossiers sur un partage, l'empreinte
// d'un gros fichier à relire) garde sa connexion vivante : une espace toutes les dix secondes, qu'un JSON ignore. Un
// intermédiaire coupe une réponse muette au bout d'une minute, et celui qui copie aussi (remote, `quiet`) ; nginx la
// retiendrait dans ses tampons sans `X-Accel-Buffering`. Une fois la première partie, le 200 est dit : un échec se lit alors
// dans l'enveloppe.
func patiently(w http.ResponseWriter, compute func() (any, error), refused func(http.ResponseWriter, error)) {
	var turn sync.Mutex
	started, over := false, make(chan struct{})
	ticks := time.NewTicker(stillThere)
	defer ticks.Stop()
	go func() {
		for {
			select {
			case <-over:
				return
			case <-ticks.C:
			}
			turn.Lock()
			select {
			case <-over:
			default:
				if !started {
					w.Header().Set("Content-Type", "application/json")
					w.Header().Set("X-Accel-Buffering", "no")
					started = true
				}
				_, _ = w.Write([]byte(" "))
				_ = http.NewResponseController(w).Flush()
			}
			turn.Unlock()
		}
	}()
	data, err := func() (any, error) {
		defer func() {
			turn.Lock()
			close(over)
			turn.Unlock()
		}()

		return compute()
	}()
	answer := w
	if started {
		answer = &spoken{ResponseWriter: w}
	}
	if err != nil {
		refused(answer, err)

		return
	}
	writeJSON(answer, data)
}

// spoken — une réponse dont le statut est déjà parti : le corps seul la suit.
type spoken struct{ http.ResponseWriter }

func (*spoken) WriteHeader(int) {}

// refuse — un refus : son statut, son code, son message, dans l'enveloppe de tous les kernels.
func refuse(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "errorCode": code, "errorMessage": message})
}

// failed — l'échec d'un geste du Host : son refus tel quel (Refusal), le jeton refusé (ErrRefused, en `refused`), ou
// une panne du service des comptes (503 `identity_unavailable`, avec ce que le geste tentait).
func failed(w http.ResponseWriter, err error, refused func(), attempt string) {
	var refusal *Refusal
	switch {
	case errors.As(err, &refusal):
		if refusal.RetryAfter != "" {
			w.Header().Set("Retry-After", refusal.RetryAfter)
		}
		refuse(w, refusal.Status, refusal.Code, refusal.Message)
	case errors.Is(err, ErrRefused):
		refused()
	default:
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", attempt+": "+err.Error())
	}
}
