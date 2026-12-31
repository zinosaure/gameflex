package session

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// L'ÉTAPE D'UNE INSTALLATION (`#1103`) : chaque onglet l'apprend, et celui qui arrive pendant elle aussi ; l'installation finie, plus rien.
func TestInstallStepReachesEveryTabAndALateOne(t *testing.T) {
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

	first := openTab(t, server, "gino")
	first.next("welcome")
	host.PushInstallStep(InstallStep{Number: 2, Count: 3, Name: "patch.exe"})
	if got := first.next("installstep"); got["number"] != 2.0 || got["count"] != 3.0 || got["name"] != "patch.exe" {
		t.Fatalf("premier onglet : %+v", got)
	}
	late := openTab(t, server, "invite")
	if got := late.next("installstep"); got["number"] != 2.0 || got["name"] != "patch.exe" {
		t.Fatalf("onglet arrivé pendant l'étape : %+v", got)
	}

	host.PushInstallStep(InstallStep{})
	// Un onglet qui s'ouvre à l'instant où une étape commence l'apprend deux fois.
	for got := first.next("installstep"); got["number"] != 0.0; got = first.next("installstep") {
		if got["number"] != 2.0 {
			t.Fatalf("l'installation finie : %+v", got)
		}
	}
	host.PushInstallStep(InstallStep{Failed: true})
	if got := first.next("installstep"); got["failed"] != true || got["number"] != 0.0 {
		t.Fatalf("une installation sans jeu : %+v", got)
	}
	after := openTab(t, server, "spectateur")
	after.next("welcome")
	_ = after.conn.SetReadDeadline(time.Now().Add(400 * time.Millisecond))
	for {
		var message map[string]any
		if err := after.conn.ReadJSON(&message); err != nil {
			break
		}
		if message["type"] == "installstep" {
			t.Fatalf("hors d'une étape, un onglet qui arrive ne reçoit rien : %+v", message)
		}
	}
}
