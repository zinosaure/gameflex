package federation

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const testViaSecret = "le-secret-des-jetons"

// UNE ADRESSE DU RÉSEAU LOCAL (chantier 92) : les plages privées, le bouclage, le lien local, `localhost`, `.local` —
// pas une adresse publique ni un nom de domaine.
func TestAPrivateLinkIsOneOfTheLocalNetwork(t *testing.T) {
	for link, want := range map[string]bool{
		"http://192.168.1.20:10200":    true,
		"http://10.20.0.2:10200":       true,
		"http://172.20.0.5":            true,
		"http://127.0.0.1:11200":       true,
		"http://localhost:10200":       true,
		"http://gamebox.local:10200":   true,
		"https://gameflex.example.org": false,
		"https://203.0.113.7:10200":    false,
		"http://172.32.0.1":            false,
		"not a link":                   false,
	} {
		if got := PrivateLink(link); got != want {
			t.Errorf("%s : %v, attendu %v", link, got, want)
		}
	}
}

// LE TICKET VAUT POUR SON SERVEUR ET SON MEMBRE, jusqu'à son échéance ; un ticket retouché ne vaut rien.
func TestAViaTicketIsBoundToItsServerAndTime(t *testing.T) {
	now := time.Now()
	ticket := viaTicket(testViaSecret, 3, "gino", now.Add(time.Hour))
	if member, ok := checkViaTicket(testViaSecret, 3, ticket, now); !ok || member != "gino" {
		t.Fatalf("le ticket : %q %v", member, ok)
	}
	if _, ok := checkViaTicket(testViaSecret, 4, ticket, now); ok {
		t.Fatal("un ticket vaut pour un autre serveur")
	}
	if _, ok := checkViaTicket(testViaSecret, 3, ticket, now.Add(2*time.Hour)); ok {
		t.Fatal("un ticket échu vaut encore")
	}
	if _, ok := checkViaTicket("un-autre-secret", 3, ticket, now); ok {
		t.Fatal("un ticket vaut chez un autre kernel")
	}
	parts := strings.Split(ticket, ".")
	forged := parts[0] + "." + "Y2xhdWRl" + "." + parts[2] // « claude » à la place de « gino »
	if _, ok := checkViaTicket(testViaSecret, 3, forged, now); ok {
		t.Fatal("un ticket retouché vaut")
	}
}

// LE CHEMIN DE RELAIS : seulement pour un serveur à adresse privée, et jamais plus de 12 heures.
func TestOnlyALocalServerGetsARelayPath(t *testing.T) {
	if path := ViaPath(testViaSecret, Entry{ID: 2, Link: "https://gameflex.example.org"}, "gino", time.Now().Add(time.Hour)); path != "" {
		t.Fatalf("un serveur public relayé : %q", path)
	}
	path := ViaPath(testViaSecret, Entry{ID: 3, Link: "http://192.168.1.20:10200"}, "gino", time.Now().Add(48*time.Hour))
	if !strings.HasPrefix(path, "/api/v1/servers/3/via/") {
		t.Fatalf("le chemin : %q", path)
	}
	ticket := strings.TrimPrefix(path, "/api/v1/servers/3/via/")
	if _, ok := checkViaTicket(testViaSecret, 3, ticket, time.Now().Add(13*time.Hour)); ok {
		t.Fatal("un ticket vaut plus de 12 heures")
	}
}

// LE RELAIS : `/api/v1/…` passe au serveur du réseau local, avec son jeton et sa requête, et se dit relais (`Via`) ; un
// ticket faux, un chemin hors de `api/v1`, un serveur à adresse publique, ou celui de la liste d'un autre compte, rien ;
// une WebSocket passe aussi.
func TestTheRelayPassesApiCallsAndWebSocketsToALocalServer(t *testing.T) {
	var seen string
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			connection, buffer, err := w.(http.Hijacker).Hijack()
			if err != nil {
				return
			}
			defer connection.Close()
			_, _ = buffer.WriteString("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
			_ = buffer.Flush()

			return
		}
		seen = r.Method + " " + r.URL.RequestURI() + " " + r.Header.Get("Authorization") + " " + r.Header.Get("Via")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer peer.Close()

	kiosk := &fakeKiosk{entries: []Entry{
		{ID: 3, Link: peer.URL, Hostname: "salon", Accounts: []EntryAccount{{Username: "gino", Account: "gino", Token: "t"}}},
		{ID: 4, Link: "https://gameflex.example.org", Hostname: "public", Accounts: []EntryAccount{{Username: "gino", Account: "gino", Token: "t"}}},
		{ID: 5, Link: peer.URL, Hostname: "chez léa", Accounts: []EntryAccount{{Username: "lea", Account: "lea", Token: "t"}}},
	}}
	mux := http.NewServeMux()
	for _, route := range NewGestures(kiosk).Routes() {
		if route.Guard == GuardTicket {
			mux.HandleFunc(route.Pattern, route.Handler)
		}
	}
	front := httptest.NewServer(mux)
	defer front.Close()

	ticket := viaTicket(testViaSecret, 3, "gino", time.Now().Add(time.Hour))
	call := func(path string) int {
		t.Helper()
		request, _ := http.NewRequest(http.MethodGet, front.URL+path, nil)
		request.Header.Set("Authorization", "Bearer jeton-de-la-session")
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		response.Body.Close()

		return response.StatusCode
	}
	if code := call("/api/v1/servers/3/via/" + ticket + "/api/v1/sessions?x=1"); code != http.StatusOK || seen != "GET /api/v1/sessions?x=1 Bearer jeton-de-la-session 1.1 gameflex" {
		t.Fatalf("relayé : %d, le serveur a vu %q", code, seen)
	}
	for path, want := range map[string]int{
		"/api/v1/servers/3/via/faux.ticket.x/api/v1/sessions":                                                              http.StatusUnauthorized,
		"/api/v1/servers/3/via/" + ticket + "/admin":                                                                       http.StatusNotFound,
		"/api/v1/servers/4/via/" + viaTicket(testViaSecret, 4, "gino", time.Now().Add(time.Hour)) + "/api/v1/sessions":     http.StatusNotFound,
		"/api/v1/servers/5/via/" + viaTicket(testViaSecret, 5, "gino", time.Now().Add(time.Hour)) + "/api/v1/sessions":     http.StatusNotFound,
		"/api/v1/servers/3/via/" + viaTicket("un-autre-secret", 3, "gino", time.Now().Add(time.Hour)) + "/api/v1/sessions": http.StatusUnauthorized,
	} {
		if code := call(path); code != want {
			t.Errorf("%s : %d, attendu %d", path, code, want)
		}
	}

	connection, err := net.Dial("tcp", strings.TrimPrefix(front.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close()
	fmt.Fprintf(connection, "GET /api/v1/servers/3/via/%s/api/v1/facade/ws?token=x HTTP/1.1\r\nHost: edge\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n", ticket)
	status, err := bufio.NewReader(connection).ReadString('\n')
	if err != nil || !strings.Contains(status, "101") {
		t.Fatalf("la WebSocket relayée : %q %v", status, err)
	}
}
