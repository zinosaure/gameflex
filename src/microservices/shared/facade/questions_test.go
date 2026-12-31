package facade

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"
)

// asking — un kernel dont la commande `launch` demande le code d'une console jusqu'à recevoir « 4821 », et répond ce qu'il en
// est.
func asking(patience time.Duration, ctx context.Context, outcome chan<- error) (*Questions, Router) {
	questions := &Questions{}

	return questions, Router{Commands: map[string]func(*Conn, Request){
		"launch.answer": questions.AnswerCommand,
		"launch": func(conn *Conn, request Request) {
			defer questions.Open(conn, request, "lancement")()
			for refused := false; ; refused = true {
				answer, err := questions.Ask(ctx, "lancement", Question{Name: "console.passcode", Refused: refused}, patience)
				if err != nil || answer == "4821" {
					outcome <- err
					conn.Reply(request.ID, http.StatusOK, OKBody(map[string]string{"answer": answer}))

					return
				}
			}
		},
	}}
}

func question(t *testing.T, got frame) Question {
	t.Helper()
	var asked Question
	if err := json.Unmarshal(got.Data, &asked); err != nil || asked.Type != "question" || asked.Name != "console.passcode" {
		t.Fatalf("question : %s", got.Data)
	}

	return asked
}

func isProgress(got frame) bool { return got.Type == "progress" && got.ID == "l" }

func TestALaunchAsksItsPageUntilTheAnswerFits(t *testing.T) {
	outcome := make(chan error, 1)
	questions, router := asking(5*time.Second, context.Background(), outcome)
	connection := serve(t, router)

	send(t, connection, map[string]any{"type": "launch", "id": "l"})
	if question(t, next(t, connection, isProgress)).Refused {
		t.Fatal("la première question se dit déjà refusée")
	}
	// Un autre compte ne répond pas à sa place, même avec l'identifiant.
	if questions.Answer("lancement", "quelqu'un d'autre", "4821") {
		t.Fatal("un autre compte a répondu")
	}

	send(t, connection, map[string]any{"type": "launch.answer", "id": "a", "data": map[string]any{"launchId": "lancement", "answer": "0000"}})
	if got := next(t, connection, isProgress); !question(t, got).Refused {
		t.Fatal("la question reposée ne dit pas que le code est refusé")
	}
	send(t, connection, map[string]any{"type": "launch.answer", "id": "b", "data": map[string]any{"launchId": "lancement", "answer": "4821"}})
	if err := <-outcome; err != nil {
		t.Fatalf("le lancement a rendu %v", err)
	}
	next(t, connection, func(got frame) bool { return got.ID == "l" && got.Type == "reply" })

	// Fini, il ne demande plus rien.
	send(t, connection, map[string]any{"type": "launch.answer", "id": "c", "data": map[string]any{"launchId": "lancement", "answer": "4821"}})
	if got := next(t, connection, func(got frame) bool { return got.ID == "c" }); got.Status != http.StatusNotFound {
		t.Fatalf("une réponse sans question : %d", got.Status)
	}
}

func TestAPageGivesUp(t *testing.T) {
	outcome := make(chan error, 1)
	_, router := asking(5*time.Second, context.Background(), outcome)
	connection := serve(t, router)
	send(t, connection, map[string]any{"type": "launch", "id": "l"})
	next(t, connection, isProgress)
	send(t, connection, map[string]any{"type": "launch.answer", "id": "a", "data": map[string]any{"launchId": "lancement", "answer": ""}})
	if err := <-outcome; !errors.Is(err, ErrAbandoned) {
		t.Fatalf("une réponse vide a rendu %v", err)
	}
}

// L'onglet fermé ne laisse pas la console en attente.
func TestAClosedPageGivesUp(t *testing.T) {
	outcome := make(chan error, 1)
	_, router := asking(5*time.Second, context.Background(), outcome)
	connection := serve(t, router)
	send(t, connection, map[string]any{"type": "launch", "id": "l"})
	next(t, connection, isProgress)
	connection.Close()
	select {
	case err := <-outcome:
		if !errors.Is(err, ErrAbandoned) {
			t.Fatalf("une page partie a rendu %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("le lancement attend encore une page partie")
	}
}

func TestAPageThatNeverAnswers(t *testing.T) {
	outcome := make(chan error, 1)
	_, router := asking(50*time.Millisecond, context.Background(), outcome)
	connection := serve(t, router)
	send(t, connection, map[string]any{"type": "launch", "id": "l"})
	if err := <-outcome; !errors.Is(err, ErrUnanswered) {
		t.Fatalf("sans réponse : %v", err)
	}
}

func TestTheQuestionLosesItsPurpose(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	outcome := make(chan error, 1)
	_, router := asking(5*time.Second, ctx, outcome)
	connection := serve(t, router)
	send(t, connection, map[string]any{"type": "launch", "id": "l"})
	next(t, connection, isProgress)
	cancel()
	if err := <-outcome; !errors.Is(err, context.Canceled) {
		t.Fatalf("une console qui raccroche a rendu %v", err)
	}
}

func TestALaunchWithoutAPageHasNobodyToAsk(t *testing.T) {
	var questions Questions
	if _, err := questions.Ask(context.Background(), "inconnu", Question{Name: "console.passcode"}, time.Second); !errors.Is(err, ErrNobodyToAsk) {
		t.Fatalf("sans page : %v", err)
	}
}
