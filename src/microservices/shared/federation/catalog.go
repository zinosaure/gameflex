package federation

import (
	"net/http"

	"gameflex/consoles"
	"gameflex/metadata"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// listings — LE LISTING DE CE SERVEUR, tel qu'un porteur de jeton le lit.
type listings struct {
	host Host
}

// identity — CE QU'UN CLIENT APPREND AVANT D'AFFICHER QUOI QUE CE SOIT : comment ce serveur s'appelle, sous quel nom il
// connaît le porteur, ce que son jeton lui ouvre ici, et la version du protocole qu'il parle. Le formulaire d'ajout
// l'appelle : une faute de frappe se voit tout de suite, pas au premier scan.
type identity struct {
	Hostname string   `json:"hostname"`
	Identity string   `json:"identity"`
	Scopes   []string `json:"scopes"`
	Protocol int      `json:"protocol"`
}

// identity — GET /identity.
func (served listings) identity(w http.ResponseWriter, r *http.Request) {
	access := AccessOf(r)
	writeJSON(w, identity{Hostname: served.host.Hostname(), Identity: access.Label, Scopes: access.Scopes,
		Protocol: remote.Protocol})
}

// listing — GET /listing (chantier 15) : LE LISTING EN UN DOCUMENT, ce que l'ami copie chez lui à notre ajout et
// re-télécharge quand sa date avance. Dans l'en-tête, ce que SON jeton lui ouvre ici.
func (served listings) listing(w http.ResponseWriter, r *http.Request) {
	friend, ok := served.friend(w, r)
	if ok {
		writeJSON(w, friend)
	}
}

// header — GET /listing/header (chantier 100, S7) : l'en-tête du même listing, sans ses jeux. Le client de la
// fédération n'a pas de copie à tenir : il lit ses jeux console par console, et de l'en-tête ce qu'un kernel lit de sa
// copie. Le listing complet porte chaque jeu : plusieurs Mo, qu'un téléviseur relirait à chaque ouverture.
func (served listings) header(w http.ResponseWriter, r *http.Request) {
	friend, ok := served.friend(w, r)
	if ok {
		writeJSON(w, friend.Header)
	}
}

// games — GET /games/{consoleId}?q= (chantier 100, S3) : les jeux d'une console, MIS EN FORME ICI comme la liste des jeux
// d'edge les montre — statut, disques, série (metadata.GameRows).
func (served listings) games(w http.ResponseWriter, r *http.Request) {
	friend, ok := served.served(w, r)
	if !ok {
		return
	}
	consoleID := r.PathValue("consoleId")
	writeJSON(w, metadata.GameRows(consoleID, friend.Header.Statuses[consoleID], friend.Section(listing.Roms)[consoleID],
		r.URL.Query().Get("q")))
}

// updated — GET /listing/updated : LA DATE DU LISTING (décision 12), de quoi savoir s'il a changé sans le
// re-télécharger, et ce que le jeton du porteur lui ouvre ici — une portée accordée ou retirée ne change pas la date.
// DE MÉMOIRE (journal 629) : l'ami ne l'attend que cinq secondes, et un disque endormi en demandait jusqu'à trente-cinq.
func (served listings) updated(w http.ResponseWriter, r *http.Request) {
	updatedAt, known := served.host.UpdatedAt(r.Context())
	if !known {
		notReady(w)

		return
	}
	access := AccessOf(r)
	relayed := served.relayed(r)
	if relayed == nil {
		relayed = []listing.RelayedServer{}
	}
	writeJSON(w, map[string]any{"updatedAt": updatedAt, "scopes": access.Scopes,
		"disabledConsoles": served.disabled(), "streamSizes": served.host.StreamSizes(), "relayAllowed": access.RelayAllowed,
		"relayed": relayed})
}

// friend — le listing tel qu'un porteur de jeton le reçoit, avec le relais (chantier 83 : son accès le laisse-t-il
// nous relayer à ses appareils, et ce que nous lui relayons). Faux : la réponse est écrite.
func (served listings) friend(w http.ResponseWriter, r *http.Request) (listing.Listing, bool) {
	friend, ok := served.served(w, r)
	if !ok {
		return listing.Listing{}, false
	}
	friend.Header.RelayAllowed = AccessOf(r).RelayAllowed
	friend.Header.Relayed = served.relayed(r)

	return friend, true
}

// served — le listing de ce serveur avec ce que le jeton du porteur lui ouvre ici, et ce qu'un compte en voit.
func (served listings) served(w http.ResponseWriter, r *http.Request) (listing.Listing, bool) {
	friend, err := served.host.Listing(r.Context())
	if err != nil {
		notReady(w)

		return listing.Listing{}, false
	}
	access := AccessOf(r)
	friend.Header.Scopes = access.Scopes
	friend.Header.DisabledConsoles = served.disabled()
	friend.Header.StreamSizes = served.host.StreamSizes()
	if !access.Exchange() {
		forAccount(&friend, access.Consoles)
	}

	return friend, true
}

// relayed — les serveurs que l'accès du porteur relaie, et qui nous le permettent ; nil : aucun.
func (served listings) relayed(r *http.Request) []listing.RelayedServer {
	ids := AccessOf(r).Relayed
	if len(ids) == 0 {
		return nil
	}

	return served.host.Relayed(r.Context(), ids)
}

// disabled — les consoles coupées pour tout le serveur. Jamais nul : lancer suit les consoles du compte qui joue.
func (served listings) disabled() []string {
	if disabled := served.host.DisabledConsoles(); disabled != nil {
		return disabled
	}

	return []string{}
}

// notReady — le listing de ce serveur n'est pas encore construit.
func notReady(w http.ResponseWriter) {
	refuse(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")
}

// forAccount — CE QU'UN COMPTE VOIT DE CE SERVEUR (chantier 107, FE ; le porteur, 2026-12-16 : « le GameFlex FE c'est
// seulement la partie prêt de consoles ») : les jeux des consoles qu'il peut lancer, et rien de l'échange — ni BIOS, ni
// émulateurs, ni correctifs, ni paramètres, qui sont au jumelage (GameFlex EX).
func forAccount(served *listing.Listing, grants []string) {
	allowed := func(counts map[string]int) map[string]int {
		if counts == nil {
			return nil
		}
		kept := map[string]int{}
		for consoleID, count := range counts {
			if consoles.Allows(grants, consoleID) {
				kept[consoleID] = count
			}
		}

		return kept
	}
	roms := map[string][]listing.Item{}
	for consoleID, items := range served.Roms {
		if consoles.Allows(grants, consoleID) {
			roms[consoleID] = items
		}
	}
	served.Roms = roms
	served.Bios, served.Cores, served.Patches, served.Params = map[string][]listing.Item{}, map[string][]listing.Item{},
		map[string][]listing.Item{}, map[string][]listing.Item{}
	sections := map[string]listing.SectionInfo{}
	for name, info := range served.Header.Sections {
		kept := listing.SectionInfo{UpdatedAt: info.UpdatedAt, Consoles: map[string]int{}}
		if name == listing.Roms {
			kept.Consoles, kept.Lent = allowed(info.Consoles), allowed(info.Lent)
		}
		sections[name] = kept
	}
	served.Header.Sections = sections
}
