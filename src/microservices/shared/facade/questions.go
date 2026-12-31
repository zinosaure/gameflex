package facade

// CE QU'UN LANCEMENT DEMANDE À LA PAGE PENDANT QU'IL TOURNE (`#1071`).
//
// Un lancement se jouait d'une traite : la page commandait, puis n'avait plus rien à dire. Une console Remote Play protégée
// par un code de connexion le demande PENDANT le lancement, sur une connexion qu'on ne referme pas pour recommencer avec le
// code (elle refuse une poignée de main trop proche de la précédente). Le lancement pose donc sa question sur l'`id` de sa
// commande, comme une étape, et attend :
//
//	kernel → page   {type:"progress", id, launchId, data:{type:"question", question:"console.passcode", refused?}}
//	page → kernel   {type:"launch.answer", id, data:{launchId, answer}}
//
// Une réponse VIDE abandonne ; une page partie aussi (l'onglet fermé, le réseau coupé). Seul le compte qui a commandé
// répond. Une page d'avant ne connaît pas la question et n'y répond pas : le lancement finit par le dire (ErrUnanswered).
//
// Les deux kernels y branchent la même chose, comme les téléchargements (downloads.go) : le nom de la question, ce qu'ils en
// font.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"
)

var (
	// ErrNoAnswer — aucune réponse n'est venue de la page, quelle que soit la raison (les trois d'après). Rien n'a cassé.
	ErrNoAnswer = errors.New("the question got no answer")
	// ErrNobodyToAsk — ce lancement ne vient pas d'une page, ou elle est déjà partie.
	ErrNobodyToAsk = fmt.Errorf("%w: no page to ask", ErrNoAnswer)
	// ErrAbandoned — la page a renoncé : une réponse vide, ou une connexion fermée.
	ErrAbandoned = fmt.Errorf("%w: the page gave up", ErrNoAnswer)
	// ErrUnanswered — la page est là, et n'a pas répondu à temps.
	ErrUnanswered = fmt.Errorf("%w: the page took too long", ErrNoAnswer)
)

// Question — ce que la page reçoit. Son nom est un identifiant stable, qu'elle traduit : un kernel ne connaît pas la langue
// de celui qui regarde.
type Question struct {
	Type string `json:"type"` // « question », pour qu'elle ne la prenne pas pour une étape
	Name string `json:"question"`
	// Refused — la réponse d'avant ne convenait pas : la question se repose.
	Refused bool `json:"refused,omitempty"`
}

// Questions — les lancements qui peuvent en poser. Zéro-valeur utilisable.
type Questions struct {
	mu    sync.Mutex
	rooms map[string]*questionRoom
}

type questionRoom struct {
	conn      *Conn
	commandID string
	// waiting — où déposer la réponse ; nil tant que rien n'est demandé.
	waiting chan string
}

// Open — le lancement `launchID`, commandé par `request` sur cette connexion, pourra poser ses questions jusqu'à ce que la
// fonction rendue soit appelée.
func (questions *Questions) Open(conn *Conn, request Request, launchID string) (closeRoom func()) {
	questions.mu.Lock()
	defer questions.mu.Unlock()
	if questions.rooms == nil {
		questions.rooms = map[string]*questionRoom{}
	}
	questions.rooms[launchID] = &questionRoom{conn: conn, commandID: request.ID}

	return func() {
		questions.mu.Lock()
		defer questions.mu.Unlock()
		delete(questions.rooms, launchID)
	}
}

// Ask pose la question à la page qui a commandé ce lancement, et attend sa réponse, `patience` au plus. `ctx` : ce qui rend
// la question sans objet (la console a raccroché) ; son erreur est alors rendue.
func (questions *Questions) Ask(ctx context.Context, launchID string, question Question, patience time.Duration) (string, error) {
	answers := make(chan string, 1)
	questions.mu.Lock()
	room := questions.rooms[launchID]
	if room != nil {
		room.waiting = answers
	}
	questions.mu.Unlock()
	if room == nil || room.conn.ctx.Err() != nil {
		return "", ErrNobodyToAsk
	}
	defer func() {
		questions.mu.Lock()
		defer questions.mu.Unlock()
		if room.waiting == answers {
			room.waiting = nil
		}
	}()

	question.Type = "question"
	room.conn.Send(Push{Type: "progress", ID: room.commandID, LaunchID: launchID, Data: question})

	deadline := time.NewTimer(patience)
	defer deadline.Stop()
	select {
	case answer := <-answers:
		if answer == "" {
			return "", ErrAbandoned
		}

		return answer, nil
	case <-room.conn.ctx.Done():
		return "", ErrAbandoned
	case <-ctx.Done():
		return "", ctx.Err()
	case <-deadline.C:
		return "", ErrUnanswered
	}
}

// Answer dépose la réponse de ce compte ; faux quand ce lancement ne lui demande rien.
func (questions *Questions) Answer(launchID, username, answer string) bool {
	questions.mu.Lock()
	defer questions.mu.Unlock()
	room := questions.rooms[launchID]
	if room == nil || room.waiting == nil || room.conn.username != username {
		return false
	}
	room.waiting <- answer // une place, et une seule réponse par question
	room.waiting = nil

	return true
}

// AnswerCommand — `{type:"launch.answer", id, data:{launchId, answer}}`, la commande que les deux kernels branchent telle
// quelle.
func (questions *Questions) AnswerCommand(conn *Conn, request Request) {
	var given struct {
		LaunchID string `json:"launchId"`
		Answer   string `json:"answer"`
	}
	if json.Unmarshal(request.Data, &given) != nil || given.LaunchID == "" {
		conn.Reply(request.ID, http.StatusBadRequest, ErrorBody("bad_request", "missing launch id"))

		return
	}
	if !questions.Answer(given.LaunchID, conn.username, given.Answer) {
		conn.Reply(request.ID, http.StatusNotFound, ErrorBody("not_found", "this launch asks you nothing"))

		return
	}
	conn.Reply(request.ID, http.StatusOK, OKBody(nil))
}
