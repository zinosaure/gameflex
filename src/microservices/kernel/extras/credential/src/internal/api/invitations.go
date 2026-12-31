package api

// LES ÉCHANGES DE CODES — chantier 33, puis 60 et 107.
//
// Un autre serveur, un téléphone ou l'application GameFlex FE échange ici un CODE D'APPAIRAGE à six chiffres (pairing.go)
// contre le jeton qui le fera jouer : une connexion neuve vers le compte qui a ouvert son mode appairage (`account`,
// account_tokens.go), ou l'accès d'un appareil et le jumelage de deux serveurs (`federation`, twins.go). Le kernel relaie
// (POST /api/v1/federation/redeem, puis /internal/federation/redeem ici) ; le téléphone appelle RedeemInvitation
// directement (embed). L'OTP d'un compte est parti (le porteur, 2026-12-23 : « est-ce que c'est obligatoire qu'on
// rajoute la connexion par OTP ») : seul le code de « Fédérer mon compte » fait naître une connexion.
//
// LES INVITATIONS EN LIEN ET EN QR CODE SONT PARTIES (chantier 107 ; le porteur, 2026-12-17 : « c'est mieux de ne plus
// proposer la connexion par QR code et token. Seul par code appairage ou par otp ») : un code qui n'a pas six chiffres
// est refusé. La table `invitations` garde les codes d'appairage vivants (`pairing = 1`) et les liens d'un compte
// (member_links.go, `join` et `reset`).
//
// Le jeton durable ne passe jamais par une messagerie. Seule l'empreinte d'un code est gardée.

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gameflex/credential/internal/config"
)

const (
	// InvitationFederation — le code d'appairage d'un jumelage (twins.go) ; l'accès d'un appareil.
	InvitationFederation = "federation"
	// InvitationAccount — devient une connexion vers le compte qui l'a créée.
	InvitationAccount = "account"

	// invitationCodeBytes — 128 bits d'aléa : rien à deviner (les liens d'un compte, member_links.go).
	invitationCodeBytes = 16
)

var (
	// ErrInvitationRefused — code inconnu, déjà servi ou échu, ou qui n'est pas un code d'appairage.
	ErrInvitationRefused = errors.New("invitation refused")
	// ErrInvitationKind — une sorte que l'échange ne connaît pas : rien n'est consommé.
	ErrInvitationKind = errors.New("invitation of another kind")
)

// ThrottledError — trop d'échecs depuis cette adresse : attendre Wait.
type ThrottledError struct{ Wait time.Duration }

func (e ThrottledError) Error() string { return "too many failed invitations" }

type invitationResponse struct {
	ID        int64  `json:"id"`
	Kind      string `json:"kind"`
	Label     string `json:"label"`
	Scopes    string `json:"scopes,omitempty"`
	ExpiresAt string `json:"expires_at"`
	CreatedAt any    `json:"created_at"`
	// Code n'est rempli qu'à la création : la base n'en a que l'empreinte.
	Code string `json:"code,omitempty"`
}

// Redeemed — ce qu'une invitation échangée rend au serveur d'en face.
type Redeemed struct {
	Kind  string `json:"kind"`
	Token string `json:"token"`
	// Identity — sous quel nom il est connu ici : le nom du jeton de
	// catalogue, ou le compte.
	Identity    string `json:"identity"`
	Scopes      string `json:"scopes,omitempty"`
	DisplayName string `json:"display_name,omitempty"`
	// VPN — le tunnel livré avec l'accès (chantier 101, V3) : seulement si l'appareil a donné sa clé publique et que le
	// VPN intégré de ce serveur est allumé, avec son adresse publique.
	VPN *VPNTunnel `json:"vpn,omitempty"`
}

// purgeInvitations — une invitation échue disparaît de la liste.
func (server *Server) purgeInvitations() {
	_, _ = server.db.Exec(`DELETE FROM invitations WHERE expires_at <= ?`, invitationClock())
}

// invitationClock — l'instant, au format de expires_at : RFC 3339 UTC à la
// seconde, une longueur fixe, donc comparable en texte.
func invitationClock() string {
	return time.Now().UTC().Format(time.RFC3339)
}

