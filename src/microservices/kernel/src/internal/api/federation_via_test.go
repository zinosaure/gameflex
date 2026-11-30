package api

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"gameflex/kernel/internal/config"
)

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
		if got := privateLink(link); got != want {
			t.Errorf("%s : %v, attendu %v", link, got, want)
		}
	}
}

// LE TICKET VAUT POUR SON SERVEUR ET SON MEMBRE, jusqu'à son échéance ; un ticket retouché ne vaut rien.
func TestAViaTicketIsBoundToItsServerAndTime(t *testing.T) {
	server := &Server{config: config.Config{JWTSecret: "le-secret-des-jetons"}}
	now := time.Now()
	ticket := server.viaTicket(3, "gino", now.Add(time.Hour))
	if member, ok := server.checkViaTicket(3, ticket, now); !ok || member != "gino" {
		t.Fatalf("le ticket : %q %v", member, ok)
	}
	if _, ok := server.checkViaTicket(4, ticket, now); ok {
		t.Fatal("un ticket vaut pour un autre serveur")
	}
	if _, ok := server.checkViaTicket(3, ticket, now.Add(2*time.Hour)); ok {
		t.Fatal("un ticket échu vaut encore")
	}
	parts := strings.Split(ticket, ".")
	forged := parts[0] + "." + "Y2xhdWRl" + "." + parts[2] // « claude » à la place de « gino »
	if _, ok := server.checkViaTicket(3, forged, now); ok {
		t.Fatal("un ticket retouché vaut")
	}
}

// LE CHEMIN DE RELAIS : seulement pour un serveur à adresse privée, et jamais plus de 12 heures.
func TestOnlyALocalServerGetsARelayPath(t *testing.T) {
	server := &Server{config: config.Config{JWTSecret: "le-secret-des-jetons"}}
	if path := server.viaPath(registeredServer{ID: 2, Link: "https://gameflex.example.org"}, "gino", time.Now().Add(time.Hour)); path != "" {
		t.Fatalf("un serveur public relayé : %q", path)
	}
	path := server.viaPath(registeredServer{ID: 3, Link: "http://192.168.1.20:10200"}, "gino", time.Now().Add(48*time.Hour))
	if !strings.HasPrefix(path, "/api/v1/servers/3/via/") {
		t.Fatalf("le chemin : %q", path)
	}
	ticket := strings.TrimPrefix(path, "/api/v1/servers/3/via/")
	if _, ok := server.checkViaTicket(3, ticket, time.Now().Add(13*time.Hour)); ok {
		t.Fatal("un ticket vaut plus de 12 heures")
	}
}

// LE RELAIS : `/api/v1/…` passe tel quel au serveur du réseau local, avec son jeton et sa requête ; un ticket faux, un
// chemin hors de `api/v1`, ou un serveur à adresse publique, rien ; une WebSocket passe aussi.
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
		seen = r.Method + " " + r.URL.RequestURI() + " " + r.Header.Get("Authorization")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer peer.Close()

	server := &Server{config: config.Config{JWTSecret: "le-secret-des-jetons"}}
	server.serverRegistry.items = []registeredServer{
		{ID: 3, Link: peer.URL, Token: "t", Hostname: "salon"},
		{ID: 4, Link: "https://gameflex.example.org", Token: "t", Hostname: "public"},
	}
	server.serverRegistry.fetchedAt = time.Now()
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/servers/{id}/via/{ticket}/{rest...}", server.handleServerVia)
	front := httptest.NewServer(mux)
	defer front.Close()

	ticket := server.viaTicket(3, "gino", time.Now().Add(time.Hour))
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
	if code := call("/api/v1/servers/3/via/" + ticket + "/api/v1/sessions?x=1"); code != http.StatusOK || seen != "GET /api/v1/sessions?x=1 Bearer jeton-de-la-session" {
		t.Fatalf("relayé : %d, le serveur a vu %q", code, seen)
	}
	for path, want := range map[string]int{
		"/api/v1/servers/3/via/faux.ticket.x/api/v1/sessions":                                                  http.StatusUnauthorized,
		"/api/v1/servers/3/via/" + ticket + "/admin":                                                           http.StatusNotFound,
		"/api/v1/servers/4/via/" + server.viaTicket(4, "gino", time.Now().Add(time.Hour)) + "/api/v1/sessions": http.StatusNotFound,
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
