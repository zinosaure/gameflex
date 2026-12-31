package api

import (
	"net/http"
	"testing"
)

// TestARefusalIsNotAFailedStep — un refus se dit sans étape, une panne à la dernière étape franchie (#1002) : la page ne
// propose « Signaler l'erreur » que pour une étape en erreur, et cinq codes PIN faux ne sont pas une panne.
func TestARefusalIsNotAFailedStep(t *testing.T) {
	cases := []struct {
		name    string
		reached []string
		status  int
		answer  string
		step    string
		code    string
	}{
		{"un code PIN bloqué", nil, http.StatusTooManyRequests, `{"success":false,"errorCode":"pinBlocked"}`, "", "pinBlocked"},
		{"trop de parties", []string{"session.requested"}, http.StatusConflict, `{"errorCode":"too_many_sessions"}`, "", "too_many_sessions"},
		{"un jeu absent", []string{"session.requested"}, http.StatusNotFound, `{"errorCode":"not_in_library"}`, "", "not_in_library"},
		{"un émulateur à installer", []string{"session.requested"}, http.StatusPreconditionFailed, `{"errorCode":"emulator_missing"}`, "", "emulator_missing"},
		{"un conteneur qui ne démarre pas", []string{"session.requested", "core.required", "container.creating"}, http.StatusInternalServerError,
			`{"errorCode":"session_failed"}`, "container.creating", "session_failed"},
		{"une panne avant toute étape", nil, http.StatusServiceUnavailable, `{"errorCode":"identity_unavailable"}`, "session.requested", "identity_unavailable"},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			var progress launchProgress
			progress.open("L")
			for _, step := range one.reached {
				progress.publish("L", step, "")
			}
			progress.settle("L", one.status, []byte(one.answer))

			_, history, _ := progress.subscribe("L")
			last := history[len(history)-1]
			if last.Type != "failed" || last.Step != one.step || last.ErrorCode != one.code {
				t.Fatalf("fin du lancement : %+v, attendu l'étape %q et le code %q", last, one.step, one.code)
			}
		})
	}
}
