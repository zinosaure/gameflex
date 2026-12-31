package federation

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strings"

	"gameflex/storage/remote"
)

// gestures — LES GESTES D'UN AUTRE GAMEFLEX ICI : jouer sous un compte d'ici, se déconnecter, échanger un code, retirer
// notre jumelage. Nous administrer ne passe plus par ici (le porteur, 2026-12-25) : la page d'en face le demande au
// service des comptes avec la session de la connexion (POST /api/v1/auth/me/admin-session).
type gestures struct {
	host Host
}

// openSession — POST /session (chantier 20) : UN MEMBRE D'UN AUTRE SERVEUR JOUE ICI, SOUS SON COMPTE D'ICI. Son serveur
// (ou la page du client de la fédération) présente le jeton de la connexion de ce compte et reçoit une session à son
// nom ; ses pages lancent ensuite avec elle comme avec n'importe quelle connexion. Elle n'est jamais administrateur, et
// meurt avec la connexion. Le jeton d'un jumelage n'ouvre rien ici : il n'a pas de compte derrière lui.
func (gestures gestures) openSession(w http.ResponseWriter, r *http.Request) {
	token := bearer(r)
	if token == "" {
		refuse(w, http.StatusUnauthorized, "token_refused", "missing account token")

		return
	}
	session, err := gestures.host.OpenSession(r.Context(), token, Caller{
		From: r.Header.Get("X-GameFlex-From"), Member: r.Header.Get("X-GameFlex-Member"),
		MemberName: remote.MemberName(r.Header.Get(remote.MemberNameHeader)), Kind: r.Header.Get("X-GameFlex-Kind"),
		Address: ClaimedAddress(r),
	})
	if err != nil {
		failed(w, err, func() {
			refuse(w, http.StatusUnauthorized, "token_refused", "invalid account token")
		}, "cannot open a session")

		return
	}
	if session.Consoles == nil {
		session.Consoles = []string{}
	}
	writeJSON(w, session)
}

// revokeSession — POST /session/revoke (chantier 100, S4) : L'APPAREIL QUI SE DÉCONNECTE RÉVOQUE SA CONNEXION, avec le
// jeton même. C'est ce qui finit une connexion, que rien d'autre n'arrêterait : oublier le jeton sur la TV le laisserait
// valoir pour toujours. Avoir le jeton suffit : qui l'a joue déjà avec, la révoquer est moins.
func (gestures gestures) revokeSession(w http.ResponseWriter, r *http.Request) {
	token := bearer(r)
	if token == "" {
		refuse(w, http.StatusUnauthorized, "token_refused", "missing account token")

		return
	}
	if err := gestures.host.RevokeSession(r.Context(), token); err != nil {
		failed(w, err, func() {
			refuse(w, http.StatusUnauthorized, "token_refused", "invalid account token")
		}, "cannot revoke the connection")

		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// redeem — POST /redeem {code, kind, username?, from, vpnKey?, link?, token?} (chantiers 60 et 107) : UN AUTRE GAMEFLEX
// ÉCHANGE UN CODE D'APPAIRAGE. Pas de jeton : le code en tient lieu, une seule fois. `username` : le compte dont on tape
// le code ; `link`, `token` : la moitié du jumelage qu'apporte un serveur. Les refus du service des comptes passent tels
// quels.
//
// UN GAMEFLEX D'UNE AUTRE VERSION NE S'Y FÉDÈRE PAS (le porteur, 2026-12-24) : avant de rien consommer, 426
// `protocolMismatch` ; la réponse dit notre version, et le client dit lequel des deux mettre à jour.
func (gestures gestures) redeem(w http.ResponseWriter, r *http.Request) {
	if remote.ProtocolOf(r.Header) != remote.Protocol {
		refuse(w, http.StatusUpgradeRequired, "protocolMismatch", "this GameFlex speaks another version of the federation")

		return
	}
	var body struct {
		Code     string `json:"code"`
		Kind     string `json:"kind"`
		Username string `json:"username"`
		From     string `json:"from"`
		VPNKey   string `json:"vpnKey"`
		Link     string `json:"link"`
		Token    string `json:"token"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil || body.Code == "" {
		refuse(w, http.StatusBadRequest, "bad_request", "an invitation code is required")

		return
	}
	// Son adresse, comme toute adresse se range : une adresse qui n'en est pas une est refusée avant l'échange.
	body.Token = strings.TrimSpace(body.Token)
	if body.Token != "" {
		link, err := remote.NormalizeLink(body.Link)
		if err != nil {
			refuse(w, http.StatusBadRequest, "invalidLink", "the link of a twin: "+err.Error())

			return
		}
		body.Link = link
	}
	redeemed, err := gestures.host.Redeem(r.Context(), Redemption{
		Code: body.Code, Kind: body.Kind, Username: strings.TrimSpace(body.Username), From: strings.TrimSpace(body.From),
		VPNKey: body.VPNKey, Link: body.Link, Token: body.Token, Caller: r.Header.Get("X-GameFlex-Kind"),
		Address: ClaimedAddress(r),
	})
	if err != nil {
		failed(w, err, func() {
			refuse(w, http.StatusUnauthorized, "invitationRefused", "invitation refused")
		}, "cannot redeem")

		return
	}
	writeJSON(w, redeemed)
}

// untwin — DELETE /twin (chantier 107) : L'AUTRE SERVEUR A RETIRÉ NOTRE JUMELAGE ; il le dit avec le jeton que nous lui
// avions délivré, et les deux moitiés partent ici aussi. 404 si ce jeton n'est pas celui d'un jumelage.
func (gestures gestures) untwin(w http.ResponseWriter, r *http.Request) {
	if err := gestures.host.Untwin(r.Context(), bearer(r)); err != nil {
		failed(w, err, func() {
			refuse(w, http.StatusNotFound, "not_found", "no twin has this token")
		}, "cannot forget the twin")

		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ClaimedAddress — D'OÙ LA REQUÊTE PRÉTEND VENIR : l'en-tête du proxy, sinon la connexion sans son port. Pour freiner
// et pour le journal, jamais pour autoriser (revue de sécurité, #601 : edge transmet l'adresse du client,
// `forwardClientAddress`).
func ClaimedAddress(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		first, _, _ := strings.Cut(forwarded, ",")

		return strings.TrimSpace(first)
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}

	return r.RemoteAddr
}
