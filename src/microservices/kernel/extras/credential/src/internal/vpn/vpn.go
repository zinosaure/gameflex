// Package vpn — LE VPN INTÉGRÉ (chantier 101) : un serveur WireGuard dans GameFlex, en espace utilisateur.
//
// wireguard-go chiffre et déchiffre ; la pile réseau de gVisor, en promiscuité, tient lieu d'interface. Ce qui sort du
// tunnel vers une adresse autorisée (celles de ce serveur, et rien d'autre du réseau de la maison) est réémis par une
// socket ordinaire vers la vraie adresse, et la réponse revient dans le tunnel sous l'adresse d'origine : le
// MASQUERADE de wg-easy, fait ici. Aucun privilège, aucun module du noyau, aucun conteneur de plus : le même code sur
// un serveur Docker, un téléphone, un PC et GameFlex OS. Le WebRTC y passe (V0, 2026-12-07 : une partie en 720p à
// 60 i/s, la paire ICE vers l'adresse du serveur à travers le tunnel, 4 % d'un cœur).
//
// Le client est un WireGuard ordinaire : l'application WireGuard d'un téléphone, NetworkManager, le VpnService
// d'Android.
package vpn

import (
	"bufio"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun"
	"gvisor.dev/gvisor/pkg/buffer"
	"gvisor.dev/gvisor/pkg/tcpip"
	"gvisor.dev/gvisor/pkg/tcpip/adapters/gonet"
	"gvisor.dev/gvisor/pkg/tcpip/header"
	"gvisor.dev/gvisor/pkg/tcpip/link/channel"
	"gvisor.dev/gvisor/pkg/tcpip/network/ipv4"
	"gvisor.dev/gvisor/pkg/tcpip/stack"
	"gvisor.dev/gvisor/pkg/tcpip/transport/tcp"
	"gvisor.dev/gvisor/pkg/tcpip/transport/udp"
	"gvisor.dev/gvisor/pkg/waiter"
)

// MTU — celle de wg-quick par défaut : 1500 moins l'en-tête de WireGuard sur IPv6.
const MTU = 1420

// udpIdle — un flux UDP sans un paquet pendant ce temps se ferme (le WebRTC en envoie plusieurs par seconde).
const udpIdle = 2 * time.Minute

// Options — ce que le serveur reçoit à son démarrage.
type Options struct {
	PrivateKey Key
	Port       int
	// Allowed — les seules adresses joignables par le tunnel : celles de ce serveur. Relue à chaque flux, parce que
	// celles d'un téléphone changent avec son Wi-Fi.
	Allowed func() []netip.Addr
	// OnActive — un appareil se sert du tunnel : appelé à son premier flux, puis au plus une fois par activeEvery tant
	// qu'il en ouvre. C'est ce qui réveille la page des réglages, sans qu'elle ni personne ne sonde wireguard-go.
	OnActive func(device netip.Addr)
}

// activeEvery — l'écart minimal entre deux OnActive d'un même appareil.
const activeEvery = 30 * time.Second

// Peer — un appareil : sa clé publique, et son adresse dans le tunnel.
type Peer struct {
	PublicKey Key
	Address   netip.Addr
}

// PeerStatus — ce que wireguard-go sait d'un appareil.
type PeerStatus struct {
	PublicKey     Key
	LastHandshake time.Time
	Received      int64
	Sent          int64
}

// Server — un serveur qui tourne.
type Server struct {
	device *device.Device
	stack  *stack.Stack
	tun    *netTun

	mu       sync.Mutex
	allowed  func() []netip.Addr
	flows    sync.WaitGroup
	onActive func(netip.Addr)
	// active — le dernier OnActive de chaque appareil.
	active map[netip.Addr]time.Time
	// peers — les appareils admis, tels que SetPeers les a posés.
	peersMu sync.Mutex
	peers   map[Key]netip.Addr
}

