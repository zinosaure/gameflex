package api

import (
	"net/http"
	"net/netip"
	"testing"
	"time"

	"gameflex/credential/internal/config"
	"gameflex/credential/internal/vpn"
)

// LE CLIENT VPN DE CET APPAREIL (V4) : éteint par défaut ; allumé, il éteint le VPN intégré, et le VPN intégré mis en
// marche l'éteint ; un tunnel reçu est gardé par serveur rejoint et part avec lui ; la clé du client n'est pas celle du
// serveur ; le kernel est réveillé à chaque changement.
func TestTheVPNClientIsOneAtATimeWithTheServer(t *testing.T) {
	server, db := tokenServer(t)
	server.config.VPNPort = vpnTestPort(t)
	server.config.VPNAddresses = func() []netip.Addr { return []netip.Addr{netip.MustParseAddr("192.0.2.10")} }
	t.Cleanup(func() {
		if server.vpn.running != nil {
			server.vpn.running.Close()
		}
	})
	woken := make(chan struct{}, 16)
	server.OnVPNClientChanged(func() { woken <- struct{}{} })
	wake := func(what string) {
		t.Helper()
		select {
		case <-woken:
		case <-time.After(2 * time.Second):
			t.Fatalf("%s : le kernel n'a pas été réveillé", what)
		}
	}

	if server.VPNClientOn() {
		t.Fatal("le client doit être éteint par défaut")
	}
	if err := server.setVPNSetting(vpnModeKey, vpnModeBuiltin); err != nil {
		t.Fatal(err)
	}
	if err := server.SetVPNClient(true); err != nil {
		t.Fatal(err)
	}
	wake("le client allumé")
	if !server.VPNClientOn() || server.VPNServerOn() {
		t.Fatalf("allumer le client éteint le serveur : client %v, serveur %v", server.VPNClientOn(), server.VPNServerOn())
	}
	// La page du VPN intégré le dit.
	if view, err := server.vpnView(); err != nil || !view.ClientOn || view.Mode != vpnModeOff {
		t.Fatalf("la vue du serveur = %+v, %v", view, err)
	}

	// Le VPN intégré remis en marche par sa page : le client s'éteint.
	if recorder := adminCall(server, server.handlePutVPN, http.MethodPut, "", `{"mode":"builtin"}`); recorder.Code != http.StatusOK {
		t.Fatalf("le VPN intégré en marche : %d %s", recorder.Code, recorder.Body.String())
	}
	wake("le serveur en marche")
	if server.VPNClientOn() || !server.VPNServerOn() {
		t.Fatalf("le serveur en marche éteint le client : client %v, serveur %v", server.VPNClientOn(), server.VPNServerOn())
	}

	// Un tunnel reçu d'un serveur rejoint, gardé, puis parti avec lui.
	result, err := db.Exec(`INSERT INTO federation_servers (link, token, hostname, identity, created_at) VALUES ('https://ami.example', 'jeton', 'ami', 'ami', '2026-12-08')`)
	if err != nil {
		t.Fatal(err)
	}
	friend, _ := result.LastInsertId()
	tunnel := VPNClientTunnel{ServerKey: "clé", Endpoint: "ami.example:51820", Address: "10.77.0.4", AllowedIPs: []string{"192.0.2.20/32", "192.0.2.21/32"}, Keepalive: 25}
	if err := server.SetVPNClientTunnel(friend, &tunnel); err != nil {
		t.Fatal(err)
	}
	kept, err := server.VPNClientTunnels()
	if err != nil || len(kept) != 1 || kept[friend].Address != "10.77.0.4" || len(kept[friend].AllowedIPs) != 2 || kept[friend].AllowedIPs[1] != "192.0.2.21/32" {
		t.Fatalf("le tunnel gardé : %+v %v", kept, err)
	}
	tunnel.Address = "10.77.0.5"
	if err := server.SetVPNClientTunnel(friend, &tunnel); err != nil {
		t.Fatal(err)
	}
	if kept, _ = server.VPNClientTunnels(); kept[friend].Address != "10.77.0.5" {
		t.Fatalf("le tunnel remplacé : %+v", kept)
	}
	if _, err := db.Exec(`DELETE FROM federation_servers WHERE id = ?`, friend); err != nil {
		t.Fatal(err)
	}
	if kept, _ = server.VPNClientTunnels(); len(kept) != 0 {
		t.Fatalf("le serveur retiré, son tunnel reste : %+v", kept)
	}

	// La clé du client : tirée une fois, gardée, et pas celle du serveur.
	private, public, err := server.VPNClientKey()
	if err != nil || private == "" || public == "" {
		t.Fatalf("la clé du client : %v", err)
	}
	if again, _, _ := server.VPNClientKey(); again != private {
		t.Fatal("la clé du client a changé d'un appel à l'autre")
	}
	serverKey, err := vpn.LoadServerKey(config.KeysDir)
	if err != nil || serverKey.String() == private {
		t.Fatalf("la clé du client est celle du serveur : %v", err)
	}
}
