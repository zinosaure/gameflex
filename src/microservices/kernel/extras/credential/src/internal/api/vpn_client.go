package api

// LE CLIENT VPN DE CET APPAREIL (chantier 101, V4) : GameFlex OS, l'AppImage et l'application rejoignent d'autres
// serveurs, et peuvent y passer par le tunnel que chacun livre. Ce service en garde l'état — l'interrupteur, éteint par
// défaut, et les tunnels reçus, un par serveur rejoint (vpn_client_tunnels, retirés avec lui) ; le kernel de l'appareil
// les demande (`POST /api/v1/vpn/tunnel` du serveur, avec son jeton de catalogue) et les monte par le système
// (NetworkManager sur l'OS et l'AppImage). Sa clé privée est dans keys/vpn-client.key.
//
// SERVEUR OU CLIENT, UN À LA FOIS (le porteur, 2026-12-07 : « Il peut faire serveur et peut aussi être rajouté à un
// serveur vpn. Mais il pourra faire que un à la fois j'imagine. ») : allumer le client éteint le VPN intégré de cet
// appareil, et mettre le VPN intégré en marche éteint le client (handlePutVPN).
//
// Le kernel suit ce qui change (OnVPNClientChanged) : l'interrupteur, un serveur rejoint ou retiré, le mode du VPN
// intégré. Jamais de sondage.

import (
	"strings"
	"sync"

	"gameflex/credential/internal/config"
	"gameflex/credential/internal/vpn"
)

const vpnClientKey = "vpn_client"

// VPNClientTunnel — un tunnel reçu d'un serveur rejoint.
type VPNClientTunnel struct {
	ServerKey  string
	Endpoint   string
	Address    string
	AllowedIPs []string
	Keepalive  int
}

// vpnClientListeners — ceux qui suivent le client (le kernel de l'appareil).
type vpnClientListeners struct {
	mu        sync.Mutex
	callbacks []func()
}

// OnVPNClientChanged — `callback` après chaque changement qui touche le client : l'interrupteur, un serveur rejoint ou
// retiré, le mode du VPN intégré. Appelé hors de tout verrou, dans sa propre goroutine.
func (server *Server) OnVPNClientChanged(callback func()) {
	server.vpnClient.mu.Lock()
	server.vpnClient.callbacks = append(server.vpnClient.callbacks, callback)
	server.vpnClient.mu.Unlock()
}

func (server *Server) vpnClientChanged() {
	server.vpnClient.mu.Lock()
	callbacks := append([]func(){}, server.vpnClient.callbacks...)
	server.vpnClient.mu.Unlock()
	for _, callback := range callbacks {
		go callback()
	}
}

// VPNClientOn — le client est-il allumé ? Éteint par défaut.
func (server *Server) VPNClientOn() bool {
	return server.vpnSetting(vpnClientKey) == "on"
}

// SetVPNClient — allumer ou éteindre le client. Allumé, il éteint le VPN intégré de cet appareil s'il tournait : un à
// la fois.
func (server *Server) SetVPNClient(on bool) error {
	value := ""
	if on {
		value = "on"
	}
	if err := server.setVPNSetting(vpnClientKey, value); err != nil {
		return err
	}
	if on && server.vpnMode() == vpnModeBuiltin {
		if err := server.setVPNSetting(vpnModeKey, ""); err != nil {
			return err
		}
		server.applyVPN()
	}
	// La page du VPN intégré le dit (vpnView.ClientOn).
	server.notifyVPN()
	server.vpnClientChanged()

	return nil
}

// VPNClientKey — la clé publique de cet appareil comme client, et sa clé privée, tirée au premier appel.
func (server *Server) VPNClientKey() (private, public string, err error) {
	key, err := vpn.LoadClientKey(config.KeysDir)
	if err != nil {
		return "", "", err
	}

	return key.String(), key.Public().String(), nil
}

// VPNClientTunnels — les tunnels reçus, par identifiant de serveur rejoint.
func (server *Server) VPNClientTunnels() (map[int64]VPNClientTunnel, error) {
	rows, err := server.db.Query(`SELECT server_id, server_key, endpoint, address, allowed_ips, keepalive FROM vpn_client_tunnels`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tunnels := map[int64]VPNClientTunnel{}
	for rows.Next() {
		var (
			id      int64
			tunnel  VPNClientTunnel
			allowed string
		)
		if err := rows.Scan(&id, &tunnel.ServerKey, &tunnel.Endpoint, &tunnel.Address, &allowed, &tunnel.Keepalive); err != nil {
			return nil, err
		}
		tunnel.AllowedIPs = strings.Split(allowed, ",")
		tunnels[id] = tunnel
	}

	return tunnels, rows.Err()
}

// SetVPNClientTunnel — garder le tunnel reçu d'un serveur rejoint ; nil l'oublie.
func (server *Server) SetVPNClientTunnel(serverID int64, tunnel *VPNClientTunnel) error {
	if tunnel == nil {
		_, err := server.db.Exec(`DELETE FROM vpn_client_tunnels WHERE server_id = ?`, serverID)

		return err
	}
	_, err := server.db.Exec(`INSERT INTO vpn_client_tunnels (server_id, server_key, endpoint, address, allowed_ips, keepalive) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(server_id) DO UPDATE SET server_key = excluded.server_key, endpoint = excluded.endpoint, address = excluded.address,
		allowed_ips = excluded.allowed_ips, keepalive = excluded.keepalive`,
		serverID, tunnel.ServerKey, tunnel.Endpoint, tunnel.Address, strings.Join(tunnel.AllowedIPs, ","), tunnel.Keepalive)

	return err
}

// VPNServerOn — le VPN intégré de cet appareil est-il en marche (le mode `builtin`) ? La page du client le dit : il
// l'éteindrait.
func (server *Server) VPNServerOn() bool {
	return server.vpnMode() == vpnModeBuiltin
}
