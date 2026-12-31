package api

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"strings"
	"testing"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/config"
	"gameflex/credential/internal/vpn"
)

// vpnTestPort — un port UDP libre à cet instant.
func vpnTestPort(t *testing.T) int {
	t.Helper()
	socket, err := net.ListenUDP("udp", &net.UDPAddr{})
	if err != nil {
		t.Fatal(err)
	}
	defer socket.Close()

	return socket.LocalAddr().(*net.UDPAddr).Port
}

type vpnAnswer struct {
	vpnView
	vpnDevice
	Config string `json:"config"`
}

// LE VPN INTÉGRÉ, DE BOUT EN BOUT : éteint d'abord, l'adresse publique exigée avant tout appareil, allumé, deux
// appareils avec leur fichier, l'un retiré, éteint ; un port déjà pris se dit au lieu d'échouer en silence.
func TestTheIntegratedVPNIsSetUpFromTheAdministration(t *testing.T) {
	server, db := tokenServer(t)
	port := vpnTestPort(t)
	server.config.VPNPort = port
	server.config.VPNAddresses = func() []netip.Addr { return []netip.Addr{netip.MustParseAddr("192.0.2.10")} }
	t.Cleanup(func() {
		if server.vpn.running != nil {
			server.vpn.running.Close()
		}
	})
	admin := auth.Principal{ID: userIDOf(t, db, "admin"), Username: "admin", RoleLevel: auth.RoleAdmin}
	call := func(method, path, body string, handler func(http.ResponseWriter, *http.Request, auth.Principal)) (int, vpnAnswer) {
		t.Helper()
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		if index := strings.LastIndex(path, "/devices/"); index >= 0 {
			request.SetPathValue("id", path[index+len("/devices/"):])
		}
		handler(recorder, request, admin)
		var envelope struct {
			Item      vpnAnswer `json:"item"`
			Exception struct {
				Code string `json:"code"`
			} `json:"exception"`
		}
		_ = json.Unmarshal(recorder.Body.Bytes(), &envelope)
		if envelope.Exception.Code != "" {
			envelope.Item.Problem = envelope.Exception.Code
		}

		return recorder.Code, envelope.Item
	}

	// Un serveur : son port se change sur lui (`.env`), pas à l'accueil d'une application (`#898`).
	if code, view := call(http.MethodGet, "/api/v1/vpn", "", server.handleGetVPN); code != http.StatusOK || view.Mode != "off" || view.Running || len(view.Devices) != 0 ||
		view.Port != port || view.PortAtHome {
		t.Fatalf("au départ : %d %+v", code, view)
	}
	server.config.VPNPortAtHome = true
	if _, view := call(http.MethodGet, "/api/v1/vpn", "", server.handleGetVPN); !view.PortAtHome {
		t.Fatalf("un téléphone, un PC : le port se change à l'accueil : %+v", view)
	}
	server.config.VPNPortAtHome = false
	if code, answer := call(http.MethodPost, "/api/v1/vpn/devices", `{"label":"Téléphone"}`, server.handleCreateVPNDevice); code != http.StatusConflict || answer.Problem != "vpn_endpoint_required" {
		t.Fatalf("un appareil sans adresse publique : %d %+v", code, answer)
	}
	for _, endpoint := range []string{"http://vpn.example.org", "vpn.example.org/chemin", "vpn.example.org:99999", "-vpn"} {
		if code, _ := call(http.MethodPut, "/api/v1/vpn", `{"endpoint":"`+endpoint+`"}`, server.handlePutVPN); code != http.StatusBadRequest {
			t.Fatalf("adresse %q acceptée : %d", endpoint, code)
		}
	}
	if code, view := call(http.MethodPut, "/api/v1/vpn", `{"endpoint":" vpn.example.org "}`, server.handlePutVPN); code != http.StatusOK || view.Endpoint != "vpn.example.org" || view.Running {
		t.Fatalf("l'adresse publique : %d %+v", code, view)
	}

	if code, view := call(http.MethodPut, "/api/v1/vpn", `{"mode":"partout"}`, server.handlePutVPN); code != http.StatusBadRequest || view.Problem != "vpn_mode_invalid" {
		t.Fatalf("un mode inconnu : %d %+v", code, view)
	}
	code, view := call(http.MethodPut, "/api/v1/vpn", `{"mode":"builtin"}`, server.handlePutVPN)
	if code != http.StatusOK || view.Mode != "builtin" || !view.Running || view.Problem != "" || view.PublicKey == "" {
		t.Fatalf("allumé : %d %+v", code, view)
	}

	code, first := call(http.MethodPost, "/api/v1/vpn/devices", `{"label":"Téléphone"}`, server.handleCreateVPNDevice)
	if code != http.StatusCreated || first.Address != "10.77.0.2" || first.Label != "Téléphone" {
		t.Fatalf("le premier appareil : %d %+v", code, first)
	}
	for _, line := range []string{"Address = 10.77.0.2/32", "PublicKey = " + view.PublicKey, "Endpoint = vpn.example.org:", "AllowedIPs = 192.0.2.10/32", "PersistentKeepalive = 25", "PrivateKey = "} {
		if !strings.Contains(first.Config, line) {
			t.Fatalf("le fichier n'a pas %q :\n%s", line, first.Config)
		}
	}
	if code, second := call(http.MethodPost, "/api/v1/vpn/devices", `{"label":"Tablette"}`, server.handleCreateVPNDevice); code != http.StatusCreated || second.Address != "10.77.0.3" {
		t.Fatalf("le second appareil : %d %+v", code, second)
	}
	if code, _ := call(http.MethodPost, "/api/v1/vpn/devices", `{"label":"  "}`, server.handleCreateVPNDevice); code != http.StatusBadRequest {
		t.Fatalf("un appareil sans nom : %d", code)
	}
	if status, _ := server.vpn.running.Status(); len(status) != 2 {
		t.Fatalf("le serveur connaît %d appareils", len(status))
	}

	path := "/api/v1/vpn/devices/" + strconv.FormatInt(first.ID, 10)
	if code, view := call(http.MethodDelete, path, "", server.handleDeleteVPNDevice); code != http.StatusOK || len(view.Devices) != 1 || view.Devices[0].Label != "Tablette" {
		t.Fatalf("un appareil retiré : %d %+v", code, view)
	}
	if status, _ := server.vpn.running.Status(); len(status) != 1 {
		t.Fatalf("le serveur connaît encore %d appareils", len(status))
	}
	if code, _ := call(http.MethodDelete, path, "", server.handleDeleteVPNDevice); code != http.StatusNotFound {
		t.Fatalf("un appareil retiré deux fois : %d", code)
	}

	// Éteint : le nôtre s'arrête, ses appareils restent pour le jour où il revient.
	if code, view := call(http.MethodPut, "/api/v1/vpn", `{"mode":"off"}`, server.handlePutVPN); code != http.StatusOK || view.Mode != "off" || view.Running || len(view.Devices) != 1 {
		t.Fatalf("éteint, les appareils gardés : %d %+v", code, view)
	}
	// « Mon propre VPN » est parti (`#898`) : refusé.
	if code, _ := call(http.MethodPut, "/api/v1/vpn", `{"mode":"own"}`, server.handlePutVPN); code != http.StatusBadRequest {
		t.Fatalf("le mode own : %d", code)
	}
	// Intégré, l'adresse publique retirée : il n'écoute plus, en attente d'elle.
	if code, view := call(http.MethodPut, "/api/v1/vpn", `{"mode":"builtin","endpoint":""}`, server.handlePutVPN); code != http.StatusOK || view.Mode != "builtin" || view.Running {
		t.Fatalf("intégré sans adresse publique : %d %+v", code, view)
	}
	if code, view := call(http.MethodPut, "/api/v1/vpn", `{"mode":"off","endpoint":"vpn.example.org"}`, server.handlePutVPN); code != http.StatusOK || view.Mode != "off" || view.Running {
		t.Fatalf("éteint : %d %+v", code, view)
	}

	busy, err := net.ListenUDP("udp", &net.UDPAddr{Port: port})
	if err != nil {
		t.Fatal(err)
	}
	defer busy.Close()
	if code, view := call(http.MethodPut, "/api/v1/vpn", `{"mode":"builtin"}`, server.handlePutVPN); code != http.StatusOK || view.Running || view.Problem != "vpn_port_busy" {
		t.Fatalf("un port déjà pris : %d %+v", code, view)
	}
}

