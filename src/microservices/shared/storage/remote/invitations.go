package remote

// LES ÉCHANGES DE CODES — chantier 60, puis 107. Ce qui se tape chez nous pour rejoindre un serveur n'est jamais
// un jeton : les six chiffres d'un code d'appairage (« Fédérer mon compte », « Fédérer mes contenus »), que NOTRE
// serveur échange auprès du sien contre le vrai jeton — celui du lien entre deux serveurs, ou celui d'un compte de
// chez lui. L'OTP d'une application d'authentification est parti (le porteur, 2026-12-23). Les invitations en lien `<serveur>/invite/<code>` et leur QR sont parties (le porteur, 2026-12-17) ;
// seul le lien d'un compte (`/join/<code>`, chantier 55) se dessine encore en QR.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

// Les deux sortes d'invitation, comme le service d'identité les nomme.
const (
	InvitationFederation = "federation"
	InvitationAccount    = "account"
)

var (
	// ErrNotInvitation — ce texte n'est pas le lien d'un compte (`/join/<code>`), seul lien que le QR dessine.
	ErrNotInvitation = errors.New("ce n'est pas le lien d'un compte GameFlex")
	// ErrInvitationRefused — un code déjà servi, échu ou inconnu là-bas.
	ErrInvitationRefused = errors.New("code refusé : déjà utilisé, expiré ou inconnu")
	// ErrInvitationKind — le code d'un compte tapé pour un serveur, ou l'inverse : rien n'a été consommé.
	ErrInvitationKind = errors.New("code d'une autre sorte")
	// ErrInvitationThrottled — trop d'échecs depuis chez nous : attendre.
	ErrInvitationThrottled = errors.New("trop de codes refusés, réessayer plus tard")
	// ErrPairingClosed — un code d'appairage (chantier 60) présenté à un
	// serveur, ou un compte, qui n'est pas en mode découverte.
	ErrPairingClosed = errors.New("ce serveur n'est pas en mode découverte")
	// ErrPairingOtherKind — ce serveur attend un code, mais de l'autre sorte : celui d'un compte quand on présente celui
	// d'un serveur, ou l'inverse (`#159`).
	ErrPairingOtherKind = errors.New("ce serveur attend un code d'une autre sorte")
	// ErrNotPairingCode — ce texte n'est pas un code de six chiffres.
	ErrNotPairingCode = errors.New("un code d'appairage a six chiffres")
	// ErrTwinRequired — ce serveur ne se jumelle que dans les deux sens (chantier 107) : il attendait notre moitié.
	ErrTwinRequired = errors.New("ce serveur attend un jumelage dans les deux sens")
)

// Twin — NOTRE MOITIÉ D'UN JUMELAGE (chantier 107, GameFlex EX) : ce qu'un serveur apporte en échangeant le code d'un
// autre — son adresse, celle que l'autre joindra, et le jeton qu'il lui délivre. Vide pour un appareil.
type Twin struct {
	Link  string
	Token string
}

// pairingCode — six chiffres, zéros de tête compris (chantier 60).
var pairingCode = regexp.MustCompile(`^[0-9]{6}$`)

// PairingCode — le code tapé, sans espace (« 482 913 » s'affiche en deux
// groupes) ; ErrNotPairingCode s'il n'a pas six chiffres.
func PairingCode(text string) (string, error) {
	code := strings.Join(strings.Fields(text), "")
	if !pairingCode.MatchString(code) {
		return "", ErrNotPairingCode
	}

	return code, nil
}

// NormalizeLink — l'adresse d'un serveur tapée à la main : sans schéma, elle
// reçoit http:// si elle est privée, locale ou en .local (un serveur du réseau
// local), https:// sinon. La barre finale part.
func NormalizeLink(text string) (string, error) {
	link := strings.TrimRight(strings.TrimSpace(text), "/")
	if link == "" {
		return "", ErrNoLink
	}
	if !strings.Contains(link, "://") {
		host, _, _ := strings.Cut(link, "/")
		if name, _, err := net.SplitHostPort(host); err == nil {
			host = name
		}
		host = strings.ToLower(strings.Trim(host, "[]"))
		address := net.ParseIP(host)
		local := address != nil && (address.IsPrivate() || address.IsLoopback() || address.IsLinkLocalUnicast())
		scheme := "https://"
		if local || strings.HasSuffix(host, ".local") || !strings.Contains(host, ".") {
			scheme = "http://"
		}
		link = scheme + link
	}
	parsed, err := url.Parse(link)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", ErrNoLink
	}

	return link, nil
}

// invitationCode — 16 octets d'aléa en base64 sans remplissage.
var invitationCode = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)

// IsMemberLink — ce texte est-il le lien d'un compte (chantier 55) :
// `<launcher>/auth/join/<code>`, qu'une personne ouvre dans son navigateur pour
// choisir son mot de passe ? Il ne s'échange pas de serveur à serveur : seul
// le QR le dessine (InvitationPNG).
func IsMemberLink(text string) bool {
	parsed, err := url.Parse(strings.TrimSpace(text))
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return false
	}
	at := strings.LastIndex(parsed.Path, "/join/")

	return at >= 0 && invitationCode.MatchString(strings.Trim(parsed.Path[at+len("/join/"):], "/"))
}

