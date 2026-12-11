package api

// LE VPN INTÉGRÉ (chantier 101 ; le porteur, 2026-12-07 : « chaque serveur GameFlex intègre aussi le serveur VPN
// (basé sur Wireguard). Par contre on garde toujours l'option qu'un utilisateur puisse utiliser son propre VPN »). Le
// serveur WireGuard (internal/vpn) tourne dans ce service, sur un serveur comme sur un téléphone, un PC ou GameFlex
// OS : c'est lui qui tient les accès, et le VPN en est un.
//
//	GET    /api/v1/vpn               l'état : le mode, l'adresse publique, le port, les appareils
//	PUT    /api/v1/vpn               {mode?, endpoint?} — le mode et l'adresse publique, appliqués aussitôt
//	POST   /api/v1/vpn/devices       {label} — un appareil sans GameFlex : sa paire de clés est tirée ici, et son
//	                                 fichier `.conf` (avec le QR de la page) ne sort qu'une fois, dans la réponse
//	DELETE /api/v1/vpn/devices/{id}  l'appareil ne passe plus
//	POST   /api/v1/vpn/tunnel        {vpnKey, from?} — Authorization: Bearer <le jeton d'un accès> : le tunnel de cet
//	                                 appareil, attaché à l'accès (V4) ; `{"vpn": null}` quand le VPN intégré est éteint
//
// LA LIVRAISON À L'APPAIRAGE (V3) : un appareil GameFlex qui échange un code ou une invitation y joint sa clé publique
// WireGuard (`vpn_key`) ; l'accès qu'il reçoit (un jeton de catalogue, une connexion à un compte) porte alors son
// tunnel, et la réponse le bloc `vpn` (deliverVPN). Sa clé privée ne quitte jamais l'appareil. Le tunnel part avec
// l'accès (la clé étrangère de vpn_peers), et un compte désactivé ou une connexion échue le voient refusé
// (refreshVPNPeers, à chaque accès qui bouge). OU AVEC LE JETON (V4 ; le plan : « sa clé publique avec le code (ou le
// jeton) ») : un appareil déjà appairé, dont on allume le client plus tard, demande son tunnel avec le jeton de son
// accès (`POST /api/v1/vpn/tunnel`), sans être appairé de nouveau. Le même appareil qui redemande garde son adresse.
//
// Tout le reste est réservé à un administrateur. DEUX MODES (le porteur, 2026-12-08 : « Il faut avoir l'option "off"
// aussi », puis `#898` : « mettre que 2 options : off ou vpn intégré ») : `off` (le défaut) — pas de VPN intégré, et qui a
// le sien (sa box, un routeur, wg-easy…) s'en sert toujours ; `builtin` — ce serveur WireGuard. « Mon propre VPN »
// (`own`) ne différait d'`off` que par ses textes : il est parti. Hors de `builtin`, rien n'écoute et GameFlex ne touche
// pas au réseau. En `builtin`, LE SERVEUR N'ÉCOUTE QU'UNE FOIS L'ADRESSE PUBLIQUE DONNÉE (le porteur : « l'état ne doit pas
// être en marche si l'adresse n'est pas indiqué ») : sans elle, aucun appareil ne saurait le joindre ; la page dit
// « en attente ».
//
// L'ÉTAT EN DIRECT, SANS SONDAGE : un `{"type": "vpn"}` part sur le canal de présence de chaque administrateur connecté
// quand quelque chose change — un geste de l'API, ou un appareil qui se sert du tunnel (OnActive, au plus une fois par
// 30 s et par appareil) — et la page relit `GET /api/v1/vpn`.

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/config"
	"gameflex/credential/internal/vpn"
)

const (
	vpnModeKey     = "vpn_mode"
	vpnEndpointKey = "vpn_endpoint"
	// vpnKeepalive — un paquet toutes les 25 s garde ouvert le passage de la box de l'appareil, comme wg-easy.
	vpnKeepalive = 25
)

// Les deux modes ; `off` est le défaut, quand rien n'est enregistré.
const (
	vpnModeOff     = "off"
	vpnModeBuiltin = "builtin"
)