// LA LIVRAISON À L'APPAIRAGE (V3) : un appareil qui échange une invitation avec sa clé publique reçoit son tunnel dans
// la réponse, attaché à l'accès né là ; sans clé, ou le VPN éteint, l'accès vient seul. Révoquer le jeton retire le
// tunnel ; suspendre le compte d'une connexion le refuse, lever la suspension le rend — sans couper les autres.
// salonTwin — la moitié du jumelage qu'apporte le serveur « Salon » en échangeant un code (chantier 107).
var salonTwin = Twin{Link: "https://salon.example", Token: "jeton-que-salon-nous-delivre-0123456789"}

func TestTheTunnelIsDeliveredWithTheAccessAndLeavesWithIt(t *testing.T) {
	server, db := tokenServer(t)
	server.logins = newLoginLimiter()
	server.config.VPNPort = vpnTestPort(t)
	server.config.VPNAddresses = func() []netip.Addr { return []netip.Addr{netip.MustParseAddr("192.0.2.10")} }
	t.Cleanup(func() {
		if server.vpn.running != nil {
			server.vpn.running.Close()
		}
	})
	devicePrivate, _ := vpn.NewPrivateKey()
	deviceKey := devicePrivate.Public().String()
	marcPrivate, _ := vpn.NewPrivateKey()
	marcKey := marcPrivate.Public().String()
	marc := auth.Principal{ID: userIDOf(t, db, "marc"), Username: "marc", DisplayName: "marc", RoleLevel: auth.RoleUser}
	view := func() vpnView {
		t.Helper()
		got, err := server.vpnView()
		if err != nil {
			t.Fatal(err)
		}

		return got
	}
	admitted := func() int {
		t.Helper()
		status, err := server.vpn.running.Status()
		if err != nil {
			t.Fatal(err)
		}

		return len(status)
	}

	// Le VPN éteint : l'accès vient seul, même avec une clé.
	invitation := newCode(t, server, inviter, `{"kind":"federation"}`)
	redeemed, err := server.RedeemInvitation(invitation.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", deviceKey, salonTwin)
	if err != nil || redeemed.VPN != nil || redeemed.Token == "" {
		t.Fatalf("VPN éteint : %+v %v", redeemed, err)
	}

	if err := server.setVPNSetting(vpnModeKey, vpnModeBuiltin); err != nil {
		t.Fatal(err)
	}
	server.applyVPN()
	// Allumé sans adresse publique : pas de tunnel non plus, l'appareil ne saurait pas où le monter.
	invitation = newCode(t, server, inviter, `{"kind":"federation"}`)
	if redeemed, _ = server.RedeemInvitation(invitation.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", deviceKey, salonTwin); redeemed.VPN != nil {
		t.Fatalf("sans adresse publique : %+v", redeemed.VPN)
	}
	if err := server.setVPNSetting(vpnEndpointKey, "vpn.example.org"); err != nil {
		t.Fatal(err)
	}
	server.applyVPN()

	// Une clé qui n'en est pas une : l'accès, sans tunnel.
	invitation = newCode(t, server, inviter, `{"kind":"federation"}`)
	if redeemed, _ = server.RedeemInvitation(invitation.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", "pas-une-clé", salonTwin); redeemed.VPN != nil || redeemed.Token == "" {
		t.Fatalf("clé invalide : %+v", redeemed)
	}

	// Le serveur « Salon » : son tunnel, sous le nom qu'il se donne, attaché à son jeton de catalogue.
	invitation = newCode(t, server, inviter, `{"kind":"federation"}`)
	redeemed, err = server.RedeemInvitation(invitation.Code, InvitationFederation, "", "Salon de Marc", "10.0.0.2", "server", deviceKey, salonTwin)
	if err != nil || redeemed.VPN == nil {
		t.Fatalf("livraison : %+v %v", redeemed, err)
	}
	serverKey, _ := vpn.ReadServerKey(config.KeysDir)
	tunnel := redeemed.VPN
	if tunnel.ServerKey != serverKey.Public().String() || tunnel.Endpoint != "vpn.example.org:"+strconv.Itoa(server.config.VPNPort) ||
		tunnel.Address != "10.77.0.2" || len(tunnel.AllowedIPs) != 1 || tunnel.AllowedIPs[0] != "192.0.2.10/32" || tunnel.Keepalive != vpnKeepalive {
		t.Fatalf("le bloc vpn : %+v", tunnel)
	}
	got := view()
	if len(got.Devices) != 1 || got.Devices[0].Label != "Salon de Marc" || got.Devices[0].Access == nil ||
		got.Devices[0].Access.Kind != "server" || got.Devices[0].Access.Label != "Salon de Marc" || got.Devices[0].Refused != "" || admitted() != 1 {
		t.Fatalf("l'appareil livré : %+v (%d admis)", got.Devices, admitted())
	}

	// Marc appaire son téléphone sur son compte : une connexion, et son tunnel.
	server.openMode(PairingScopeAccount, marc)
	invitation = newCode(t, server, marc, `{"kind":"account"}`)
	redeemed, err = server.RedeemInvitation(invitation.Code, InvitationAccount, "marc", "Téléphone", "10.0.0.3", "client", marcKey, Twin{})
	if err != nil || redeemed.VPN == nil || redeemed.VPN.Address != "10.77.0.3" {
		t.Fatalf("la connexion de Marc : %+v %v", redeemed, err)
	}
	got = view()
	if len(got.Devices) != 2 || got.Devices[1].Label != "Téléphone" || got.Devices[1].Access.Kind != "account" || got.Devices[1].Access.Account != "marc" || admitted() != 2 {
		t.Fatalf("le téléphone de Marc : %+v", got.Devices)
	}

	// Son compte suspendu : le tunnel refusé, gardé ; l'autre appareil passe toujours.
	if recorder := adminCall(server, server.handleUpdateUser, http.MethodPut, strconv.FormatInt(marc.ID, 10), `{"suspended":true}`); recorder.Code != http.StatusOK {
		t.Fatalf("suspendre Marc : %d %s", recorder.Code, recorder.Body.String())
	}
	if got = view(); len(got.Devices) != 2 || got.Devices[1].Refused != "account_suspended" || admitted() != 1 {
		t.Fatalf("compte suspendu : %+v (%d admis)", got.Devices, admitted())
	}
	if recorder := adminCall(server, server.handleUpdateUser, http.MethodPut, strconv.FormatInt(marc.ID, 10), `{"suspended":false}`); recorder.Code != http.StatusOK {
		t.Fatalf("lever la suspension de Marc : %d", recorder.Code)
	}
	if got = view(); got.Devices[1].Refused != "" || admitted() != 2 {
		t.Fatalf("compte réactivé : %+v (%d admis)", got.Devices, admitted())
	}

	// Le jumelage avec « Salon » retiré (chantier 107) : son accès part, et son tunnel avec lui.
	var twinID int64
	if err := db.QueryRow(`SELECT t.server_id FROM vpn_peers p JOIN federation_tokens t ON t.id = p.federation_token_id WHERE p.public_key = ?`, deviceKey).Scan(&twinID); err != nil {
		t.Fatal(err)
	}
	remove := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/", nil)
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	request.SetPathValue("id", strconv.FormatInt(twinID, 10))
	if server.handleRemoveTwin(remove, request); remove.Code != http.StatusNoContent {
		t.Fatalf("retirer le jumelage : %d %s", remove.Code, remove.Body.String())
	}
	if got = view(); len(got.Devices) != 1 || got.Devices[0].Label != "Téléphone" || admitted() != 1 {
		t.Fatalf("après la révocation : %+v (%d admis)", got.Devices, admitted())
	}

	// Le même appareil appairé de nouveau : sa clé passe au nouvel accès, une seule ligne.
	server.openMode(PairingScopeAccount, marc)
	invitation = newCode(t, server, marc, `{"kind":"account"}`)
	if redeemed, err = server.RedeemInvitation(invitation.Code, InvitationAccount, "marc", "Téléphone neuf", "10.0.0.3", "client", marcKey, Twin{}); err != nil || redeemed.VPN == nil {
		t.Fatalf("second appairage : %+v %v", redeemed, err)
	}
	if got = view(); len(got.Devices) != 1 || got.Devices[0].Access.Label != "Téléphone neuf" || admitted() != 1 {
		t.Fatalf("second appairage : %+v", got.Devices)
	}
}

// LE TUNNEL DEMANDÉ AVEC LE JETON (V4) : un appareil déjà appairé, dont on allume le client plus tard. Le VPN éteint ne
// livre rien ; allumé, le jeton de catalogue livre le tunnel, attaché à cet accès, et le même appareil qui redemande
// garde son adresse ; une connexion de compte aussi ; une clé fausse, un jeton inconnu et un compte suspendu sont
// refusés ; la route répond comme la fonction.
func TestTheTunnelIsAskedWithTheTokenOfAnAccess(t *testing.T) {
	server, db := tokenServer(t)
	server.logins = newLoginLimiter()
	server.config.VPNPort = vpnTestPort(t)
	server.config.VPNAddresses = func() []netip.Addr { return []netip.Addr{netip.MustParseAddr("192.0.2.10")} }
	t.Cleanup(func() {
		if server.vpn.running != nil {
			server.vpn.running.Close()
		}
	})
	devicePrivate, _ := vpn.NewPrivateKey()
	deviceKey := devicePrivate.Public().String()
	marcPrivate, _ := vpn.NewPrivateKey()
	marcKey := marcPrivate.Public().String()
	marc := auth.Principal{ID: userIDOf(t, db, "marc"), Username: "marc", DisplayName: "marc", RoleLevel: auth.RoleUser}

	// Deux accès, livrés VPN éteint : le jeton de catalogue de « Salon », la connexion du téléphone de Marc.
	invitation := newCode(t, server, inviter, `{"kind":"federation"}`)
	salon, err := server.RedeemInvitation(invitation.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", "", salonTwin)
	if err != nil || salon.Token == "" {
		t.Fatalf("le jeton de Salon : %+v %v", salon, err)
	}
	server.openMode(PairingScopeAccount, marc)
	invitation = newCode(t, server, marc, `{"kind":"account"}`)
	phone, err := server.RedeemInvitation(invitation.Code, InvitationAccount, "marc", "Téléphone", "10.0.0.3", "client", "", Twin{})
	if err != nil || phone.Token == "" {
		t.Fatalf("la connexion de Marc : %+v %v", phone, err)
	}

	if tunnel, err := server.TunnelForToken(salon.Token, deviceKey, "Salon de Marc"); tunnel != nil || err != nil {
		t.Fatalf("VPN éteint : %+v %v", tunnel, err)
	}
	if err := server.setVPNSetting(vpnModeKey, vpnModeBuiltin); err != nil {
		t.Fatal(err)
	}
	if err := server.setVPNSetting(vpnEndpointKey, "vpn.example.org"); err != nil {
		t.Fatal(err)
	}
	server.applyVPN()

	tunnel, err := server.TunnelForToken(salon.Token, deviceKey, "Salon de Marc")
	if err != nil || tunnel == nil || tunnel.Address != "10.77.0.2" || tunnel.Endpoint != "vpn.example.org:"+strconv.Itoa(server.config.VPNPort) {
		t.Fatalf("le tunnel de Salon : %+v %v", tunnel, err)
	}
	if again, _ := server.TunnelForToken(salon.Token, deviceKey, "Salon de Marc"); again == nil || again.Address != tunnel.Address {
		t.Fatalf("redemandé : %+v", again)
	}
	got, _ := server.vpnView()
	if len(got.Devices) != 1 || got.Devices[0].Label != "Salon de Marc" || got.Devices[0].Access == nil || got.Devices[0].Access.Kind != "server" {
		t.Fatalf("l'appareil de Salon : %+v", got.Devices)
	}

	if tunnel, err := server.TunnelForToken(phone.Token, marcKey, ""); err != nil || tunnel == nil || tunnel.Address != "10.77.0.3" {
		t.Fatalf("le tunnel du téléphone : %+v %v", tunnel, err)
	}
	if got, _ = server.vpnView(); len(got.Devices) != 2 || got.Devices[1].Access.Kind != "account" || got.Devices[1].Label != "marc" {
		t.Fatalf("l'appareil de Marc : %+v", got.Devices)
	}

	if _, err := server.TunnelForToken(salon.Token, "pas-une-clé", ""); !errors.Is(err, ErrVPNKey) {
		t.Fatalf("clé fausse : %v", err)
	}
	if _, err := server.TunnelForToken(strings.Repeat("x", 40), deviceKey, ""); !errors.Is(err, ErrTokenRefused) {
		t.Fatalf("jeton inconnu : %v", err)
	}
	if recorder := adminCall(server, server.handleUpdateUser, http.MethodPut, strconv.FormatInt(marc.ID, 10), `{"suspended":true}`); recorder.Code != http.StatusOK {
		t.Fatalf("suspendre Marc : %d", recorder.Code)
	}
	if _, err := server.TunnelForToken(phone.Token, marcKey, ""); !errors.Is(err, ErrTokenRefused) {
		t.Fatalf("compte suspendu : %v", err)
	}

	// La route (son handler : le serveur d'essai n'a pas de mux) : le jeton en en-tête, la clé dans le corps.
	ask := func(token, body string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/api/v1/vpn/tunnel", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		recorder := httptest.NewRecorder()
		server.handleVPNTunnel(recorder, request)

		return recorder
	}
	recorder := ask(salon.Token, `{"vpnKey":"`+deviceKey+`"}`)
	var answer struct {
		Item struct {
			VPN *VPNTunnel `json:"vpn"`
		} `json:"item"`
	}
	if recorder.Code != http.StatusOK || json.Unmarshal(recorder.Body.Bytes(), &answer) != nil || answer.Item.VPN == nil || answer.Item.VPN.Address != tunnel.Address {
		t.Fatalf("la route : %d %s", recorder.Code, recorder.Body.String())
	}
	if recorder := ask("", `{"vpnKey":"`+deviceKey+`"}`); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("sans jeton : %d", recorder.Code)
	}
	if recorder := ask(salon.Token, `{"vpnKey":"x"}`); recorder.Code != http.StatusBadRequest {
		t.Fatalf("clé fausse, la route : %d", recorder.Code)
	}
}
