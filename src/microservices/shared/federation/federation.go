// Package federation — LA FÉDÉRATION EN UN MODULE (chantier 107, docs/roadmap/chantier-107-la-federation-en-un-module.md).
//
// Ce qu'un autre GameFlex lit chez celui-ci, sous `/api/v1/federation` : le même routeur, la même garde et les mêmes
// réponses dans les deux kernels — celui du serveur, et celui du téléphone, de l'AppImage et de GameFlex OS. Ils
// divergeaient : la garde du téléphone n'acceptait que le jeton d'un jumelage, il lui manquait des routes, et il gardait
// celles que le serveur avait supprimées (docs/reports/2026-12-24-parite-de-la-federation/). Ce qui diffère vraiment d'un
// kernel à l'autre — le service des comptes, par HTTP au serveur et embarqué ailleurs ; la bibliothèque et ses disques ;
// les parties — passe par Host (host.go), que chaque kernel donne au module. La suite de conformité
// (federation_test.go) tient la forme de chaque route, de chaque refus et de chaque en-tête.
//
// CE QUE VOIT QUELQU'UN QUI N'A PAS DE COMPTE ICI, avec le jeton d'un jumelage (GameFlex EX) : le LISTING de ce serveur
// (ses jeux, ses BIOS, ses cœurs, ses correctifs, ses paramètres), sa date, les fichiers qu'il annonce, les fiches de ses
// jeux, ses parties en cours et ses consoles Remote Play. Avec le jeton de la connexion d'un compte d'ici (GameFlex FE) :
// ce que ce compte voit — les jeux de ses consoles, leurs fiches, les parties, les consoles. Jamais de lancement : prêter
// sa bibliothèque n'est pas prêter sa machine. Pour jouer ici, on joue sous un compte d'ici (`/session`).
//
// POURQUOI UNE FAMILLE DE ROUTES SÉPARÉE plutôt qu'un middleware de plus sur les autres : la liste de ce qui est ouvert
// doit se lire d'un coup d'œil (routes.go). Un jeton greffé sur un routeur existant s'ouvrirait à tout ce qu'on y
// ajouterait ensuite, sans que personne ne l'ait décidé — c'est ainsi que `/api/v1/remoteplay` s'est retrouvé sans
// authentification pendant des mois.
//
// LA VERSION DU PROTOCOLE (remote.Protocol ; le porteur, 2026-12-24 : la fédération n'est pas rétro compatible) :
// chaque réponse l'annonce, et l'échange d'un code — ce qui jumelle deux serveurs ou rajoute un compte fédéré — refuse
// qui n'annonce pas la même (426 `protocolMismatch`). Le client fait de même de son côté (remote.CheckProtocol), et la
// relit à chaque lecture : deux GameFlex de versions différentes ne se fédèrent pas, et celui qui change de version
// après s'être fédéré se dit à la lecture suivante.
package federation

import (
	"net/http"

	"gameflex/storage/remote"
)

// Prefix — où chaque kernel monte le module : `http.StripPrefix(Prefix, Handler(host))`. Les motifs de routes.go sont
// relatifs à lui.
const Prefix = "/api/v1/federation"

// Les portées d'un jeton, celles que le service des comptes accorde.
const (
	// ScopeCatalog — lire le catalogue et télécharger un jeu ou un BIOS. Elle est VÉRIFIÉE route par route plutôt que
	// déduite du fait d'avoir été montée ici : une route ajoutée sans se demander à qui elle s'ouvre ne s'ouvrirait
	// sinon à tous les porteurs que parce qu'elle a été écrite là.
	ScopeCatalog = "catalog"
	// ScopeMetadataProviders — PARTAGER MES FOURNISSEURS DE MÉTADONNÉES (chantier 57, `#719`) : la recherche interroge
	// aussi les comptes de ce serveur (IGDB, SteamGridDB) pour un titre qu'il n'a pas. Ses clés ne sortent jamais.
	// Coupée par défaut, et aucun jeton déjà distribué ne s'élargit sans qu'on le décide.
	ScopeMetadataProviders = "metadata-providers"
)

// Handler — la surface fédérée de ce kernel, à monter sous Prefix.
func Handler(host Host) http.Handler {
	return announce(cors(routes(host)))
}

// announce — LA VERSION DE CE GAMEFLEX SUR CHAQUE RÉPONSE, refus compris : le client sait toujours à qui il parle.
func announce(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		remote.Announce(w.Header())
		next.ServeHTTP(w, r)
	})
}

// PreflightAge — LA PERMISSION D'UNE AUTRE ORIGINE SE RETIENT, en secondes (`#1088`) : sans elle, la page du client de la fédération la redemande
// avant chaque lecture, et une image que le navigateur a déjà attend un aller-retour. Deux heures, le plus que Chrome garde.
const PreflightAge = "7200"

// cors — CETTE SURFACE EST FAITE POUR ÊTRE APPELÉE D'AILLEURS : le client est le GameFlex de quelqu'un d'autre, ou la
// page du client de la fédération (`/fe/`), donc une autre origine. Sans ces en-têtes, un navigateur refuse la réponse
// avant de la lire, et l'erreur qu'il rapporte ne parle jamais du jeton.
//
// Origine libre et AUCUN cookie : l'autorisation tient entièrement dans le jeton de l'en-tête Authorization. Rien ne
// dépend de l'identité ambiante du navigateur, donc rien à protéger contre une requête forgée par un site tiers. La
// version s'expose : la page du client de la fédération la lit à l'échange d'un code.
//
// Le pré-vol n'a pas de jeton à présenter : il demande la permission de poser la question, pas la réponse. Le laisser
// traverser la garde le ferait échouer en 401, et le navigateur n'enverrait jamais la vraie requête.
func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-GameFlex-From, X-GameFlex-Member, "+
			remote.MemberNameHeader+", X-GameFlex-Kind, "+remote.ProtocolHeader)
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Expose-Headers", remote.ProtocolHeader)
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Max-Age", PreflightAge)
			w.WriteHeader(http.StatusNoContent)

			return
		}
		next.ServeHTTP(w, r)
	})
}