// Redeemed — ce que l'échange rend : le jeton, et sous quel nom on y est connu.
type Redeemed struct {
	Kind        string   `json:"kind"`
	Token       string   `json:"token"`
	Identity    string   `json:"identity"`
	DisplayName string   `json:"displayName,omitempty"`
	Scopes      []string `json:"scopes,omitempty"`
	Hostname    string   `json:"hostname"`
	// VPN — le tunnel livré avec l'accès (chantier 101, V3), quand l'appareil a donné sa clé publique WireGuard
	// (`vpnKey`) et que le VPN intégré de ce serveur est allumé.
	VPN *VPNTunnel `json:"vpn,omitempty"`
}

// VPNTunnel — ce qu'il faut à un appareil, avec la clé privée qu'il garde, pour monter son tunnel vers ce serveur.
type VPNTunnel struct {
	ServerKey  string   `json:"serverKey"`
	Endpoint   string   `json:"endpoint"`
	Address    string   `json:"address"`
	AllowedIPs []string `json:"allowedIPs"`
	Keepalive  int      `json:"keepalive"`
}

// ErrNoTunnel — ce serveur n'a pas de VPN intégré allumé (éteint, ou sans adresse publique) : il
// ne livre pas de tunnel.
var ErrNoTunnel = errors.New("ce serveur ne livre pas de tunnel")

// Tunnel — le tunnel de cet appareil chez ce serveur (chantier 101, V4), demandé avec le jeton de l'accès qu'il tient
// (`POST /api/v1/vpn/tunnel`) : `publicKey`, sa clé publique WireGuard (la privée ne quitte jamais l'appareil) ; `from`,
// le nom sous lequel le serveur le montre. ErrNoTunnel si ce serveur n'en livre pas ; ErrDenied si l'accès est refusé.
func (server *Server) Tunnel(publicKey, from string) (VPNTunnel, error) {
	payload, _ := json.Marshal(map[string]string{"vpnKey": publicKey, "from": from})
	request, err := http.NewRequestWithContext(context.Background(), http.MethodPost, server.link+"/api/v1/vpn/tunnel", bytes.NewReader(payload))
	if err != nil {
		return VPNTunnel{}, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+server.token)
	response, err := server.lister.Do(request)
	if err != nil {
		return VPNTunnel{}, err
	}
	defer response.Body.Close()

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusForbidden:
		return VPNTunnel{}, ErrDenied
	case http.StatusNotFound:
		// Un serveur d'avant le chantier 101 : il ne sait pas ce qu'est un tunnel.
		return VPNTunnel{}, ErrNoTunnel
	default:
		return VPNTunnel{}, &answeredError{code: response.StatusCode, status: response.Status}
	}

	// La réponse du service des comptes, en snake_case (api/vpn.go, VPNTunnel).
	var envelope struct {
		Item struct {
			VPN *struct {
				ServerKey  string   `json:"server_key"`
				Endpoint   string   `json:"endpoint"`
				Address    string   `json:"address"`
				AllowedIPs []string `json:"allowed_ips"`
				Keepalive  int      `json:"keepalive"`
			} `json:"vpn"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return VPNTunnel{}, fmt.Errorf("réponse illisible : %w", err)
	}
	block := envelope.Item.VPN
	if block == nil {
		return VPNTunnel{}, ErrNoTunnel
	}
	if block.ServerKey == "" || block.Endpoint == "" || block.Address == "" || len(block.AllowedIPs) == 0 {
		return VPNTunnel{}, errors.New("un tunnel incomplet")
	}

	return VPNTunnel{ServerKey: block.ServerKey, Endpoint: block.Endpoint, Address: block.Address, AllowedIPs: block.AllowedIPs, Keepalive: block.Keepalive}, nil
}

// Untwin — NOTRE JUMELAGE RETIRÉ, DIT À L'AUTRE (chantier 107, GameFlex EX) : avec le jeton qu'il nous avait délivré,
// il retire chez lui les deux moitiés. Le meilleur effort : qu'il refuse ce jeton ou ne le connaisse plus n'empêche
// rien chez nous ; une erreur seulement quand il n'a pas répondu.
func (server *Server) Untwin() error {
	request, err := http.NewRequestWithContext(context.Background(), http.MethodDelete, server.link+"/api/v1/federation/twin", nil)
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+server.token)
	Announce(request.Header)
	response, err := server.lister.Do(request)
	if err != nil {
		return err
	}
	response.Body.Close()

	return nil
}

// Redeem — échanger chez ce serveur un code d'appairage de la sorte attendue
// contre son jeton. Une seule fois : un second appel est refusé. `caller` dit qui nous
// sommes : notre nom (`from`), que la fenêtre d'un code d'appairage montre
// là-bas (« Code utilisé par … »), et ce que nous sommes (`X-GameFlex-Kind`,
// comme pour une session), qu'il garde avec l'accès (chantier 100, S2).
// `username` : le compte dont on tape le code d'appairage (chantier 107) — six
// chiffres de compte ne s'échangent qu'avec lui ; vide pour le reste. `twin` : notre moitié, quand un serveur se jumelle
// (chantier 107) ; ErrTwinRequired si l'autre l'attendait.
func (server *Server) Redeem(code, kind, username string, caller Caller, twin Twin) (Redeemed, error) {
	return server.redeem("/api/v1/federation/redeem", map[string]any{"code": code, "kind": kind, "username": username,
		"from": caller.Name, "link": twin.Link, "token": twin.Token}, kind, caller)
}

func (server *Server) redeem(path string, body map[string]any, kind string, caller Caller) (Redeemed, error) {
	if err := server.checkPeerProtocol(context.Background()); err != nil {
		return Redeemed{}, err
	}
	payload, _ := json.Marshal(body)
	request, err := http.NewRequestWithContext(context.Background(), http.MethodPost, server.link+path, bytes.NewReader(payload))
	if err != nil {
		return Redeemed{}, err
	}
	request.Header.Set("Content-Type", "application/json")
	Announce(request.Header)
	if caller.Kind != "" {
		request.Header.Set("X-GameFlex-Kind", caller.Kind)
	}
	response, err := server.lister.Do(request)
	if err != nil {
		return Redeemed{}, err
	}
	defer response.Body.Close()
	// UN PAIR D'UNE AUTRE VERSION N'EN EST PAS UN (chantier 107) : sa version a été lue avant (checkPeerProtocol) ; elle se
	// relit sur la réponse même, qu'un serveur changé entre-temps ne passe pas.
	if err := peerProtocol(response); err != nil {
		return Redeemed{}, err
	}

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		return Redeemed{}, ErrInvitationRefused
	case http.StatusConflict:
		return Redeemed{}, ErrInvitationKind
	case http.StatusTooManyRequests:
		return Redeemed{}, ErrInvitationThrottled
	case http.StatusLocked:
		var refusal struct {
			ErrorCode string `json:"errorCode"`
		}
		if json.NewDecoder(response.Body).Decode(&refusal) == nil && refusal.ErrorCode == "pairingOtherKind" {
			return Redeemed{}, ErrPairingOtherKind
		}

		return Redeemed{}, ErrPairingClosed
	case http.StatusBadRequest:
		var refusal struct {
			ErrorCode string `json:"errorCode"`
		}
		if json.NewDecoder(response.Body).Decode(&refusal) == nil {
			switch refusal.ErrorCode {
			case "twinRequired":
				return Redeemed{}, ErrTwinRequired
			}
		}

		return Redeemed{}, &answeredError{code: response.StatusCode, status: response.Status}
	default:
		return Redeemed{}, &answeredError{code: response.StatusCode, status: response.Status}
	}

	var envelope struct {
		Data Redeemed `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return Redeemed{}, fmt.Errorf("réponse illisible : %w", err)
	}
	if envelope.Data.Token == "" || envelope.Data.Kind != kind {
		return Redeemed{}, errors.New("ce serveur n'a pas rendu de jeton")
	}

	return envelope.Data, nil
}

