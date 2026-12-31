package federation

import (
	"net/http"
	"strings"
)

// routes — LA LISTE COMPLÈTE DE CE QU'UN JETON OUVRE : elle tient en quelques lignes, et c'est le but.
//
// Les motifs de Go (net/http, 1.22) : le kernel du téléphone n'a pas chi. Un motif GET sert aussi HEAD. Deux motifs
// de même longueur dont aucun n'est plus précis que l'autre ne se déclarent pas ensemble (Go refuse au démarrage) :
// les fiches à trois et quatre segments s'aiguillent donc ici (metadataThree, metadataFour), un segment fixe
// l'emportant sur une référence, comme chez chi — une référence de listing est un UUID.
//
// TOUJOURS PAS DE LANCEMENT, ni streamex ni Remote Play, et ce n'est pas un oubli : lancer démarre un conteneur sur
// CETTE machine, Remote Play va jusqu'à une console physique dans CE salon. On joue ici sous un compte d'ici
// (`/session`), et c'est son service qui décide.
func routes(host Host) http.Handler {
	mux := http.NewServeMux()
	catalog := func(next http.HandlerFunc) http.HandlerFunc { return guard(host, next, ScopeCatalog) }
	exchange := func(next http.HandlerFunc) http.HandlerFunc { return catalog(exchangeOnly(next)) }
	gestures := gestures{host: host}
	served := listings{host: host}
	lent := &romFiles{host: host}

	// LES GESTES À PART : aucun jeton de catalogue. Le jeton d'un compte contre une session (chantier 20), la connexion
	// révoquée par l'appareil qui se déconnecte (chantier 100), un code d'appairage échangé — son code tient lieu de
	// jeton, une seule fois (chantier 60) —, notre jumelage retiré par l'autre avec le jeton que nous lui avions délivré.
	mux.HandleFunc("POST /session", gestures.openSession)
	mux.HandleFunc("POST /session/revoke", gestures.revokeSession)
	mux.HandleFunc("POST /redeem", gestures.redeem)
	mux.HandleFunc("DELETE /twin", gestures.untwin)

	// /identity ne demande aucune portée : elle sert à VÉRIFIER un jeton au moment de l'ajouter, avant de savoir ce
	// qu'il ouvre. Elle ne révèle que ce que son porteur sait déjà.
	mux.HandleFunc("GET /identity", guard(host, served.identity))

	// LE LISTING DE CE SERVEUR, sa date et son en-tête (chantiers 15 et 100) ; les jeux d'une console, mis en forme pour
	// le client de la fédération, qui n'a pas de kernel pour le faire.
	mux.HandleFunc("GET /listing", catalog(served.listing))
	mux.HandleFunc("GET /listing/updated", catalog(served.updated))
	mux.HandleFunc("GET /listing/header", catalog(served.header))
	mux.HandleFunc("GET /games/{consoleId}", catalog(served.games))

	// LES FICHIERS QU'IL ANNONCE : à l'échange seulement.
	mux.HandleFunc("GET /roms/{consoleId}/{ref}", exchange(lent.whole))
	// UN JEU SE COPIE FICHIER PAR FICHIER, vérifié et repris où il en était (`#998`).
	mux.HandleFunc("GET /roms/{consoleId}/{ref}/manifest", exchange(lent.manifest))
	mux.HandleFunc("GET /roms/{consoleId}/{ref}/files/{path...}", exchange(lent.file))
	mux.HandleFunc("GET /roms/{consoleId}/{ref}/sums/{path...}", exchange(lent.sum))
	mux.HandleFunc("POST /roms/{consoleId}/{ref}/pack", exchange(lent.pack))
	mux.HandleFunc("GET /bios/{consoleId}/{name}", exchange(host.ServeBios))
	mux.HandleFunc("GET /cores/{consoleId}/{name}", exchange(host.ServeCore))
	mux.HandleFunc("GET /bundles/{consoleId}/{file}", exchange(host.ServeBundle))
	mux.HandleFunc("GET /params/{consoleId}/{emulator}", exchange(host.ServeParams))
	mux.HandleFunc("GET /params/{consoleId}/{emulator}/presets/{preset}", exchange(host.ServeParams))
	mux.HandleFunc("GET /patches/{consoleId}/{name}", exchange(host.ServePatch))

	// LES FICHES DE SES JEUX (chantier 57), leurs images et le fond de ses consoles (`#740`) ; leur archive, la recherche
	// et le jeu d'un de ses fournisseurs à l'échange (ce dernier, seulement si le jeton les partage, `#719`).
	mux.HandleFunc("GET /metadata/{consoleId}/{ref}", catalog(host.ServeGameMetadata))
	mux.HandleFunc("GET /metadata/{consoleId}/search", exchange(host.ServeMetadataSearch))
	mux.HandleFunc("GET /metadata/{consoleId}/backgrounds", catalog(host.ServeConsoleBackgrounds))
	mux.HandleFunc("GET /metadata/{consoleId}/{second}/{third}", catalog(metadataThree(host)))
	mux.HandleFunc("GET /metadata/{consoleId}/{second}/{third}/{fourth}", catalog(metadataFour(host)))
	// LES CODES DE TRICHE D'UN JEU, par son `gameId` (`#884`, `#902`).
	mux.HandleFunc("GET /cheats/{consoleId}/{gameId}", exchange(host.ServeCheats))

	// SES CONSOLES REMOTE PLAY, la liste et rien d'autre (chantier 9), poussées en WebSocket à qui a son lien. Ses parties
	// en cours, elles, se lisent sous le compte de là-bas, par son propre canal (`#963`).
	mux.HandleFunc("GET /remoteplay/devices", catalog(host.ServeDevices))
	// LE RELAIS (chantier 83) : le catalogue d'un serveur qu'on relaie au porteur. Un seul POST y passe, une lecture lui aussi :
	// les petits fichiers d'un jeu.
	mux.HandleFunc("GET /relay/{id}/{rest...}", exchange(host.ServeRelay))
	mux.HandleFunc("POST /relay/{id}/{rest...}", exchange(relayedPack(host)))

	return mux
}

