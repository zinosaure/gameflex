package facade

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// fakePeer — le bout du pair (ServePeerDevices) derrière un serveur de test : ses consoles, de quoi la réveiller, le
// nombre de sockets ouverts et de poignées de main reçues, et le jeton présenté.
type fakePeer struct {
	*httptest.Server
	mu        sync.Mutex
	list      []PeerDevice
	wake      chan struct{}
	admitted  atomic.Bool
	socket    *websocket.Conn
	open      atomic.Int32
	dials     atomic.Int32
	presented atomic.Value
}

func newFakePeer(t *testing.T, list []PeerDevice) *fakePeer {
	t.Helper()
	peer := &fakePeer{list: list, wake: make(chan struct{}, 1)}
	peer.admitted.Store(true)
	peer.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		peer.dials.Add(1)
		peer.presented.Store(r.Header.Get("Authorization"))
		if r.URL.Path != peerDevicesPath {
			w.WriteHeader(http.StatusNotFound)

			return
		}
		socket, err := Upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		peer.mu.Lock()
		peer.socket = socket
		peer.mu.Unlock()
		peer.open.Add(1)
		defer peer.open.Add(-1)
		ServePeerDevices(socket, peer.wake, func() []PeerDevice {
			peer.mu.Lock()
			defer peer.mu.Unlock()

			return append([]PeerDevice(nil), peer.list...)
		}, peer.admitted.Load)
	}))
	t.Cleanup(peer.Close)

	return peer
}

func (peer *fakePeer) set(list []PeerDevice) {
	peer.mu.Lock()
	peer.list = list
	peer.mu.Unlock()
	peer.wake <- struct{}{}
}

// cut — le pair tombe : son socket se coupe net.
func (peer *fakePeer) cut() {
	peer.mu.Lock()
	defer peer.mu.Unlock()
	peer.socket.Close()
}

// following — un centre de messages dont le sujet `servers/3/devices` suit `link`.
func following(t *testing.T, link string) Router {
	t.Helper()

	return Router{Topic: func(conn *Conn, wanted Subscription) (func(context.Context), int, string) {
		if wanted.Topic != "servers/3/devices" {
			return func(ctx context.Context) { <-ctx.Done() }, 0, ""
		}

		return func(ctx context.Context) { FollowPeerDevices(ctx, conn, wanted.Topic, link, "jeton-du-compte") }, 0, ""
	}}
}

func peerList(t *testing.T, got frame) []PeerDevice {
	t.Helper()
	var list []PeerDevice
	if err := json.Unmarshal(got.Data, &list); err != nil {
		t.Fatalf("liste illisible : %s", got.Data)
	}

	return list
}

func shortPeerTimings(t *testing.T) {
	t.Helper()
	ping, first, max := peerPingEvery, peerRetryFirst, peerRetryMax
	peerPingEvery, peerRetryFirst, peerRetryMax = 50*time.Millisecond, 20*time.Millisecond, 80*time.Millisecond
	t.Cleanup(func() { peerPingEvery, peerRetryFirst, peerRetryMax = ping, first, max })
}

