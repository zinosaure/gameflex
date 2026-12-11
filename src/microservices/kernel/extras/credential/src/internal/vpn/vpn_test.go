package vpn

import (
	"context"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

// hostAddress — une adresse IPv4 de cette machine qui n'est pas la boucle locale : la pile du tunnel ne relaie pas
// vers 127.0.0.1, et c'est l'adresse du réseau local que les vrais clients visent.
func hostAddress(t *testing.T) netip.Addr {
	t.Helper()
	addresses, err := net.InterfaceAddrs()
	if err != nil {
		t.Fatal(err)
	}
	for _, address := range addresses {
		if prefix, err := netip.ParsePrefix(address.String()); err == nil && prefix.Addr().Is4() && !prefix.Addr().IsLoopback() {
			return prefix.Addr()
		}
	}
	t.Skip("aucune adresse IPv4 hors de la boucle locale")

	return netip.Addr{}
}

// client — un appareil WireGuard ordinaire, en espace utilisateur (le tun/netstack de wireguard-go), relié au
// serveur sur la boucle locale ; `routed` passe par le tunnel.
func client(t *testing.T, private, server Key, port int, address netip.Addr, routed ...netip.Addr) *netstack.Net {
	t.Helper()
	tunnel, network, err := netstack.CreateNetTUN([]netip.Addr{address}, nil, MTU)
	if err != nil {
		t.Fatal(err)
	}
	dev := device.NewDevice(tunnel, conn.NewDefaultBind(), device.NewLogger(device.LogLevelError, "client: "))
	config := fmt.Sprintf("private_key=%s\npublic_key=%s\nendpoint=127.0.0.1:%d\n", hex.EncodeToString(private[:]), hex.EncodeToString(server[:]), port)
	for _, target := range routed {
		config += fmt.Sprintf("allowed_ip=%s/32\n", target)
	}
	if err := dev.IpcSet(config); err != nil {
		t.Fatal(err)
	}
	if err := dev.Up(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(dev.Close)

	return network
}

func freeUDPPort(t *testing.T) int {
	t.Helper()
	socket, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer socket.Close()

	return socket.LocalAddr().(*net.UDPAddr).Port
}

// UN APPAREIL ADMIS JOINT LE SERVEUR PAR LE TUNNEL, EN TCP ET EN UDP ; RIEN D'AUTRE. Une autre adresse est refusée, un
// appareil inconnu ne passe pas, et un appareil retiré cesse de passer.
func TestATunnelReachesOnlyTheServerAndOnlyForAdmittedDevices(t *testing.T) {
	host := hostAddress(t)
	other := netip.MustParseAddr("192.0.2.1") // TEST-NET-1 : une adresse que personne n'a

	listener, err := net.Listen("tcp", net.JoinHostPort(host.String(), "0"))
	if err != nil {
		t.Fatal(err)
	}
	web := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "gameflex") })}
	go web.Serve(listener)
	t.Cleanup(func() { web.Close() })
	echo, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IP(host.AsSlice())})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { echo.Close() })
	go func() {
		buf := make([]byte, 1500)
		for {
			n, from, err := echo.ReadFromUDP(buf)
			if err != nil {
				return
			}
			echo.WriteToUDP(append([]byte("écho:"), buf[:n]...), from)
		}
	}()

	serverKey, _ := LoadServerKey(t.TempDir())
	port := freeUDPPort(t)
	active := make(chan netip.Addr, 8)
	server, err := Start(Options{PrivateKey: serverKey, Port: port, Allowed: func() []netip.Addr { return []netip.Addr{host} },
		OnActive: func(device netip.Addr) { active <- device }})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(server.Close)

	deviceKey, _ := NewPrivateKey()
	deviceAddress := netip.MustParseAddr("10.77.0.2")
	if err := server.SetPeers([]Peer{{PublicKey: deviceKey.Public(), Address: deviceAddress}}); err != nil {
		t.Fatal(err)
	}
	network := client(t, deviceKey, serverKey.Public(), port, deviceAddress, host, other)
	httpClient := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DialContext: network.DialContext}}
	page := fmt.Sprintf("http://%s/", listener.Addr())

	response, err := httpClient.Get(page)
	if err != nil {
		t.Fatalf("la page du serveur par le tunnel : %v", err)
	}
	body, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if string(body) != "gameflex" {
		t.Fatalf("la page du serveur par le tunnel : %q", body)
	}

	udp, err := network.DialUDPAddrPort(netip.AddrPort{}, netip.AddrPortFrom(host, uint16(echo.LocalAddr().(*net.UDPAddr).Port)))
	if err != nil {
		t.Fatal(err)
	}
	udp.SetDeadline(time.Now().Add(5 * time.Second))
	udp.Write([]byte("ping"))
	buf := make([]byte, 64)
	n, err := udp.Read(buf)
	udp.Close()
	if err != nil || string(buf[:n]) != "écho:ping" {
		t.Fatalf("l'UDP par le tunnel : %q %v", buf[:n], err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if refused, err := network.DialContext(ctx, "tcp", netip.AddrPortFrom(other, 80).String()); err == nil {
		refused.Close()
		t.Fatal("une adresse autre que le serveur répond par le tunnel")
	}

	// L'appareil s'est servi du tunnel : un seul OnActive pour la page, le TCP et l'UDP (au plus un par activeEvery).
	select {
	case device := <-active:
		if device != deviceAddress {
			t.Fatalf("OnActive pour %s", device)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("aucun OnActive")
	}
	if len(active) != 0 {
		t.Fatalf("%d OnActive de trop", len(active))
	}

	status, err := server.Status()
	if err != nil || len(status) != 1 || status[0].PublicKey != deviceKey.Public() || status[0].LastHandshake.IsZero() || status[0].Received == 0 {
		t.Fatalf("l'état de l'appareil : %+v %v", status, err)
	}

	stranger, _ := NewPrivateKey()
	strangerNetwork := client(t, stranger, serverKey.Public(), port, netip.MustParseAddr("10.77.0.3"), host)
	strangerClient := &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{DialContext: strangerNetwork.DialContext}}
	if _, err := strangerClient.Get(page); err == nil {
		t.Fatal("un appareil inconnu passe")
	}

	if err := server.SetPeers(nil); err != nil {
		t.Fatal(err)
	}
	httpClient.CloseIdleConnections()
	if _, err := httpClient.Get(page); err == nil {
		t.Fatal("un appareil retiré passe encore")
	}
}

// LA CLÉ DU SERVEUR se crée une fois, se relit ensuite, et reste à son propriétaire seul.
func TestTheServerKeyIsCreatedOnceAndPrivate(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "keys")
	first, err := LoadServerKey(dir)
	if err != nil {
		t.Fatal(err)
	}
	second, err := LoadServerKey(dir)
	if err != nil || first != second {
		t.Fatalf("la clé relue : %v", err)
	}
	info, err := os.Stat(filepath.Join(dir, keyFile))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("les droits de la clé : %v %v", info.Mode(), err)
	}
	if parsed, err := ParseKey(first.String()); err != nil || parsed != first || first.Public() == (Key{}) {
		t.Fatalf("la clé en base64 : %v", err)
	}
}
