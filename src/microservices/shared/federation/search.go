package federation

// LA RECHERCHE D'UN JEU SUR MES SERVEURS (chantier 107 ; le porteur, 2026-12-16 : « un moteur de recherche qui permet de
// rechercher un jeu sur tous les serveurs qui sont rajoutés »), écrite dans le kernel du serveur (game_search.go)
// jusqu'au point 3c : le téléphone, l'AppImage et l'OS l'ont avec les gestes (`#180`, `#991`).
//
//	GET /api/v1/retrogaming/search?q=<titre>[&server=<id>][&consoles=<id,id>][&hide=<disque>…]
//	GET /api/v1/retrogaming/search/consoles[?hide=<disque>…]
//
// Les jeux du serveur principal, que le kernel trouve chez lui (Kiosk.OwnGames : son dossier puis ses disques internes, sans
// ceux que ce compte a cachés, `hide`), puis ceux de chaque serveur de ma liste FE, lus dans LA COPIE de son listing
// (chantier 15, qui porte déjà ses disques) : aucune requête ne part chez eux, un serveur éteint répond par ce qu'on
// savait de lui. LE PLUS PERTINENT D'ABORD (`#1018`, storage/listing/search.go : ni accents ni ponctuation, les mots dans
// n'importe quel ordre, un numéro en chiffres ou en romain, des initiales) ; deux caractères au moins, et une borne,
// posée APRÈS ce rangement : la page ne montre qu'une liste à feuilleter.
//
// UN SERVEUR À LA FOIS, ET CERTAINES CONSOLES (le porteur, 2026-12-23 : « Avec le filtre pour chercher sur tous mes
// serveurs fédérés ou seulement sur certains. Si possible avec une recherche asynchrone », puis « Filtre par consoles
// aussi ») : `server` — 0 pour le serveur principal, l'identifiant d'une entrée de ma liste FE, tous sans lui ; `consoles` — les
// seules consoles où chercher, toutes sans lui. La page (shell/SearchPanel.jsx) demande chaque serveur choisi à part,
// tous ensemble : les jeux de l'un paraissent sans attendre les autres, et la borne vaut pour chacun. La seconde route
// dit, serveur par serveur, les consoles qui ont des jeux : ce que le filtre des consoles propose avant toute recherche.

import (
	"net/http"
	"sort"
	"strconv"
	"strings"

	"gameflex/storage/listing"
)

// searchLimit — le nombre de jeux rendus au plus, par recherche.
const searchLimit = 200

// GameHit — un jeu trouvé : où il est (le serveur, « » pour le serveur principal, et son code d'adresse ; le disque interne de
// le serveur principal qui le porte, « » pour son dossier), sa console, sa référence telle que la bibliothèque la lit, son
// titre. Le disque désigne ses images, comme une ligne de la liste d'une console : la jaquette de la ligne. Rank — sa
// pertinence pour ce qui est tapé (listing.Query.Rank), la plus petite d'abord : la page mêle ceux de plusieurs serveurs.
type GameHit struct {
	ServerID  int64  `json:"serverId,omitempty"`
	Code      string `json:"code,omitempty"`
	Server    string `json:"server,omitempty"`
	Disk      string `json:"disk,omitempty"`
	ConsoleID string `json:"consoleId"`
	Reference string `json:"reference"`
	Title     string `json:"title"`
	Rank      int    `json:"rank"`
}

// searchedConsoles — les consoles d'un serveur qui ont des jeux, pour le filtre de la recherche.
type searchedConsoles struct {
	ServerID int64    `json:"serverId"`
	Consoles []string `json:"consoles"`
}

// RemoteReference — la référence d'un jeu (ou d'un appareil Remote Play) d'un serveur fédéré telle qu'elle voyage dans
// NOTRE liste : `srv<identifiant>:<sa référence là-bas>`. LA FORME CANONIQUE (#163) : le téléphone écrivait `srv:<id>:`,
// chaque kernel ne défaisait que la sienne, et la page devait lire les deux. Chaque kernel la défait lui-même.
func RemoteReference(serverID int64, reference string) string {
	return "srv" + strconv.FormatInt(serverID, 10) + ":" + reference
}