// Start — le serveur sur `options.Port` (UDP, toutes les interfaces), sans appareil.
func Start(options Options) (*Server, error) {
	if options.Allowed == nil {
		return nil, errors.New("vpn: no allowed address")
	}
	s := stack.New(stack.Options{
		NetworkProtocols:   []stack.NetworkProtocolFactory{ipv4.NewProtocol},
		TransportProtocols: []stack.TransportProtocolFactory{tcp.NewProtocol, udp.NewProtocol},
	})
	sack := tcpip.TCPSACKEnabled(true)
	if err := s.SetTransportProtocolOption(tcp.ProtocolNumber, &sack); err != nil {
		return nil, fmt.Errorf("vpn: TCP SACK: %v", err)
	}
	endpoint := channel.New(1024, MTU, "")
	tunnel := &netTun{endpoint: endpoint, events: make(chan tun.Event, 1), incoming: make(chan *buffer.View, 256), done: make(chan struct{})}
	endpoint.AddNotify(tunnel)
	if err := s.CreateNIC(1, endpoint); err != nil {
		return nil, fmt.Errorf("vpn: NIC: %v", err)
	}
	// La promiscuité : la pile accepte un paquet pour n'importe quelle adresse ; l'usurpation : elle répond sous
	// cette adresse. Le filtre des destinations est dans les deux transmetteurs, plus bas.
	s.SetPromiscuousMode(1, true)
	s.SetSpoofing(1, true)
	s.AddRoute(tcpip.Route{Destination: header.IPv4EmptySubnet, NIC: 1})

	server := &Server{stack: s, tun: tunnel, allowed: options.Allowed, onActive: options.OnActive, active: map[netip.Addr]time.Time{}}
	s.SetTransportProtocolHandler(tcp.ProtocolNumber, tcp.NewForwarder(s, 0, 2048, server.forwardTCP).HandlePacket)
	s.SetTransportProtocolHandler(udp.ProtocolNumber, udp.NewForwarder(s, server.forwardUDP).HandlePacket)

	logger := &device.Logger{
		Verbosef: func(string, ...any) {},
		Errorf:   func(format string, args ...any) { slog.Warn("vpn: " + fmt.Sprintf(format, args...)) },
	}
	server.device = device.NewDevice(tunnel, conn.NewDefaultBind(), logger)
	config := fmt.Sprintf("private_key=%s\nlisten_port=%d\n", hex.EncodeToString(options.PrivateKey[:]), options.Port)
	if err := server.device.IpcSet(config); err != nil {
		server.device.Close()
		return nil, fmt.Errorf("vpn: configure: %w", err)
	}
	tunnel.events <- tun.EventUp
	if err := server.device.Up(); err != nil {
		server.device.Close()
		return nil, fmt.Errorf("vpn: listen on UDP %d: %w", options.Port, err)
	}

	return server, nil
}

// SetPeers — les appareils admis, à la place des précédents. Un appareil retiré ne passe plus dès le retour.
// SEULEMENT CE QUI CHANGE (chantier 101, V3) : un appareil qui reste garde sa session et ses compteurs — le service
// des comptes repose la liste à chaque accès qui bouge, et un « replace_peers » couperait tous les tunnels ouverts.
func (server *Server) SetPeers(peers []Peer) error {
	server.peersMu.Lock()
	defer server.peersMu.Unlock()

	wanted := make(map[Key]netip.Addr, len(peers))
	for _, peer := range peers {
		wanted[peer.PublicKey] = peer.Address
	}
	var config strings.Builder
	for key := range server.peers {
		if _, kept := wanted[key]; !kept {
			fmt.Fprintf(&config, "public_key=%s\nremove=true\n", hex.EncodeToString(key[:]))
		}
	}
	for key, address := range wanted {
		if current, known := server.peers[key]; known && current == address {
			continue
		}
		fmt.Fprintf(&config, "public_key=%s\nreplace_allowed_ips=true\nallowed_ip=%s/32\n", hex.EncodeToString(key[:]), address)
	}
	if config.Len() == 0 {
		return nil
	}
	if err := server.device.IpcSet(config.String()); err != nil {
		return err
	}
	server.peers = wanted

	return nil
}

// Status — chaque appareil, sa dernière poignée de main et ce qui a passé.
func (server *Server) Status() ([]PeerStatus, error) {
	dump, err := server.device.IpcGet()
	if err != nil {
		return nil, err
	}
	var (
		peers   []PeerStatus
		current *PeerStatus
	)
	scanner := bufio.NewScanner(strings.NewReader(dump))
	for scanner.Scan() {
		name, value, found := strings.Cut(scanner.Text(), "=")
		if !found {
			continue
		}
		switch name {
		case "public_key":
			raw, err := hex.DecodeString(value)
			if err != nil || len(raw) != KeySize {
				return nil, fmt.Errorf("vpn: bad peer key in the device state")
			}
			peers = append(peers, PeerStatus{})
			current = &peers[len(peers)-1]
			copy(current.PublicKey[:], raw)
		case "last_handshake_time_sec":
			if seconds, _ := strconv.ParseInt(value, 10, 64); current != nil && seconds > 0 {
				current.LastHandshake = time.Unix(seconds, 0)
			}
		case "rx_bytes":
			if current != nil {
				current.Received, _ = strconv.ParseInt(value, 10, 64)
			}
		case "tx_bytes":
			if current != nil {
				current.Sent, _ = strconv.ParseInt(value, 10, 64)
			}
		}
	}

	return peers, scanner.Err()
}

// Close — le serveur s'arrête, ses flux avec lui.
func (server *Server) Close() {
	server.device.Close()
	server.stack.Close()
	server.flows.Wait()
}

// isAllowed — l'adresse est-elle une de celles du serveur ?
func (server *Server) isAllowed(address tcpip.Address) bool {
	if address.Len() != 4 {
		return false
	}
	target := netip.AddrFrom4(address.As4())
	for _, allowed := range server.allowed() {
		if allowed.Unmap() == target {
			return true
		}
	}

	return false
}

// noticeFlow — un flux admis vient de l'appareil `from` : OnActive, au plus une fois par activeEvery.
func (server *Server) noticeFlow(from tcpip.Address) {
	if server.onActive == nil {
		return
	}
	device, ok := netip.AddrFromSlice(from.AsSlice())
	if !ok {
		return
	}
	now := time.Now()
	server.mu.Lock()
	last, seen := server.active[device]
	if seen && now.Sub(last) < activeEvery {
		server.mu.Unlock()
		return
	}
	server.active[device] = now
	server.mu.Unlock()
	go server.onActive(device)
}

