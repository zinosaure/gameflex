package remote

// LA VERSION DU PROTOCOLE DE LA FÉDÉRATION (chantier 107 ; le porteur, 2026-12-24 : « je pense que c'est mieux que ça ne
// soit pas retro compatible avec les anciennes versions de GameFlex en ce qui concerne la fédération. Ce qui veut dire que
// pour jumelé des serveurs, il faut que les 2 ait à jour l'App »).
//
// Chaque requête d'un GameFlex à un autre l'annonce (Announce), et chaque réponse du module de la fédération
// (`gameflex/federation`) aussi. Un échange de code refuse un pair qui ne l'annonce pas ou en annonce une autre : le
// jumelage et l'ajout d'un compte fédéré s'arrêtent là, avec un message qui dit QUEL côté mettre à jour, au lieu d'une
// erreur obscure plus loin ou d'une liste vide qui laisserait croire qu'il n'a rien. Ensuite, chaque lecture la relit
// (peerAnswered) : un pair qui change de version après le jumelage se dit à son tour.
//
// Elle n'avance que quand ce que deux GameFlex se disent change de forme, et alors sans compatibilité : un serveur d'une
// autre version n'est plus un pair.

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
)

// Protocol — la version du protocole de la fédération que parle ce GameFlex.
const Protocol = 1

// ProtocolHeader — l'en-tête qui la porte, dans une requête comme dans une réponse.
const ProtocolHeader = "X-GameFlex-Federation"

var (
	// ErrPeerOutdated — l'autre GameFlex parle une version plus ancienne, ou aucune : c'est lui à mettre à jour.
	ErrPeerOutdated = errors.New("l'autre serveur doit être mis à jour")
	// ErrSelfOutdated — l'autre parle une version plus récente : c'est ce GameFlex à mettre à jour.
	ErrSelfOutdated = errors.New("ce GameFlex doit être mis à jour")
)

// Announce — la version de ce GameFlex, posée sur une requête ou une réponse.
func Announce(header http.Header) {
	header.Set(ProtocolHeader, strconv.Itoa(Protocol))
}

// ProtocolOf — la version qu'annoncent ces en-têtes ; 0 sans annonce lisible (un GameFlex d'avant le chantier 107).
func ProtocolOf(header http.Header) int {
	version, err := strconv.Atoi(strings.TrimSpace(header.Get(ProtocolHeader)))
	if err != nil || version < 0 {
		return 0
	}

	return version
}

// CheckProtocol — l'autre parle-t-il notre version ? Nil si oui ; sinon ErrPeerOutdated ou ErrSelfOutdated, selon le
// côté qui a du retard.
func CheckProtocol(header http.Header) error {
	switch version := ProtocolOf(header); {
	case version == Protocol:
		return nil
	case version > Protocol:
		return ErrSelfOutdated
	default:
		return ErrPeerOutdated
	}
}

// Outdated — l'erreur dit-elle un pair d'une autre version ? Son code, celui que la page traduit : `peerOutdated` (l'autre
// est à mettre à jour), `selfOutdated` (ce GameFlex l'est) ; vide sinon.
func Outdated(err error) string {
	switch {
	case errors.Is(err, ErrPeerOutdated):
		return "peerOutdated"
	case errors.Is(err, ErrSelfOutdated):
		return "selfOutdated"
	}

	return ""
}

// federationPath — les routes du module de la fédération chez un pair (gameflex/federation) : elles annoncent sa version
// à chaque réponse. Le reste de son API (son service des comptes, ses capacités) ne l'annonce pas.
const federationPath = "/api/v1/federation/"

// peerAnswered — LA VERSION DU PAIR, LUE À CHAQUE LECTURE (chantier 107, point 3c) : chaque réponse de son module la
// porte, et une autre que la nôtre arrête la lecture là — ErrPeerOutdated ou ErrSelfOutdated, que la liste des serveurs
// montre (Copies.State) au lieu d'une copie vide ou d'une erreur qui ne dirait pas pourquoi. Un pair mis à jour entre
// deux lectures se voit à la suivante. Nil pour un chemin hors du module.
func peerAnswered(path string, response *http.Response) error {
	if !strings.HasPrefix(path, federationPath) {
		return nil
	}

	return peerProtocol(response)
}

// peerProtocol — la version que dit une réponse de son module. UN 5XX SANS ANNONCE N'EST PAS DE LUI : c'est le proxy
// devant son kernel arrêté ou en train de redémarrer (502, 503, 504) — une panne, que le statut dit ensuite, et jamais
// « à mettre à jour », qui effacerait sa copie (Copies.failed) pour un redémarrage.
func peerProtocol(response *http.Response) error {
	if ProtocolOf(response.Header) == 0 && response.StatusCode >= http.StatusInternalServerError {
		return nil
	}

	return CheckProtocol(response.Header)
}

// checkPeerProtocol — la version de l'autre, lue AVANT de lui confier un code : son `/identity`, demandé sans jeton,
// répond 401 et, s'il est à jour, l'annonce. Un GameFlex d'avant le module ne vérifie rien et consommerait le code — il
// garderait de son côté un jumelage ou un accès que nous refuserions du nôtre ; on s'arrête donc ici, sans rien avoir
// consommé. Une erreur de transport remonte telle quelle ; un 5xx sans annonce (son kernel arrêté, peerProtocol) laisse
// l'échange dire la panne.
func (server *Server) checkPeerProtocol(ctx context.Context) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, server.link+"/api/v1/federation/identity", nil)
	if err != nil {
		return err
	}
	Announce(request.Header)
	response, err := server.lister.Do(request)
	if err != nil {
		return err
	}
	response.Body.Close()

	return peerProtocol(response)
}
