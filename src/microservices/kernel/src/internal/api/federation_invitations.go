// LES ÉCHANGES DE CODES — chantier 60, puis 107. Six chiffres tapés chez nous avec l'adresse d'un serveur — le code de
// « Fédérer mes contenus » (un jumelage) ou de « Fédérer mon compte » (un compte de chez lui) — s'échangent contre le
// jeton d'une connexion, de serveur à serveur. Les deux bouts sont ici :
//
//	chez celui qui délivre — POST /api/v1/federation/redeem (le module gameflex/federation) : le serveur d'en face
//	                         échange le code contre le jeton ; ce kernel le relaie au service d'identité, qui le
//	                         consomme (redeemHere ; hors de son mode découverte, il répond 423, `pairingClosed`) ;
//	chez celui qui tape    — POST /api/v1/servers {link, username, code} : le jeton de la connexion se range dans la
//	                         liste FE du compte, une entrée par compte fédéré (le module, kiosk_gestures.go).
//
// LE JUMELAGE DE DEUX SERVEURS (chantier 107, GameFlex EX) n'a que le code : le serveur qui le tape apporte sa moitié
// (POST /api/v1/exchange/servers, federation.Gestures.Twin), celui qui l'a montré la range en le consommant
// (redeemHere).
//
// Les invitations en lien `<serveur>/invite/<code>` et leur QR code sont parties (le porteur, 2026-12-17) : le jeton
// durable ne passe jamais par la page ni par une messagerie.
package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"gameflex/federation"
	"gameflex/storage/remote"
)