// vpnMode — le mode enregistré, `off` sans rien.
func (server *Server) vpnMode() string {
	if mode := server.vpnSetting(vpnModeKey); mode == vpnModeBuiltin {
		return mode
	}

	return vpnModeOff
}

// vpnSubnet — les adresses des appareils dans le tunnel : 10.77.0.2 et suivantes. Elles ne sortent jamais du tunnel.
var vpnSubnet = netip.MustParsePrefix("10.77.0.0/16")

// L'adresse publique : un nom ou une adresse, et peut-être un port. Ni schéma, ni chemin.
var vpnHostPattern = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$`)

// vpnState — le serveur qui tourne, et pourquoi il ne tourne pas.
type vpnState struct {
	mu      sync.Mutex
	running *vpn.Server
	// problem — le code de la panne du dernier démarrage : `vpn_port_busy`, `vpn_no_address`, `vpn_failed`.
	problem string
	// applied — les appareils admis la dernière fois, pour ne réveiller la page que s'ils changent.
	applied string
	// alloc — tirer une adresse libre et l'inscrire, d'un seul tenant : deux appareils n'ont jamais la même.
	alloc sync.Mutex
}

// VPNTunnel — le bloc `vpn` de la réponse d'un échange : ce qu'il faut à l'appareil, avec la clé privée qu'il garde,
// pour monter son tunnel vers ce serveur.
type VPNTunnel struct {
	// ServerKey — la clé publique du serveur.
	ServerKey string `json:"server_key"`
	// Endpoint — l'adresse publique et le port, que l'appareil joint hors de la maison.
	Endpoint string `json:"endpoint"`
	// Address — l'adresse de l'appareil dans le tunnel.
	Address string `json:"address"`
	// AllowedIPs — les adresses du serveur qui passent par le tunnel ; rien d'autre n'y passe.
	AllowedIPs []string `json:"allowed_ips"`
	Keepalive  int      `json:"keepalive"`
}

// vpnAccess — l'accès qui porte un tunnel : un jeton de catalogue, ou une connexion à un compte.
type vpnAccess struct {
	federation, account int64
}

// vpnDeviceAccess — l'accès d'un appareil, tel que la page le montre.
type vpnDeviceAccess struct {
	// Kind — `server` (un jeton de catalogue) ou `account` (une connexion à un compte).
	Kind    string `json:"kind"`
	Label   string `json:"label"`
	Account string `json:"account,omitempty"`
}

type vpnDevice struct {
	ID            int64   `json:"id"`
	Label         string  `json:"label"`
	Address       string  `json:"address"`
	CreatedAt     string  `json:"created_at"`
	LastHandshake *string `json:"last_handshake"`
	Received      int64   `json:"received"`
	Sent          int64   `json:"sent"`
	// Access — l'accès qui l'a livré ; absent pour un appareil ajouté à la main.
	Access *vpnDeviceAccess `json:"access,omitempty"`
	// Refused — pourquoi il ne passe plus, son accès gardé : `account_suspended`, `account_deactivated`, `access_expired`.
	Refused string `json:"refused,omitempty"`
}

type vpnView struct {
	// Mode — `off` ou `builtin`.
	Mode     string `json:"mode"`
	Running  bool   `json:"running"`
	Problem  string `json:"problem,omitempty"`
	Endpoint string `json:"endpoint"`
	Port     int    `json:"port"`
	// PortAtHome — le port se change à l'accueil de l'application ; sinon, sur le serveur (`./launch.sh setup`, `.env`).
	PortAtHome bool `json:"port_at_home"`
	// PublicKey — la clé publique du serveur, une fois qu'il a tourné.
	PublicKey string      `json:"public_key,omitempty"`
	Addresses []string    `json:"addresses"`
	Devices   []vpnDevice `json:"devices"`
	// ClientOn — le client VPN de cet appareil est allumé (vpn_client.go) : choisir le VPN intégré l'éteindrait.
	ClientOn bool `json:"client_on"`
}

type vpnPeerRow struct {
	id                        int64
	label, publicKey, address string
	createdAt                 string
	access                    *vpnDeviceAccess
	refused                   string
}

func (server *Server) vpnSetting(key string) string {
	var value string
	_ = server.db.QueryRow(`SELECT value FROM settings WHERE key = ?`, key).Scan(&value)

	return value
}

func (server *Server) setVPNSetting(key, value string) error {
	if value == "" {
		_, err := server.db.Exec(`DELETE FROM settings WHERE key = ?`, key)

		return err
	}
	_, err := server.db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value)

	return err
}

// vpnPeers — les appareils, avec l'accès qui les porte et ce qui le refuse : le compte suspendu ou désactivé, la
// connexion échue. Le jeton de catalogue n'échoit pas : on le révoque, et le tunnel part avec lui.
func (server *Server) vpnPeers() ([]vpnPeerRow, error) {
	rows, err := server.db.Query(`SELECT p.id, p.label, p.public_key, p.address, p.created_at,
			CASE WHEN p.federation_token_id IS NOT NULL THEN 'server' WHEN p.account_token_id IS NOT NULL THEN 'account' ELSE '' END,
			COALESCE(f.label, a.label, ''), COALESCE(u.username, ''),
			CASE WHEN u.suspended_at IS NOT NULL THEN 'account_suspended' WHEN u.deactivated_at IS NOT NULL THEN 'account_deactivated'
			     WHEN a.expires_at IS NOT NULL AND a.expires_at <= ? THEN 'access_expired' ELSE '' END
		FROM vpn_peers p
		LEFT JOIN federation_tokens f ON f.id = p.federation_token_id
		LEFT JOIN account_tokens a ON a.id = p.account_token_id
		LEFT JOIN users u ON u.id = a.user_id
		ORDER BY p.id`, time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var peers []vpnPeerRow
	for rows.Next() {
		var (
			peer                        vpnPeerRow
			kind, accessLabel, username string
		)
		if err := rows.Scan(&peer.id, &peer.label, &peer.publicKey, &peer.address, &peer.createdAt, &kind, &accessLabel, &username, &peer.refused); err != nil {
			return nil, err
		}
		if kind != "" {
			peer.access = &vpnDeviceAccess{Kind: kind, Label: accessLabel, Account: username}
		}
		peers = append(peers, peer)
	}

	return peers, rows.Err()
}

func (server *Server) vpnAddresses() []netip.Addr {
	if server.config.VPNAddresses == nil {
		return nil
	}

	return server.config.VPNAddresses()
}

// applyVPN — met le serveur dans l'état que disent les réglages : éteint, ou allumé avec les appareils de la base.
// Appelé au démarrage du service et après chaque geste de la page.
func (server *Server) applyVPN() {
	state := &server.vpn
	state.mu.Lock()
	defer state.mu.Unlock()

	if server.vpnMode() != vpnModeBuiltin || server.vpnSetting(vpnEndpointKey) == "" {
		if state.running != nil {
			state.running.Close()
			state.running = nil
			slog.Info("vpn stopped")
		}
		state.problem = ""

		return
	}
	if state.running == nil {
		if len(server.vpnAddresses()) == 0 {
			state.problem = "vpn_no_address"
			slog.Warn("vpn: no address of this server to reach through the tunnel (GAMEFLEX_PUBLIC_HOST)")

			return
		}
		key, err := vpn.LoadServerKey(config.KeysDir)
		if err != nil {
			state.problem = "vpn_failed"
			slog.Error("vpn: server key", "error", err)

			return
		}
		running, err := vpn.Start(vpn.Options{PrivateKey: key, Port: server.config.VPNPort, Allowed: server.vpnAddresses,
			OnActive: func(netip.Addr) { server.notifyVPN() }})
		if err != nil {
			state.problem = "vpn_failed"
			if errors.Is(err, syscall.EADDRINUSE) {
				state.problem = "vpn_port_busy"
			}
			slog.Error("vpn: start", "port", server.config.VPNPort, "error", err)

			return
		}
		state.running = running
		slog.Info("vpn started", "port", server.config.VPNPort)
	}
	state.problem = ""
	server.setVPNPeersLocked()
}

// setVPNPeersLocked — les appareils admis dans le serveur qui tourne : ceux de la base, sauf les refusés. Vrai s'ils
// ont changé depuis la dernière fois. `server.vpn.mu` tenu.
func (server *Server) setVPNPeersLocked() bool {
	state := &server.vpn
	rows, err := server.vpnPeers()
	if err != nil {
		slog.Error("vpn: devices", "error", err)

		return false
	}
	peers := make([]vpn.Peer, 0, len(rows))
	var applied strings.Builder
	for _, row := range rows {
		key, keyErr := vpn.ParseKey(row.publicKey)
		address, addressErr := netip.ParseAddr(row.address)
		if keyErr != nil || addressErr != nil || row.refused != "" {
			continue
		}
		peers = append(peers, vpn.Peer{PublicKey: key, Address: address})
		fmt.Fprintf(&applied, "%s=%s;", row.publicKey, row.address)
	}
	if err := state.running.SetPeers(peers); err != nil {
		slog.Error("vpn: set devices", "error", err)

		return false
	}
	changed := applied.String() != state.applied
	state.applied = applied.String()

	return changed
}

// refreshVPNPeers — un accès a bougé (accountsChanged) : les tunnels suivent, sans rien redémarrer, et la page se
// réveille si un appareil est entré ou sorti.
func (server *Server) refreshVPNPeers() {
	state := &server.vpn
	state.mu.Lock()
	changed := state.running != nil && server.setVPNPeersLocked()
	state.mu.Unlock()
	if changed {
		server.notifyVPN()
	}
}

// vpnDeviceLabel — le nom d'un appareil livré : celui qu'il se donne à l'échange, sinon celui de son accès.
func vpnDeviceLabel(from, accessLabel string) string {
	label := strings.TrimSpace(from)
	if label == "" {
		label = accessLabel
	}
	if runes := []rune(label); len(runes) > 64 {
		label = string(runes[:64])
	}

	return label
}

// deliverVPN — le tunnel d'un appareil qui vient de recevoir son accès : son adresse dans le tunnel, attachée à
// l'accès, et le bloc `vpn` de la réponse. Rien (nil) si l'appareil n'a pas donné de clé, si le VPN intégré est éteint
// ou en panne, ou s'il n'a pas d'adresse publique : l'accès est livré quand même, sans tunnel. Une clé déjà connue
// passe à ce nouvel accès (un appareil qu'on appaire de nouveau).
func (server *Server) deliverVPN(devicePublicKey string, label string, access vpnAccess) *VPNTunnel {
	if strings.TrimSpace(devicePublicKey) == "" {
		return nil
	}
	key, err := vpn.ParseKey(strings.TrimSpace(devicePublicKey))
	if err != nil {
		slog.Warn("vpn: the device key is not a WireGuard key, no tunnel delivered")

		return nil
	}
	server.vpn.mu.Lock()
	running := server.vpn.running != nil
	server.vpn.mu.Unlock()
	endpoint := server.vpnEndpoint()
	if !running || endpoint == "" || len(server.vpnAddresses()) == 0 {
		return nil
	}
	serverKey, err := vpn.ReadServerKey(config.KeysDir)
	if err != nil {
		return nil
	}
	var federationID, accountID any
	if access.federation > 0 {
		federationID = access.federation
	}
	if access.account > 0 {
		accountID = access.account
	}

	block := func(address string) *VPNTunnel {
		return &VPNTunnel{ServerKey: serverKey.Public().String(), Endpoint: endpoint, Address: address,
			AllowedIPs: server.vpnAllowedIPs(), Keepalive: vpnKeepalive}
	}

	server.vpn.alloc.Lock()
	// Le même appareil, pour le même accès, qui redemande son tunnel (V4) : il garde son adresse.
	var kept string
	_ = server.db.QueryRow(`SELECT address FROM vpn_peers WHERE public_key = ? AND federation_token_id IS ? AND account_token_id IS ?`,
		key.String(), federationID, accountID).Scan(&kept)
	if kept != "" {
		server.vpn.alloc.Unlock()

		return block(kept)
	}
	_, _ = server.db.Exec(`DELETE FROM vpn_peers WHERE public_key = ?`, key.String())
	address, err := server.freeVPNAddress()
	if err == nil {
		_, err = server.db.Exec(`INSERT INTO vpn_peers (label, public_key, address, federation_token_id, account_token_id) VALUES (?, ?, ?, ?, ?)`,
			label, key.String(), address.String(), federationID, accountID)
	}
	server.vpn.alloc.Unlock()
	if err != nil {
		slog.Error("vpn: deliver a tunnel", "device", label, "error", err)

		return nil
	}
	server.applyVPN()
	server.notifyVPN()
	slog.Info("vpn: tunnel delivered", "device", label, "address", address)

	return block(address.String())
}

// ErrVPNKey — la clé donnée n'est pas une clé publique WireGuard.
var ErrVPNKey = errors.New("not a WireGuard public key")

// TunnelForToken — le tunnel d'un appareil qui présente le jeton d'un accès qu'il tient déjà (un jeton de catalogue,
// sinon la connexion à un compte), attaché à cet accès (deliverVPN). nil sans erreur : le VPN intégré est éteint, en
// attente de son adresse publique, ou en panne. Un jeton refusé rend ErrCatalogTokenRefused ou ErrTokenRefused (un
// compte désactivé compris).
func (server *Server) TunnelForToken(token, vpnKey, from string) (*VPNTunnel, error) {
	if _, err := vpn.ParseKey(strings.TrimSpace(vpnKey)); err != nil {
		return nil, ErrVPNKey
	}
	item, err := server.verifyFederationToken(token)
	if err == nil {
		return server.deliverVPN(vpnKey, vpnDeviceLabel(from, item.Label), vpnAccess{federation: item.ID}), nil
	}
	if !errors.Is(err, ErrCatalogTokenRefused) {
		return nil, err
	}
	account, err := server.AccountByToken(token)
	if err != nil {
		return nil, err
	}

	return server.deliverVPN(vpnKey, vpnDeviceLabel(from, account.Username), vpnAccess{account: account.TokenID}), nil
}

// handleVPNTunnel — POST /api/v1/vpn/tunnel {vpnKey, from?}, avec le jeton d'un accès (TunnelForToken).
func (server *Server) handleVPNTunnel(w http.ResponseWriter, r *http.Request) {
	var body struct {
		VPNKey string `json:"vpnKey"`
		From   string `json:"from"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	tunnel, err := server.TunnelForToken(auth.BearerToken(r), body.VPNKey, body.From)
	switch {
	case errors.Is(err, ErrVPNKey):
		respondErrorCode(w, http.StatusBadRequest, "vpn_key_invalid", "This is not a WireGuard public key.")
	case errors.Is(err, ErrCatalogTokenRefused), errors.Is(err, ErrTokenRefused):
		respondErrorCode(w, http.StatusUnauthorized, "token_refused", "This access is not valid here.")
	case err != nil:
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
	default:
		respondItem(w, http.StatusOK, map[string]any{"vpn": tunnel})
	}
}

