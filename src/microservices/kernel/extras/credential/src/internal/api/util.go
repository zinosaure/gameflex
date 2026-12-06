package api

import (
	"encoding/json"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

func marshalPayload(payload map[string]any) ([]byte, error) {
	return json.Marshal(payload)
}

var webSocketUpgrader = websocket.Upgrader{
	ReadBufferSize:  4096,
	WriteBufferSize: 4096,
	CheckOrigin:     func(r *http.Request) bool { return true },
}

func upgradeWebSocket(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	return webSocketUpgrader.Upgrade(w, r, nil)
}

func closeMessage(code int) []byte {
	return websocket.FormatCloseMessage(code, "")
}

func writeDeadline() time.Time {
	return time.Now().Add(2 * time.Second)
}

// claimedClientAddress — d'où la requête PRÉTEND venir.
//
// « Prétend », et le mot est choisi : derrière le proxy de la webapp,
// `RemoteAddr` est celui du proxy et ne distingue personne, tandis que
// `X-Forwarded-For` est posé par ce proxy mais reste un en-tête que
// n'importe qui peut écrire. Aucun des deux ne fait preuve.
//
// C'est suffisant pour ce à quoi ça sert — reconnaître un appareil dans un
// journal, voir dix tentatives venir du même endroit — et il ne faut rien en
// déduire de plus. Une décision d'autorisation ne se prend jamais là-dessus.
func claimedClientAddress(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		if comma := strings.Index(forwarded, ","); comma > 0 {
			return strings.TrimSpace(forwarded[:comma])
		}

		return strings.TrimSpace(forwarded)
	}

	return r.RemoteAddr
}

// localRequest — LA REQUÊTE VIENT-ELLE D'ICI : la machine ou son réseau privé (chantier 94 : le premier lancement, la
// connexion de root ; le porteur : « en local seulement »). La connexion doit venir d'une adresse privée, ET aucun
// en-tête de proxy ne doit nommer une adresse publique. Derrière un proxy ou un tunnel (celui de la release), toutes les
// connexions semblent venir de la machine : c'est l'adresse que le proxy AJOUTE qui compte — un visiteur d'Internet peut
// écrire une adresse privée dans l'en-tête, il ne peut pas retirer celle que le proxy y met. edge garde la chaîne reçue
// et y ajoute ce qu'il voit (edge, router.go). Une valeur illisible (« unknown », un identifiant masqué) n'est pas
// locale : dans le doute, la page demande une connexion.
func localRequest(r *http.Request) bool {
	if !privateAddress(r.RemoteAddr) {
		return false
	}
	for _, name := range []string{"X-Forwarded-For", "X-Real-IP", "CF-Connecting-IP", "True-Client-IP"} {
		for _, value := range r.Header.Values(name) {
			for _, address := range strings.Split(value, ",") {
				if address = strings.TrimSpace(address); address != "" && !privateAddress(address) {
					return false
				}
			}
		}
	}
	for _, value := range r.Header.Values("Forwarded") {
		for _, part := range strings.FieldsFunc(value, func(char rune) bool { return char == ',' || char == ';' }) {
			key, address, found := strings.Cut(strings.TrimSpace(part), "=")
			if found && strings.EqualFold(key, "for") && !privateAddress(strings.Trim(address, `"`)) {
				return false
			}
		}
	}

	return true
}

// privateAddress — une adresse de la machine ou d'un réseau privé, avec ou sans son port : 127.0.0.0/8, ::1,
// 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, fc00::/7, et les adresses de lien (169.254.0.0/16, fe80::/10).
func privateAddress(text string) bool {
	text = strings.TrimSpace(text)
	if host, _, err := net.SplitHostPort(text); err == nil {
		text = host
	}
	address := net.ParseIP(strings.Trim(text, "[]"))

	return address != nil && (address.IsLoopback() || address.IsPrivate() || address.IsLinkLocalUnicast())
}