// redeemHere — UN AUTRE SERVEUR ÉCHANGE UN DE NOS CODES (POST /api/v1/federation/redeem, federation.Redemption) :
// l'échange relayé au service des comptes, qui le consomme. Ses refus passent tels quels — inconnu, servi ou échu
// (401), d'une autre sorte (409, rien de consommé), le jeton du compte éteint (403), trop d'échecs (429), hors du mode
// découverte ou ouvert pour l'autre sorte de code (423, `pairingOtherKind`, `#159`), un jumelage sans sa moitié (400,
// `twinRequired`). Un jumelage de plus : la liste des serveurs se relit.
func (server *Server) redeemHere(redemption federation.Redemption) (remote.Redeemed, error) {
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return remote.Redeemed{}, errors.New("federation is not configured")
	}
	response, err := server.identityPost("/internal/federation/redeem", map[string]any{
		"code": redemption.Code, "kind": redemption.Kind, "username": redemption.Username, "from": redemption.From,
		"address": redemption.Address,
		// Ce qu'est celui qui échange (chantier 100, S2), gardé avec l'accès : comme pour une session, il le dit.
		"caller": redemption.Caller, "vpn_key": redemption.VPNKey,
		"link": redemption.Link, "token": redemption.Token, "self": server.federationHostname(),
	})
	if err != nil {
		return remote.Redeemed{}, err
	}
	defer response.Body.Close()

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusForbidden:
		return remote.Redeemed{}, &federation.Refusal{Status: response.StatusCode, Code: "invitationRefused",
			Message: "invitation refused: " + http.StatusText(response.StatusCode)}
	case http.StatusConflict:
		// Le code d'un compte tapé pour un serveur, ou l'inverse : rien n'a été consommé, et la page le dit.
		return remote.Redeemed{}, &federation.Refusal{Status: http.StatusConflict, Code: "invitationWrongKind",
			Message: "invitation of another kind"}
	case http.StatusTooManyRequests:
		return remote.Redeemed{}, &federation.Refusal{Status: http.StatusTooManyRequests, Code: "invitationThrottled",
			Message: "too many failed invitations", RetryAfter: response.Header.Get("Retry-After")}
	case http.StatusLocked:
		code := exceptionCode(response.Body)
		if code != "pairingOtherKind" {
			code = "pairingClosed"
		}

		return remote.Redeemed{}, &federation.Refusal{Status: http.StatusLocked, Code: code,
			Message: "discovery mode is off for this kind of code"}
	case http.StatusBadRequest:
		code := exceptionCode(response.Body)
		if code != "twinRequired" {
			code = "bad_request"
		}

		return remote.Redeemed{}, &federation.Refusal{Status: http.StatusBadRequest, Code: code, Message: "redeem refused: " + code}
	default:
		return remote.Redeemed{}, errors.New("identity service answered " + response.Status)
	}

	var decoded struct {
		Item struct {
			Kind        string `json:"kind"`
			Token       string `json:"token"`
			Identity    string `json:"identity"`
			Scopes      string `json:"scopes"`
			DisplayName string `json:"display_name"`
			VPN         *struct {
				ServerKey  string   `json:"server_key"`
				Endpoint   string   `json:"endpoint"`
				Address    string   `json:"address"`
				AllowedIPs []string `json:"allowed_ips"`
				Keepalive  int      `json:"keepalive"`
			} `json:"vpn"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		return remote.Redeemed{}, err
	}
	redeemed := remote.Redeemed{
		Kind: decoded.Item.Kind, Token: decoded.Item.Token, Identity: decoded.Item.Identity,
		DisplayName: decoded.Item.DisplayName, Scopes: federation.SplitScopes(decoded.Item.Scopes),
		Hostname: server.federationHostname(),
	}
	if tunnel := decoded.Item.VPN; tunnel != nil {
		redeemed.VPN = &remote.VPNTunnel{ServerKey: tunnel.ServerKey, Endpoint: tunnel.Endpoint, Address: tunnel.Address,
			AllowedIPs: tunnel.AllowedIPs, Keepalive: tunnel.Keepalive}
	}
	if redemption.Token != "" {
		server.serverRegistry.forget()
	}

	return redeemed, nil
}

// untwinHere — L'AUTRE SERVEUR A RETIRÉ NOTRE JUMELAGE (DELETE /api/v1/federation/twin, chantier 107) : il le dit avec
// le jeton que nous lui avions délivré, et les deux moitiés partent ici aussi. federation.ErrRefused si ce jeton n'est pas
// celui d'un jumelage.
func (server *Server) untwinHere(token string) error {
	response, err := server.identityRelay("/internal/federation/twins/forget", token)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		return federation.ErrRefused
	}
	server.serverRegistry.forget()

	return nil
}

// identityItem — un POST à une route interne du service des comptes, sa réponse décodée dans `into` ; une erreur pour
// toute autre réponse que 200 ou 201.
func (server *Server) identityItem(path string, body, into any) error {
	response, err := server.identityPost(path, body)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK && response.StatusCode != http.StatusCreated {
		return errors.New("the identity service answered " + response.Status)
	}

	return json.NewDecoder(response.Body).Decode(into)
}

// identityDelete — un DELETE à une route interne du service des comptes ; une erreur pour toute autre réponse que 204.
func (server *Server) identityDelete(path string) error {
	request, err := http.NewRequest(http.MethodDelete, server.config.CredentialURL+path, nil)
	if err != nil {
		return err
	}
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)
	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(request)
	if err != nil {
		return err
	}
	response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		return errors.New("the identity service answered " + response.Status)
	}

	return nil
}

// qrSize — le côté du QR demandé, borné : assez pour un écran, pas plus.
func qrSize(asked int) int {
	if asked <= 0 {
		return 512
	}

	return min(max(asked, 160), 1024)
}

// handleInvitationQR — POST /api/v1/qr {text, size} : le QR du lien d'un compte
// (`/join/<code>`), en PNG (remote.InvitationPNG). En POST et non en GET : le
// lien porte un code qui vaut quelque chose, et une adresse se retrouve dans
// les journaux du proxy.
func (server *Server) handleInvitationQR(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Text string `json:"text"`
		Size int    `json:"size"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid body")

		return
	}
	image, err := remote.InvitationPNG(strings.TrimSpace(body.Text), qrSize(body.Size))
	if federation.RefuseInvitation(w, err) {
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "peer_failed", err.Error())

		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(image)
}