// vpnAllowedIPs — les adresses du serveur qui passent par le tunnel, en /32.
func (server *Server) vpnAllowedIPs() []string {
	allowed := make([]string, 0, len(server.vpnAddresses()))
	for _, target := range server.vpnAddresses() {
		allowed = append(allowed, target.String()+"/32")
	}

	return allowed
}

// notifyVPN — réveille la page du VPN de chaque administrateur connecté.
func (server *Server) notifyVPN() {
	if server.presence == nil {
		return
	}
	rows, err := server.db.Query(`SELECT id FROM users WHERE role_level <= ?`, auth.RoleAdmin)
	if err != nil {
		return
	}
	var admins []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			admins = append(admins, id)
		}
	}
	rows.Close()
	for _, id := range admins {
		server.presence.SendToUser(id, map[string]any{"type": "vpn"})
	}
}

// vpnEndpoint — l'adresse publique telle que la reçoit un appareil : le port du VPN ajouté s'il manque.
func (server *Server) vpnEndpoint() string {
	endpoint := server.vpnSetting(vpnEndpointKey)
	if endpoint == "" {
		return ""
	}
	if _, _, err := net.SplitHostPort(endpoint); err == nil {
		return endpoint
	}

	return net.JoinHostPort(endpoint, strconv.Itoa(server.config.VPNPort))
}

