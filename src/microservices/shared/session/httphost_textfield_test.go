package session

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// LE CHAMP DE TEXTE D'UN JEU PC (`#1101`) : chaque onglet l'apprend ; celui qui arrive un champ actif le sait à son arrivée ; celui qui arrive
// après, rien.
func TestTextFieldReachesEveryTabAndALateOne(t *testing.T) {
	host := NewHTTPHost(Config{
		SessionID: "s1", PlatformID: "streamex", Owner: "gino", MaxPlayers: 2,
		JWTPublicKey: intentKey(t), InternalSecret: "interne",
		BeatTimeout: time.Hour, AFKAfter: time.Hour,
		EndSession: func(string) {},
	})
	mux := http.NewServeMux()
	host.Routes(mux, "/v4")
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	// Un onglet qui s'ouvre à l'instant où un champ prend le curseur l'apprend deux fois, une fois sans le clic : sans suite pour la page.
	first := openTab(t, server, "gino")
	first.next("welcome")
	host.PushTextField(TextField{On: true, X: 0.42, Y: 0.36, Clicked: true, Secret: true})
	got := first.next("textfield")
	for got["clicked"] != true {
		got = first.next("textfield")
	}
	if got["on"] != true || got["x"] != 0.42 || got["y"] != 0.36 || got["secret"] != true {
		t.Fatalf("premier onglet : %+v", got)
	}

	late := openTab(t, server, "invite")
	if got := late.next("textfield"); got["on"] != true || got["y"] != 0.36 || got["clicked"] != false || got["secret"] != true {
		t.Fatalf("onglet arrivé un champ actif : %+v", got)
	}

	host.PushTextField(TextField{})
	for got = first.next("textfield"); got["on"] != false; got = first.next("textfield") {
		if got["x"] != 0.42 {
			t.Fatalf("le champ quitté : %+v", got)
		}
	}

	after := openTab(t, server, "spectateur")
	after.next("welcome")
	_ = after.conn.SetReadDeadline(time.Now().Add(400 * time.Millisecond))
	for {
		var message map[string]any
		if err := after.conn.ReadJSON(&message); err != nil {
			break
		}
		if message["type"] == "textfield" {
			t.Fatalf("sans champ, un onglet qui arrive ne reçoit rien : %+v", message)
		}
	}
}