// forwardTCP — une connexion qui sort du tunnel : refusée (remise à zéro) hors des adresses du serveur, sinon reliée
// à la vraie adresse.
func (server *Server) forwardTCP(request *tcp.ForwarderRequest) {
	id := request.ID()
	if !server.isAllowed(id.LocalAddress) {
		request.Complete(true)
		return
	}
	server.noticeFlow(id.RemoteAddress)
	target := net.JoinHostPort(id.LocalAddress.String(), strconv.Itoa(int(id.LocalPort)))
	out, err := net.DialTimeout("tcp", target, 5*time.Second)
	if err != nil {
		request.Complete(true)
		return
	}
	var queue waiter.Queue
	endpoint, terr := request.CreateEndpoint(&queue)
	if terr != nil {
		out.Close()
		request.Complete(true)
		return
	}
	request.Complete(false)
	in := gonet.NewTCPConn(&queue, endpoint)
	server.flows.Add(1)
	go func() {
		defer server.flows.Done()
		var both sync.WaitGroup
		both.Add(2)
		go func() {
			defer both.Done()
			io.Copy(out, in)
			out.(*net.TCPConn).CloseWrite()
		}()
		go func() {
			defer both.Done()
			io.Copy(in, out)
			in.CloseWrite()
		}()
		both.Wait()
		in.Close()
		out.Close()
	}()
}

// forwardUDP — un flux UDP qui sort du tunnel (le WebRTC, la découverte) : ignoré hors des adresses du serveur, sinon
// relié à la vraie adresse par une socket à lui, fermée après udpIdle de silence.
func (server *Server) forwardUDP(request *udp.ForwarderRequest) {
	id := request.ID()
	if !server.isAllowed(id.LocalAddress) {
		return
	}
	server.noticeFlow(id.RemoteAddress)
	var queue waiter.Queue
	endpoint, terr := request.CreateEndpoint(&queue)
	if terr != nil {
		return
	}
	out, err := net.DialUDP("udp", nil, &net.UDPAddr{IP: net.IP(id.LocalAddress.AsSlice()), Port: int(id.LocalPort)})
	if err != nil {
		endpoint.Close()
		return
	}
	in := gonet.NewUDPConn(&queue, endpoint)
	alive := func() {
		deadline := time.Now().Add(udpIdle)
		in.SetDeadline(deadline)
		out.SetDeadline(deadline)
	}
	alive()
	relay := func(dst, src net.Conn) {
		defer server.flows.Done()
		buf := make([]byte, 64*1024)
		for {
			n, err := src.Read(buf)
			if err != nil {
				break
			}
			alive()
			if _, err := dst.Write(buf[:n]); err != nil {
				break
			}
		}
		in.Close()
		out.Close()
	}
	server.flows.Add(2)
	go relay(out, in)
	go relay(in, out)
}

// netTun — le tun de wireguard-go posé sur le point d'accès de la pile (le patron de tun/netstack de wireguard-go).
type netTun struct {
	endpoint *channel.Endpoint
	events   chan tun.Event
	incoming chan *buffer.View
	done     chan struct{}
	closed   sync.Once
}

func (t *netTun) Name() (string, error)    { return "gameflex", nil }
func (t *netTun) File() *os.File           { return nil }
func (t *netTun) Events() <-chan tun.Event { return t.events }
func (t *netTun) MTU() (int, error)        { return MTU, nil }
func (t *netTun) BatchSize() int           { return 1 }

func (t *netTun) Read(bufs [][]byte, sizes []int, offset int) (int, error) {
	var view *buffer.View
	select {
	case view = <-t.incoming:
	case <-t.done:
		return 0, os.ErrClosed
	}
	n, err := view.Read(bufs[0][offset:])
	view.Release()
	if err != nil {
		return 0, err
	}
	sizes[0] = n

	return 1, nil
}

func (t *netTun) Write(bufs [][]byte, offset int) (int, error) {
	for _, b := range bufs {
		packet := b[offset:]
		if len(packet) == 0 || packet[0]>>4 != 4 {
			continue
		}
		pkb := stack.NewPacketBuffer(stack.PacketBufferOptions{Payload: buffer.MakeWithData(packet)})
		t.endpoint.InjectInbound(header.IPv4ProtocolNumber, pkb)
		pkb.DecRef()
	}

	return len(bufs), nil
}

// WriteNotify — la pile a un paquet pour le tunnel.
func (t *netTun) WriteNotify() {
	pkt := t.endpoint.Read()
	if pkt == nil {
		return
	}
	view := pkt.ToView()
	pkt.DecRef()
	select {
	case t.incoming <- view:
	case <-t.done:
		// Le tunnel est fermé : personne ne lira plus ce paquet.
		view.Release()
	}
}

func (t *netTun) Close() error {
	t.closed.Do(func() {
		close(t.done)
		t.endpoint.Close()
		close(t.events)
	})

	return nil
}