// validVPNEndpoint — un nom ou une adresse, et peut-être `:port`.
func validVPNEndpoint(endpoint string) bool {
	host := endpoint
	if splitHost, port, err := net.SplitHostPort(endpoint); err == nil {
		number, convErr := strconv.Atoi(port)
		if convErr != nil || number < 1 || number > 65535 {
			return false
		}
		host = splitHost
	}
	if _, err := netip.ParseAddr(host); err == nil {
		return true
	}

	return vpnHostPattern.MatchString(host)
}

func (server *Server) vpnView() (vpnView, error) {
	view := vpnView{
		Mode:       server.vpnMode(),
		Endpoint:   server.vpnSetting(vpnEndpointKey),
		Port:       server.config.VPNPort,
		PortAtHome: server.config.VPNPortAtHome,
		Addresses:  []string{},
		Devices:    []vpnDevice{},
		ClientOn:   server.VPNClientOn(),
	}
	for _, address := range server.vpnAddresses() {
		view.Addresses = append(view.Addresses, address.String())
	}
	if key, err := vpn.ReadServerKey(config.KeysDir); err == nil {
		view.PublicKey = key.Public().String()
	}

	server.vpn.mu.Lock()
	view.Running = server.vpn.running != nil
	view.Problem = server.vpn.problem
	var status []vpn.PeerStatus
	if server.vpn.running != nil {
		status, _ = server.vpn.running.Status()
	}
	server.vpn.mu.Unlock()

	rows, err := server.vpnPeers()
	if err != nil {
		return view, err
	}
	for _, row := range rows {
		device := vpnDevice{ID: row.id, Label: row.label, Address: row.address, CreatedAt: row.createdAt, Access: row.access, Refused: row.refused}
		for _, peer := range status {
			if peer.PublicKey.String() != row.publicKey {
				continue
			}
			if !peer.LastHandshake.IsZero() {
				stamp := peer.LastHandshake.UTC().Format("2006-01-02T15:04:05Z")
				device.LastHandshake = &stamp
			}
			device.Received, device.Sent = peer.Received, peer.Sent
		}
		view.Devices = append(view.Devices, device)
	}

	return view, nil
}

