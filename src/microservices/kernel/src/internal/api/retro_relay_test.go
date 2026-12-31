package api

import "testing"

// LE NOM VIENT DU JETON VÉRIFIÉ, JAMAIS DU MESSAGE : c'était le trou d'usurpation du relais, où il suffisait de se dire propriétaire d'une
// partie pour en prendre la manette. Sans jeton, on regarde, et rien d'autre. Lequel des comptes possède la partie, le child en juge
// (shared/session).
func TestTheRelayOpensADoorToTheTokensName(t *testing.T) {
	for name, test := range map[string]struct {
		first                   retroStreamMessage
		authed                  string
		path, username, refusal string
	}{
		"démarrer sans jeton":              {retroStreamMessage{Type: "start", Username: "gino"}, "", "", "", "not authorized to own this session"},
		"démarrer, un compte":              {retroStreamMessage{Type: "start", Username: "gino"}, "alex", "/session", "alex", ""},
		"rejoindre sans jeton":             {retroStreamMessage{Type: "join", Username: "gino"}, "", "", "", "must be logged in to join"},
		"rejoindre sous un nom inventé":    {retroStreamMessage{Type: "join", Username: "gino", ViewerID: "v 1"}, "alex", "/session/join?username=alex&viewerId=v+1", "alex", ""},
		"regarder sans jeton":              {retroStreamMessage{Type: "spectate", Username: "gino"}, "", "/session/spectate?username=anonymous", "anonymous", ""},
		"regarder, un compte":              {retroStreamMessage{Type: "spectate", Username: "gino"}, "alex", "/session/spectate?username=alex", "alex", ""},
		"une demande que personne ne fait": {retroStreamMessage{Type: "own"}, "alex", "", "", "expected a start, join, or spectate message"},
	} {
		path, username, refusal := retroDoor(test.first, test.authed)
		if path != test.path || username != test.username || refusal != test.refusal {
			t.Errorf("%s : %q, %q, %q", name, path, username, refusal)
		}
	}
}
