package api

// LE RELAIS D'UN SERVEUR FÉDÉRÉ DU RÉSEAU LOCAL (chantier 92).
//
// Le porteur, le 2026-11-30 : « Lorsque j'ai rajouté un serveur fédéré en local avec adresse IP 192.168.x.x et que sur
// mon serveur [public] j'ai lancé un jeu depuis le serveur local, le navigateur m'a demandé si je voulais
// donner accès à l'adresse 192.168.x.x. »
//
// Jouer chez un serveur fédéré fait parler la page à ce serveur : le lancement, le canal de la partie, la signalisation
// du flux. Elle le faisait à son ADRESSE ENREGISTRÉE ; une adresse du réseau local, vue d'une page publique, déclenche la
// permission « accès au réseau local » du navigateur, et plus loin du réseau elle ne répond pas du tout. Ce serveur-ci,
// lui, l'atteint : c'est par cette adresse qu'il l'a ajouté.
//
// Alors, pour un serveur fédéré dont l'adresse est privée, la session que le kernel ouvre au nom d'un membre
// (handleServerSession) porte un CHEMIN DE RELAIS, `/api/v1/servers/{id}/via/{ticket}` : la page y ajoute ses
// `/api/v1/…` comme à une adresse, et le kernel les relaie tels quels au serveur fédéré, WebSocket compris — le jeton de
// la session de là-bas passe, c'est lui qui juge.
//
// LE TICKET est la seule clé du relais (une WebSocket ne porte pas d'en-tête) : signé par ce kernel, pour ce serveur et
// ce membre, jusqu'à l'échéance de sa session là-bas (12 heures au plus). Sans lui, rien ne passe ; avec, seulement
// `/api/v1/` d'un serveur enregistré à adresse privée. Ce serveur ne devient pas une porte sur le réseau local.

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// viaLifetimeCap — un ticket ne vaut pas plus longtemps que ceci, même pour une session plus longue.
const viaLifetimeCap = 12 * time.Hour

// privateLink — l'adresse d'un serveur fédéré est-elle du réseau local (une adresse IP privée, de bouclage ou de lien
// local, `localhost`, un nom `.local`) ?
func privateLink(link string) bool {
	parsed, err := url.Parse(link)
	if err != nil {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".local") {
		return true
	}
	ip := net.ParseIP(host)

	return ip != nil && (ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast())
}

// viaSignature — la signature d'un ticket : une clé dérivée du secret des jetons, propre au relais.
func (server *Server) viaSignature(serverID int64, username string, until int64) string {
	key := hmac.New(sha256.New, []byte(server.config.JWTSecret))
	key.Write([]byte("gameflex-via-v1"))
	mac := hmac.New(sha256.New, key.Sum(nil))
	mac.Write([]byte(strconv.FormatInt(serverID, 10) + "\x00" + username + "\x00" + strconv.FormatInt(until, 10)))

	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// viaTicket — « <échéance>.<membre>.<signature> », sans caractère qu'un chemin refuse.
func (server *Server) viaTicket(serverID int64, username string, until time.Time) string {
	stamp := until.Unix()

	return strconv.FormatInt(stamp, 10) + "." + base64.RawURLEncoding.EncodeToString([]byte(username)) + "." + server.viaSignature(serverID, username, stamp)
}

// checkViaTicket — le membre d'un ticket, s'il vaut pour ce serveur et n'est pas échu.
func (server *Server) checkViaTicket(serverID int64, ticket string, now time.Time) (string, bool) {
	parts := strings.Split(ticket, ".")
	if len(parts) != 3 || server.config.JWTSecret == "" {
		return "", false
	}
	until, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || now.Unix() >= until {
		return "", false
	}
	name, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", false
	}
	username := string(name)
	if !hmac.Equal([]byte(parts[2]), []byte(server.viaSignature(serverID, username, until))) {
		return "", false
	}

	return username, true
}

// viaPath — le chemin de relais d'un serveur fédéré pour ce membre, jusqu'à `until` (12 heures au plus) ; vide pour un
// serveur à adresse publique, que la page contacte directement.
func (server *Server) viaPath(entry registeredServer, member string, until time.Time) string {
	if !privateLink(entry.Link) {
		return ""
	}
	if limit := time.Now().Add(viaLifetimeCap); until.IsZero() || until.After(limit) {
		until = limit
	}

	return "/api/v1/servers/" + strconv.FormatInt(entry.ID, 10) + "/via/" + server.viaTicket(entry.ID, member, until)
}

// handleServerVia — ANY /api/v1/servers/{id}/via/{ticket}/{rest...} : relayer `/{rest}` (sous `api/v1/`) au serveur
// fédéré `id`, à adresse privée, pour le membre du ticket.
func (server *Server) handleServerVia(w http.ResponseWriter, r *http.Request) {
	entry, ok := server.registeredByID(w, r)
	if !ok {
		return
	}
	if _, valid := server.checkViaTicket(entry.ID, r.PathValue("ticket"), time.Now()); !valid {
		writeErrorCode(w, http.StatusUnauthorized, "via_refused", "this relay ticket is not valid")

		return
	}
	rest := r.PathValue("rest")
	target, err := url.Parse(entry.Link)
	if err != nil || !privateLink(entry.Link) || !strings.HasPrefix(rest, "api/v1/") || strings.Contains(rest, "..") {
		writeErrorCode(w, http.StatusNotFound, "not_found", "nothing to relay here")

		return
	}
	proxy := &httputil.ReverseProxy{
		Rewrite: func(out *httputil.ProxyRequest) {
			out.Out.URL.Scheme = target.Scheme
			out.Out.URL.Host = target.Host
			out.Out.URL.Path = strings.TrimSuffix(target.Path, "/") + "/" + rest
			out.Out.URL.RawPath = ""
			out.Out.Host = target.Host
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			writeErrorCode(w, http.StatusBadGateway, "serverUnreachable", "this server did not answer")
		},
	}
	proxy.ServeHTTP(w, r)
}