// accessRights — ce qu'un code d'appairage porte jusqu'à ce qu'il fait naître : le code PIN de fédération exigé (le porteur,
// 2026-12-23) et « Ce serveur peut m'administrer » (le 2026-12-25, remote_admin.go), à la connexion d'un compte ; le
// relais (chantier 83), à l'accès délivré à un serveur.
type accessRights struct {
	PinRequired  bool
	RemoteAdmin  bool
	RelayAllowed bool
}

// handleRedeemInvitation — POST /internal/federation/redeem {code, kind, from,
// address}. Appelée par le kernel, qui relaie le serveur d'en face ; le
// téléphone passe par RedeemInvitation directement (embed). `from` est le nom
// du serveur qui échange : la fenêtre d'un code d'appairage le montre.
func (server *Server) handleRedeemInvitation(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	var body struct {
		Code string `json:"code"`
		Kind string `json:"kind"`
		// Username — le compte dont on tape le code d'appairage (chantier 107) : six chiffres ne s'échangent qu'avec lui.
		Username string `json:"username"`
		From     string `json:"from"`
		Address  string `json:"address"`
		// Caller — ce qu'est celui qui échange (chantier 100, S2) : `server`, `phone` ou `client`.
		Caller string `json:"caller"`
		// VPNKey — la clé publique WireGuard de l'appareil, s'il veut un tunnel (chantier 101, V3).
		VPNKey string `json:"vpn_key"`
		// Link, Token, Self — la moitié du jumelage qu'apporte le serveur qui échange le code (chantier 107, twins.go) :
		// son adresse, le jeton qu'il nous délivre ; et notre nom, sous lequel il nous connaît.
		Link  string `json:"link"`
		Token string `json:"token"`
		Self  string `json:"self"`
	}
	if !decodeBody(w, r, &body) {
		return
	}

	redeemed, err := server.RedeemInvitation(body.Code, body.Kind, body.Username, body.From, body.Address, body.Caller, body.VPNKey,
		Twin{Link: body.Link, Token: body.Token, Self: body.Self})
	respondRedeemed(w, redeemed, err)
}

// respondRedeemed — la réponse d'un échange de code d'appairage : le jeton né, ou le refus.
func respondRedeemed(w http.ResponseWriter, redeemed Redeemed, err error) {
	var throttled ThrottledError
	switch {
	case errors.As(err, &throttled):
		w.Header().Set("Retry-After", strconv.Itoa(int(throttled.Wait.Seconds())+1))
		respondErrorCode(w, http.StatusTooManyRequests, "invitationThrottled", "Too many failed invitations. Try again later.")
	case errors.Is(err, ErrPairingClosed):
		respondErrorCode(w, http.StatusLocked, "pairingClosed", "Discovery mode is off.")
	case errors.Is(err, ErrPairingOtherKind):
		respondErrorCode(w, http.StatusLocked, "pairingOtherKind", "Discovery mode is open for the other kind of code.")
	case errors.Is(err, ErrTwinRequired):
		respondErrorCode(w, http.StatusBadRequest, "twinRequired", "A server twins both ways: its link and its token are required.")
	case errors.Is(err, ErrInvitationRefused):
		respondErrorCode(w, http.StatusUnauthorized, "invitationRefused", "This invitation was already used, has expired or does not exist.")
	case errors.Is(err, ErrInvitationKind):
		respondErrorCode(w, http.StatusConflict, "invitationWrongKind", "This invitation is of another kind.")
	case err != nil:
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
	default:
		respondItem(w, http.StatusOK, redeemed)
	}
}

