package api

// LE RELAIS DE LA FÉDÉRATION (chantier 83 ; le porteur, 2026-11-26 : « Quand on donne accès à notre serveur, on coche
// si on veut ou pas faire le relais des serveurs fédérés sur notre serveur. Le mieux ce serait par serveur »).
//
// Le porteur d'un accès d'ici voit aussi les serveurs fédérés qu'on lui relaie, un par un — à deux conditions, des
// deux côtés : cet accès les relaie (`relayed_servers`, choisi ici), et chacun d'eux nous le permet (« Peut me
// relayer », sur l'accès qu'il nous a donné : `relayAllowed` dans l'en-tête de la copie de son listing).
//
//   - SERVIR : l'en-tête de notre listing nomme ce qu'on relaie à ce porteur (`Header.Relayed`) ; ses demandes passent
//     par `/api/v1/federation/relay/{id}/…`, que ce fichier repasse au serveur d'origine avec NOTRE jeton chez lui —
//     les routes du catalogue seulement (voir et télécharger : le porteur, réponse 2), jamais une partie ni une console
//     Remote Play (réponse 3). Le porteur ne connaît ni l'adresse ni le jeton de l'origine.
//   - LIRE : un serveur qu'un ami nous relaie devient un pair VIRTUEL de notre registre (`federation.RelayedServers`) —
//     son adresse est celle de l'ami suivie du préfixe du relais, son jeton celui qu'on a chez l'ami —, que le
//     catalogue, les fiches et les correctifs lisent comme un pair direct. Jouer et le Remote Play ne lisent que les
//     pairs directs (`directServers`).
//   - UN SEUL SAUT : ce qu'on relaie ne repart jamais plus loin — la copie relayée perd ses propres serveurs relayés,
//     et ses consoles (« rien à lancer » : y jouer demande un compte chez l'origine).

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"strconv"

	"gameflex/federation"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// relayedFor — parmi les serveurs `ids` que l'accès du porteur relaie, ceux qui nous le permettent : ce que l'en-tête de
// notre listing lui nomme. Nil : aucun.
func (server *Server) relayedFor(ids []int64) []listing.RelayedServer {
	if len(ids) == 0 {
		return nil
	}
	registered, err := server.directServers()
	if err != nil {
		return nil
	}
	var relayed []listing.RelayedServer
	for _, entry := range registered {
		if !slices.Contains(ids, entry.ID) {
			continue
		}
		if header, ok := server.copies().Header(entry.Peer()); ok && header.RelayAllowed {
			relayed = append(relayed, listing.RelayedServer{ID: entry.ID, Name: entry.Hostname})
		}
	}

	return relayed
}

// handleFederationRelay — GET|HEAD /api/v1/federation/relay/{id}/{rest...} : une route du catalogue d'un serveur qu'on relaie
// au porteur, repassée à ce serveur avec notre jeton. 403 quand cet accès ne le relaie pas (ou qu'il ne le permet
// plus), 404 pour une route qui ne se relaie pas, 502 quand l'origine ne répond pas.
func (server *Server) handleFederationRelay(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	// La route jugée déséchappée, repassée telle qu'elle est arrivée (federation.RelayedPath).
	path, escaped := federation.RelayedPath(r)
	if err != nil || !remote.Relayable(path) {
		writeErrorCode(w, http.StatusNotFound, "not_found", "this route is not relayed")
		return
	}
	if !slices.ContainsFunc(server.relayedFor(federation.AccessOf(r).Relayed), func(one listing.RelayedServer) bool { return one.ID == id }) {
		writeErrorCode(w, http.StatusForbidden, "relay_refused", "this access does not relay that server")
		return
	}
	registered, _ := server.directServers()
	index := slices.IndexFunc(registered, func(entry federation.Entry) bool { return entry.ID == id })
	if index < 0 {
		writeErrorCode(w, http.StatusForbidden, "relay_refused", "this access does not relay that server")
		return
	}
	origin, err := remote.New(registered[index].Link, registered[index].Token)
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "peer_unreachable", err.Error())
		return
	}
	target := federation.Prefix + escaped
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	response, err := origin.Forward(r, target)
	if errors.Is(err, remote.ErrDenied) {
		writeErrorCode(w, http.StatusForbidden, "relay_refused", "the relayed server refuses our token")
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "peer_unreachable", err.Error())
		return
	}
	defer response.Body.Close()

	if (path == "/listing" || path == "/listing/updated") && r.Method == http.MethodGet {
		server.writeRelayedListing(w, path, response.Body)
		return
	}
	if err := remote.PassThrough(w, r, response); err != nil {
		panic(http.ErrAbortHandler)
	}
}

// writeRelayedListing — le listing (ou la fraîcheur) de l'origine, réécrit par remote.RelayedListing.
func (server *Server) writeRelayedListing(w http.ResponseWriter, path string, body io.Reader) {
	data, err := remote.RelayedListing(path, body)
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, "peer_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, data)
}

// directServers — les pairs jumelés directs seulement (GameFlex EX, chantier 107) : servir le relais et les
// invitations ne passent jamais par un relais.
func (server *Server) directServers() ([]federation.Entry, error) {
	twins, err := federation.ExchangeServers(server.kiosk())

	return slices.DeleteFunc(twins, func(entry federation.Entry) bool { return entry.RelayedBy != "" }), err
}