// handleGetVPN — GET /api/v1/vpn.
func (server *Server) handleGetVPN(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	view, err := server.vpnView()
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}

	respondItem(w, http.StatusOK, view)
}

// handlePutVPN — PUT /api/v1/vpn {mode?, endpoint?}. Un champ absent ne change pas ; une adresse vide se retire.
func (server *Server) handlePutVPN(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	var body struct {
		Mode     *string `json:"mode"`
		Endpoint *string `json:"endpoint"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	if body.Mode != nil && *body.Mode != vpnModeOff && *body.Mode != vpnModeBuiltin {
		respondErrorCode(w, http.StatusBadRequest, "vpn_mode_invalid", "The mode is off or builtin.")
		return
	}
	if body.Endpoint != nil {
		endpoint := strings.TrimSpace(*body.Endpoint)
		if endpoint != "" && !validVPNEndpoint(endpoint) {
			respondErrorCode(w, http.StatusBadRequest, "vpn_endpoint_invalid", "The public address is a host name or an IP address, with an optional port.")
			return
		}
		if err := server.setVPNSetting(vpnEndpointKey, endpoint); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
	}
	if body.Mode != nil {
		value := *body.Mode
		if value == vpnModeOff {
			value = ""
		}
		if err := server.setVPNSetting(vpnModeKey, value); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		// Serveur ou client, un à la fois (vpn_client.go) : le VPN intégré en marche éteint le client de cet appareil.
		if value == vpnModeBuiltin && server.VPNClientOn() {
			if err := server.setVPNSetting(vpnClientKey, ""); err != nil {
				respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
				return
			}
		}
	}
	if body.Mode != nil || body.Endpoint != nil {
		server.applyVPN()
	}
	server.notifyVPN()
	if body.Mode != nil {
		server.vpnClientChanged()
	}

	server.handleGetVPN(w, r, principal)
}

// freeVPNAddress — la première adresse du tunnel qu'aucun appareil n'a.
func (server *Server) freeVPNAddress() (netip.Addr, error) {
	rows, err := server.vpnPeers()
	if err != nil {
		return netip.Addr{}, err
	}
	taken := map[string]bool{}
	for _, row := range rows {
		taken[row.address] = true
	}
	// .0 est le réseau, .1 serait le serveur : on commence à .2, et on saute les .0 et .255 de chaque tranche.
	for address := vpnSubnet.Addr().Next().Next(); vpnSubnet.Contains(address); address = address.Next() {
		last := address.As4()[3]
		if last == 0 || last == 255 || taken[address.String()] {
			continue
		}

		return address, nil
	}

	return netip.Addr{}, errors.New("vpn: no free address")
}

// vpnConfig — le fichier `.conf` d'un appareil, tel que l'importe l'application WireGuard.
func (server *Server) vpnConfig(private vpn.Key, address netip.Addr) (string, error) {
	serverKey, err := vpn.LoadServerKey(config.KeysDir)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("[Interface]\nPrivateKey = %s\nAddress = %s/32\n\n[Peer]\nPublicKey = %s\nEndpoint = %s\nAllowedIPs = %s\nPersistentKeepalive = %d\n",
		private, address, serverKey.Public(), server.vpnEndpoint(), strings.Join(server.vpnAllowedIPs(), ", "), vpnKeepalive), nil
}

// handleCreateVPNDevice — POST /api/v1/vpn/devices {label} → {item: l'appareil, config: son `.conf`}.
func (server *Server) handleCreateVPNDevice(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	var body struct {
		Label string `json:"label"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	label := strings.TrimSpace(body.Label)
	if label == "" || len([]rune(label)) > 64 {
		respondErrorCode(w, http.StatusBadRequest, "vpn_label_invalid", "A device name has 1 to 64 characters.")
		return
	}
	if server.vpnEndpoint() == "" {
		respondErrorCode(w, http.StatusConflict, "vpn_endpoint_required", "Set the public address before adding a device.")
		return
	}
	if len(server.vpnAddresses()) == 0 {
		respondErrorCode(w, http.StatusConflict, "vpn_no_address", "This server has no address to reach through the tunnel.")
		return
	}
	private, err := vpn.NewPrivateKey()
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	server.vpn.alloc.Lock()
	address, err := server.freeVPNAddress()
	if err != nil {
		server.vpn.alloc.Unlock()
		respondErrorCode(w, http.StatusConflict, "vpn_full", "No address is left in the tunnel.")
		return
	}
	text, err := server.vpnConfig(private, address)
	if err != nil {
		server.vpn.alloc.Unlock()
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	result, err := server.db.Exec(`INSERT INTO vpn_peers (label, public_key, address, created_by_id) VALUES (?, ?, ?, ?)`,
		label, private.Public().String(), address.String(), principal.ID)
	server.vpn.alloc.Unlock()
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	id, _ := result.LastInsertId()
	server.applyVPN()
	server.notifyVPN()

	var device vpnDevice
	if err := server.db.QueryRow(`SELECT id, label, address, created_at FROM vpn_peers WHERE id = ?`, id).
		Scan(&device.ID, &device.Label, &device.Address, &device.CreatedAt); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	respondItem(w, http.StatusCreated, struct {
		vpnDevice
		Config string `json:"config"`
	}{device, text})
}

// handleDeleteVPNDevice — DELETE /api/v1/vpn/devices/{id}.
func (server *Server) handleDeleteVPNDevice(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Device not found.")
		return
	}
	result, err := server.db.Exec(`DELETE FROM vpn_peers WHERE id = ?`, id)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		respondErrorCode(w, http.StatusNotFound, "not_found", "Device not found.")
		return
	}
	server.applyVPN()
	server.notifyVPN()

	server.handleGetVPN(w, r, principal)
}