// searchScope — où chercher : le serveur principal (`mine`) et les entrées de ma liste FE que `server` retient. Rend false après
// avoir répondu : un identifiant illisible (400) ou une entrée qui n'est pas dans ma liste (404, MemberServer).
func (gestures Gestures) searchScope(w http.ResponseWriter, r *http.Request) (mine bool, registered []Entry, ok bool) {
	kiosk := gestures.kiosk
	raw := strings.TrimSpace(r.URL.Query().Get("server"))
	member := kiosk.Member(r)
	if raw == "" {
		registered, _ = MemberServers(kiosk, member)

		return true, registered, true
	}
	if raw == "0" {
		return true, nil, true
	}
	entry, found := MemberServer(w, kiosk, member, raw)
	if !found {
		return false, nil, false
	}

	return false, []Entry{entry}, true
}

// Search — GET /api/v1/retrogaming/search : les jeux dont le titre répond à `q`, chez moi puis chez les serveurs de ma
// liste FE, dans ce qu'ils montrent à mon compte.
func (gestures Gestures) Search(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	query := listing.NewQuery(r.URL.Query().Get("q"))
	hits := []GameHit{}
	if query.TooShort() {
		writeJSON(w, hits)

		return
	}
	mine, registered, ok := gestures.searchScope(w, r)
	if !ok {
		return
	}
	wanted := map[string]bool{}
	for _, consoleID := range strings.Split(r.URL.Query().Get("consoles"), ",") {
		if consoleID = strings.TrimSpace(consoleID); consoleID != "" {
			wanted[consoleID] = true
		}
	}
	searched := func(consoleID string) bool { return len(wanted) == 0 || wanted[consoleID] }

	if mine {
		hits = append(hits, kiosk.OwnGames(r, query, searched)...)
	}
	for _, entry := range registered {
		peer := entry.Peer()
		header, ok := kiosk.Copies().Header(peer)
		if !ok {
			continue
		}
		for consoleID := range header.Sections[listing.Roms].Consoles {
			if !searched(consoleID) {
				continue
			}
			items, err := kiosk.Copies().Items(peer, listing.Roms, consoleID)
			if err != nil {
				continue
			}
			for _, item := range items {
				if rank, found := query.Rank(item.Name); found {
					hits = append(hits, GameHit{ServerID: entry.ID, Code: entry.Code, Server: entry.Hostname, ConsoleID: consoleID,
						Reference: RemoteReference(entry.ID, item.ID), Title: item.Name, Rank: rank})
				}
			}
		}
	}

	sortHits(hits)
	if len(hits) > searchLimit {
		hits = hits[:searchLimit]
	}

	writeJSON(w, hits)
}

// sortHits — par pertinence, puis par titre, puis le serveur principal d'abord, puis par serveur et par console : le même jeu
// chez plusieurs se suit, dans le même ordre d'une recherche à l'autre (les consoles d'un listing sont une table, sans
// ordre). La page range de la même façon les jeux qu'elle reçoit de plusieurs serveurs.
func sortHits(hits []GameHit) {
	sort.Slice(hits, func(i, j int) bool {
		if hits[i].Rank != hits[j].Rank {
			return hits[i].Rank < hits[j].Rank
		}
		left, right := strings.ToLower(hits[i].Title), strings.ToLower(hits[j].Title)
		if left != right {
			return left < right
		}
		if hits[i].ServerID != hits[j].ServerID {
			return hits[i].ServerID < hits[j].ServerID
		}

		return hits[i].ConsoleID < hits[j].ConsoleID
	})
}

// SearchConsoles — GET /api/v1/retrogaming/search/consoles : les consoles qui ont des jeux, le serveur principal d'abord
// (serverId 0, Kiosk.OwnConsoles : le nombre du menu, disques compris) puis chaque serveur de ma liste FE (sa copie : un
// serveur jamais lu n'en a aucune). Chacune une fois, dans l'ordre de leur identifiant.
func (gestures Gestures) SearchConsoles(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	own := kiosk.OwnConsoles(r)
	sort.Strings(own)
	answer := []searchedConsoles{{ServerID: 0, Consoles: own}}

	registered, _ := MemberServers(kiosk, kiosk.Member(r))
	for _, entry := range registered {
		consoles := []string{}
		if header, ok := kiosk.Copies().Header(entry.Peer()); ok {
			for consoleID, count := range header.Sections[listing.Roms].Consoles {
				if count > 0 {
					consoles = append(consoles, consoleID)
				}
			}
			sort.Strings(consoles)
		}
		answer = append(answer, searchedConsoles{ServerID: entry.ID, Consoles: consoles})
	}

	writeJSON(w, answer)
}