// RedeemAccountCode — le jeton d'un compte chez ce serveur `link`, échangé contre les six chiffres d'un code
// d'appairage (chantier 60), tapés avec le nom du compte là-bas (`username`, chantier 107).
func RedeemAccountCode(link, code, username, from string) (string, error) {
	distant, err := New(link, "")
	if err != nil {
		return "", err
	}
	redeemed, err := distant.Redeem(code, InvitationAccount, username, Caller{Name: from}, Twin{})
	if err != nil {
		return "", err
	}

	return redeemed.Token, nil
}

// RefusalCode — un échec d'échange tel que la page le traduit
// (`common.errorCodes.<code>`), avec son statut HTTP. Faux pour une autre
// erreur, à dire autrement. Le serveur et le téléphone répondent ainsi la même
// chose.
func RefusalCode(err error) (status int, code string, ok bool) {
	var transport *url.Error
	switch {
	case errors.Is(err, ErrNotInvitation):
		return http.StatusBadRequest, "notInvitation", true
	case errors.Is(err, ErrInvitationRefused):
		return http.StatusBadRequest, "invitationRefused", true
	case errors.Is(err, ErrInvitationKind):
		return http.StatusBadRequest, "invitationWrongKind", true
	case errors.Is(err, ErrInvitationThrottled):
		return http.StatusTooManyRequests, "invitationThrottled", true
	case errors.Is(err, ErrPairingClosed):
		return http.StatusBadRequest, "pairingClosed", true
	case errors.Is(err, ErrPairingOtherKind):
		return http.StatusBadRequest, "pairingOtherKind", true
	case errors.Is(err, ErrNotPairingCode):
		return http.StatusBadRequest, "notPairingCode", true
	case errors.Is(err, ErrNoLink):
		return http.StatusBadRequest, "invalidLink", true
	case errors.Is(err, ErrTwinRequired):
		return http.StatusBadRequest, "twinRequired", true
	case Outdated(err) != "":
		return http.StatusConflict, Outdated(err), true
	case errors.As(err, &transport):
		return http.StatusBadGateway, "serverUnreachable", true
	}

	return 0, "", false
}