// RedeemInvitation — échanger un code d'appairage contre son jeton, une seule fois (pairing.go, redeemPairingCode : son
// mode, ses deux compteurs, la consommation par le DELETE). Le code d'un COMPTE ne s'échange qu'avec le nom de ce compte
// (`username`, chantier 107). Exporté pour le téléphone (embed). `caller` : ce qu'est celui qui échange (`server`,
// `phone`, `client`), gardé avec l'accès qu'il reçoit. `vpnKey` : la clé publique WireGuard de l'appareil, ou rien ; avec
// elle, l'accès livre aussi son tunnel (deliverVPN).
//
// UN SERVEUR SE JUMELLE DANS LES DEUX SENS (chantier 107, twins.go) : le code `federation` qu'échange un serveur
// (`caller` = server) doit apporter sa moitié du jumelage (`twin`) — sinon ErrTwinRequired, sans rien consommer. Un
// appareil (le téléphone, l'application GameFlex FE) n'en apporte pas : il reçoit un accès.
func (server *Server) RedeemInvitation(code, kind, username, from, address, caller, vpnKey string, twin Twin) (Redeemed, error) {
	// SES DEUX SORTES SEULEMENT (chantier 55) : la sorte vient du serveur d'en
	// face, et le lien d'un compte (join, reset) ne s'échange jamais contre un
	// jeton — sans cette garde, un code `join` présenté sous sa propre sorte
	// serait devenu un jeton de catalogue. Rien n'est consommé.
	if kind != InvitationFederation && kind != InvitationAccount {
		return Redeemed{}, ErrInvitationKind
	}
	if twin = twin.trimmed(); kind != InvitationFederation || callerKind(caller) != "server" {
		twin = Twin{}
	} else if !twin.complete() {
		return Redeemed{}, ErrTwinRequired
	}
	// SIX CHIFFRES, ET RIEN D'AUTRE (le porteur, 2026-12-17) : les invitations en lien sont parties.
	code = strings.TrimSpace(code)
	if !pairingCodeForm.MatchString(code) {
		return Redeemed{}, ErrInvitationRefused
	}

	return server.redeemPairingCode(code, kind, username, from, address, caller, vpnKey, twin)
}

// deliverInvitation — ce qu'un code consommé rend : une connexion neuve vers le compte qui l'a créé (chantier 90), ou un
// jeton de catalogue né maintenant, sous le nom et les portées choisis à sa création. `caller` : la sorte de celui qui échange, gardée avec un jeton de catalogue (une connexion la prend à
// chaque session). `vpnKey` : le tunnel de l'appareil, attaché à l'accès né ici — il part avec lui (deliverVPN).
// `twin` : la moitié qu'apporte un serveur qui se jumelle — l'accès né ici devient l'autre moitié (deliverTwin).
func (server *Server) deliverInvitation(kind, label, scopes string, rights accessRights, createdBy sql.NullInt64, userID int64, from, address, caller, vpnKey string, twin Twin) (Redeemed, error) {
	if kind == InvitationAccount {
		var username, displayName string
		if err := server.db.QueryRow(`SELECT username, display_name FROM users WHERE id = ?`, userID).Scan(&username, &displayName); err != nil {
			return Redeemed{}, fmt.Errorf("the account of the invitation: %w", err)
		}
		created, err := server.createAccountToken(userID, label, rights.PinRequired, rights.RemoteAdmin)
		if err != nil {
			return Redeemed{}, fmt.Errorf("create the connection: %w", err)
		}
		slog.Info("invitation redeemed", "kind", kind, "account", username, "connection", created.Label, "from", address)

		return Redeemed{Kind: kind, Token: created.Token, Identity: username, DisplayName: displayName,
			VPN: server.deliverVPN(vpnKey, vpnDeviceLabel(from, created.Label), vpnAccess{account: created.ID})}, nil
	}

	if twin.complete() {
		return server.deliverTwin(label, scopes, rights, createdBy, from, address, vpnKey, twin)
	}

	secret := config.RandomToken(32)
	inserted, err := server.db.Exec(
		`INSERT INTO federation_tokens (label, scopes, relay_allowed, token_hash, prefix, created_at, created_by_id, kind)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		label, scopes, rights.RelayAllowed, hashToken(secret), secret[:tokenPrefixLength], now(), createdBy, callerKind(caller),
	)
	if err != nil {
		return Redeemed{}, fmt.Errorf("create the catalogue token: %w", err)
	}
	tokenID, _ := inserted.LastInsertId()
	// Un accès de plus dans la copie des kernels (chantier 66) : ses consoles y sont avant sa première partie.
	server.accountsChanged()
	slog.Info("invitation redeemed", "kind", kind, "label", label, "caller", callerKind(caller), "from", address)

	return Redeemed{Kind: kind, Token: secret, Identity: label, Scopes: scopes,
		VPN: server.deliverVPN(vpnKey, vpnDeviceLabel(from, label), vpnAccess{federation: tokenID})}, nil
}