// relayedPack — le seul POST qu'un relais repasse : un paquet de petits fichiers d'un jeu.
func relayedPack(host Host) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if path, _ := RelayedPath(r); !strings.HasPrefix(path, "/roms/") || !strings.HasSuffix(path, "/pack") {
			refuse(w, http.StatusNotFound, "not_found", "this route is not relayed")

			return
		}
		host.ServeRelay(w, r)
	}
}

// metadataThree — `/metadata/{consoleId}/backgrounds/{name}` (un fond) ou `/metadata/{consoleId}/{ref}/archive` (l'archive
// d'une fiche, à l'échange). Le segment fixe d'abord, comme chi le faisait.
func metadataThree(host Host) http.HandlerFunc {
	archive := exchangeOnly(host.ServeMetadataArchive)

	return func(w http.ResponseWriter, r *http.Request) {
		second, third := r.PathValue("second"), r.PathValue("third")
		switch {
		case second == "backgrounds":
			r.SetPathValue("name", third)
			host.ServeConsoleBackground(w, r)
		case third == "archive":
			r.SetPathValue("ref", second)
			archive(w, r)
		default:
			refuse(w, http.StatusNotFound, "not_found", "no such federation route")
		}
	}
}

// metadataFour — `/metadata/{consoleId}/providers/{service}/{externalId}` (le jeu d'un fournisseur, à l'échange et avec
// ScopeMetadataProviders) ou `/metadata/{consoleId}/{ref}/images/{kind}` (une image d'une fiche).
func metadataFour(host Host) http.HandlerFunc {
	provider := exchangeOnly(requireScope(ScopeMetadataProviders, host.ServeProviderGame))

	return func(w http.ResponseWriter, r *http.Request) {
		second, third, fourth := r.PathValue("second"), r.PathValue("third"), r.PathValue("fourth")
		switch {
		case second == "providers":
			r.SetPathValue("service", third)
			r.SetPathValue("externalId", fourth)
			provider(w, r)
		case third == "images":
			r.SetPathValue("ref", second)
			r.SetPathValue("kind", fourth)
			host.ServeGameImage(w, r)
		default:
			refuse(w, http.StatusNotFound, "not_found", "no such federation route")
		}
	}
}

// RelayedPath — LA ROUTE QU'UN RELAIS REPASSE (`/relay/{id}/…`), sous deux formes : `path`, déséchappée, pour juger ce qui
// se relaie (remote.Relayable, qui refuse `..`) ; `escaped`, telle qu'elle est arrivée, pour la repasser à l'origine.
// `r.PathValue("rest")` seule déséchappe : une référence de jeu qui porte un `/` (`%2F`, la forme `<montage>/<chemin>`
// du téléphone) repartirait en deux segments, que l'origine ne reconnaît plus. Un pair virtuel (remote.RelayLink)
// demande le chemin entier (`/api/v1/federation/listing`) : il redevient `/listing`.
func RelayedPath(r *http.Request) (path, escaped string) {
	path = strings.TrimPrefix("/"+r.PathValue("rest"), Prefix)
	escaped = path
	if parts := strings.SplitN(strings.TrimPrefix(r.URL.EscapedPath(), "/"), "/", 3); len(parts) == 3 && parts[0] == "relay" {
		escaped = strings.TrimPrefix("/"+parts[2], Prefix)
	}

	return path, escaped
}