func eventually(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("%s : jamais vrai", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// L'ÉTAT D'UNE CONSOLE PRÊTÉE ARRIVE SEUL (`#750`) : la liste à l'abonnement, puis à chaque changement, avec le jeton du
// compte présenté chez le pair ; et le socket du pair se ferme quand la page se désabonne.
func TestPeerDevicesArePushedThroughAndTheSocketClosesWithTheSubscription(t *testing.T) {
	peer := newFakePeer(t, []PeerDevice{{ID: "ps5", HostID: "H1", HostName: "PS5-896", HostType: "PS5", Status: "standby"}})
	connection := serve(t, following(t, peer.URL))

	send(t, connection, map[string]any{"type": "subscribe", "id": "1", "data": map[string]any{"topic": "servers/3/devices"}})
	first := peerList(t, next(t, connection, func(got frame) bool { return got.Type == "devices" && got.Topic == "servers/3/devices" }))
	if len(first) != 1 || first[0].ID != "ps5" || first[0].Status != "standby" {
		t.Fatalf("premier instantané : %+v", first)
	}
	if presented, _ := peer.presented.Load().(string); presented != "Bearer jeton-du-compte" {
		t.Fatalf("jeton présenté au pair : %q", presented)
	}

	peer.set([]PeerDevice{{ID: "ps5", HostID: "H1", HostName: "PS5-896", HostType: "PS5", Status: "awake"}})
	if awake := peerList(t, next(t, connection, func(got frame) bool { return got.Type == "devices" })); len(awake) != 1 || awake[0].Status != "awake" {
		t.Fatalf("la console réveillée : %+v", awake)
	}

	send(t, connection, map[string]any{"type": "unsubscribe", "id": "2", "data": map[string]any{"topic": "servers/3/devices"}})
	eventually(t, "le socket du pair fermé après le désabonnement", func() bool { return peer.open.Load() == 0 })
	if peer.dials.Load() != 1 {
		t.Fatalf("%d poignées de main chez le pair, attendu 1", peer.dials.Load())
	}
}

// UN PAIR PERDU VIDE SA LISTE : ses consoles ne se disent plus prêtes ; l'ami réessaie, et elles reviennent.
func TestALostPeerEmptiesItsDevices(t *testing.T) {
	shortPeerTimings(t)
	peer := newFakePeer(t, []PeerDevice{{ID: "ps5", HostID: "H1", HostName: "PS5-896", HostType: "PS5", Status: "awake"}})
	connection := serve(t, following(t, peer.URL))

	send(t, connection, map[string]any{"type": "subscribe", "id": "1", "data": map[string]any{"topic": "servers/3/devices"}})
	devices := func() []PeerDevice {
		return peerList(t, next(t, connection, func(got frame) bool { return got.Type == "devices" }))
	}
	if first := devices(); len(first) != 1 {
		t.Fatalf("premier instantané : %+v", first)
	}

	peer.cut()
	if lost := devices(); len(lost) != 0 {
		t.Fatalf("le pair perdu : %+v, attendu une liste vide", lost)
	}
	if back := devices(); len(back) != 1 {
		t.Fatalf("le pair revenu : %+v", back)
	}
}

// UN JETON RÉVOQUÉ FERME LE SOCKET OUVERT, et l'ami n'y retourne pas : la page apprend que la liste est vide.
func TestARevokedTokenClosesThePeerSocketForGood(t *testing.T) {
	shortPeerTimings(t)
	peer := newFakePeer(t, []PeerDevice{{ID: "ps5", HostName: "PS5-896", HostType: "PS5", Status: "awake"}})
	connection := serve(t, following(t, peer.URL))

	send(t, connection, map[string]any{"type": "subscribe", "id": "1", "data": map[string]any{"topic": "servers/3/devices"}})
	if first := peerList(t, next(t, connection, func(got frame) bool { return got.Type == "devices" })); len(first) != 1 {
		t.Fatalf("premier instantané : %+v", first)
	}

	peer.admitted.Store(false)
	if after := peerList(t, next(t, connection, func(got frame) bool { return got.Type == "devices" })); len(after) != 0 {
		t.Fatalf("après la révocation : %+v, attendu une liste vide", after)
	}
	eventually(t, "le socket du pair fermé", func() bool { return peer.open.Load() == 0 })
	time.Sleep(300 * time.Millisecond)
	if peer.dials.Load() != 1 {
		t.Fatalf("%d poignées de main après une révocation, attendu 1", peer.dials.Load())
	}
}

// UN PAIR INJOIGNABLE NE RETIENT RIEN : le centre de messages répond aux autres demandes pendant qu'il réessaie, et
// il réessaie à un pas qui double (pas de boucle serrée) ; un refus à la poignée de main (401) arrête les essais.
func TestAnUnreachablePeerIsRetriedAtABoundedPace(t *testing.T) {
	shortPeerTimings(t)
	var attempts atomic.Int32
	down := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts.Add(1)
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	t.Cleanup(down.Close)
	connection := serve(t, following(t, down.URL))

	send(t, connection, map[string]any{"type": "subscribe", "id": "1", "data": map[string]any{"topic": "servers/3/devices"}})
	send(t, connection, map[string]any{"type": "subscribe", "id": "2", "data": map[string]any{"topic": "autre"}})
	if got := next(t, connection, func(got frame) bool { return got.ID == "2" }); got.Status != http.StatusOK {
		t.Fatalf("une autre demande pendant que le pair est perdu : %+v", got)
	}
	time.Sleep(600 * time.Millisecond)
	// 20, 40, 80, 80… ms : environ huit essais en 600 ms ; une boucle serrée en ferait des centaines.
	if count := attempts.Load(); count < 3 || count > 15 {
		t.Fatalf("%d essais en 600 ms, attendu un pas borné", count)
	}

	var refusals atomic.Int32
	refusing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		refusals.Add(1)
		w.WriteHeader(http.StatusUnauthorized)
	}))
	t.Cleanup(refusing.Close)
	refused := serve(t, following(t, refusing.URL))
	send(t, refused, map[string]any{"type": "subscribe", "id": "1", "data": map[string]any{"topic": "servers/3/devices"}})
	time.Sleep(300 * time.Millisecond)
	if refusals.Load() != 1 {
		t.Fatalf("%d essais chez un pair qui refuse le jeton, attendu 1", refusals.Load())
	}
}

// L'adresse du socket suit le protocole du lien.
func TestPeerSocketURLFollowsTheLink(t *testing.T) {
	for link, want := range map[string]string{
		"https://ami.example/":     "wss://ami.example/api/v1/federation/remoteplay/devices",
		"http://192.168.1.2:10200": "ws://192.168.1.2:10200/api/v1/federation/remoteplay/devices",
	} {
		if got, err := peerSocketURL(link, peerDevicesPath); err != nil || got != want {
			t.Fatalf("%s → %q (%v), attendu %q", link, got, err, want)
		}
	}
	if _, err := peerSocketURL("ftp://ami", peerDevicesPath); err == nil {
		t.Fatal("un lien ftp a été accepté")
	}
}
