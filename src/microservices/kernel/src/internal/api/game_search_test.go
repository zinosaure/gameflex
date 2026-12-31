package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gameflex/federation"
	"gameflex/storage/listing"
)

// searchedConsoles — une ligne de la seconde route : un serveur, et ses consoles qui ont des jeux.
type searchedConsoles struct {
	ServerID int64    `json:"serverId"`
	Consoles []string `json:"consoles"`
}

// LA RECHERCHE SUR TOUS LES SERVEURS (chantier 107) lit la copie du listing de chaque serveur : un jeu par son titre,
// toutes consoles, avec ce qui mène à sa fiche (son code d'adresse, sa référence). Moins de deux caractères : rien.
func TestLaRechercheTrouveUnJeuChezLesServeurs(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{
		"nes":  {{ID: "uuid-z", Name: "Zelda"}, {ID: "uuid-m", Name: "Metroid"}},
		"snes": {{ID: "uuid-w", Name: "Zelda III"}},
	}, nil)
	server := serverWithPeer(t, peer)
	server.serverRegistry.items[0].Code = "abc123"
	memberCopy(t, server, 0)

	search := func(query string) []federation.GameHit {
		t.Helper()
		response := httptest.NewRecorder()
		asMember(t, testMember, server.gestures().Search)(response, httptest.NewRequest(http.MethodGet, "/search?q="+query, nil))
		var answer struct {
			Data []federation.GameHit `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &answer); err != nil || response.Code != http.StatusOK {
			t.Fatalf("recherche %q = %d %s", query, response.Code, response.Body.String())
		}

		return answer.Data
	}

	hits := search("zel")
	if len(hits) != 2 || hits[0].Title != "Zelda" || hits[1].Title != "Zelda III" {
		t.Fatalf("« zel » = %+v", hits)
	}
	if hits[0].Code != "abc123" || hits[0].ServerID != 3 || hits[0].ConsoleID != "nes" || hits[0].Reference != federation.RemoteReference(3, "uuid-z") {
		t.Errorf("ce qui mène à la fiche : %+v", hits[0])
	}
	if got := search("z"); len(got) != 0 {
		t.Errorf("un seul caractère = %+v, attendu rien", got)
	}
}

// UN SERVEUR À LA FOIS, ET CERTAINES CONSOLES (le porteur, 2026-12-23) : `server` retient le serveur principal (0) ou une entrée de
// ma liste FE, et refuse toute autre (404) ; `consoles` ne cherche que dans celles-là. La seconde route dit les
// consoles de chaque serveur qui ont des jeux, le serveur principal d'abord.
func TestLaRecherchePrendUnServeurEtDesConsoles(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{
		"nes":  {{ID: "uuid-z", Name: "Zelda"}},
		"snes": {{ID: "uuid-w", Name: "Zelda III"}},
	}, nil)
	server := serverWithPeer(t, peer)
	memberCopy(t, server, 0)

	search := func(query string) (int, []federation.GameHit) {
		t.Helper()
		response := httptest.NewRecorder()
		asMember(t, testMember, server.gestures().Search)(response, httptest.NewRequest(http.MethodGet, "/search?"+query, nil))
		var answer struct {
			Data []federation.GameHit `json:"data"`
		}
		_ = json.Unmarshal(response.Body.Bytes(), &answer)

		return response.Code, answer.Data
	}

	if code, hits := search("q=zel&server=3"); code != http.StatusOK || len(hits) != 2 || hits[0].ServerID != 3 {
		t.Errorf("chez l'ami = %d %+v", code, hits)
	}
	if code, hits := search("q=zel&server=0"); code != http.StatusOK || len(hits) != 0 {
		t.Errorf("le serveur principal seul = %d %+v, attendu rien (il n'a pas de jeux)", code, hits)
	}
	if code, hits := search("q=zel&consoles=snes"); code != http.StatusOK || len(hits) != 1 || hits[0].Title != "Zelda III" {
		t.Errorf("la Super NES seule = %d %+v", code, hits)
	}
	if code, hits := search("q=zel&server=3&consoles=nes,gba"); code != http.StatusOK || len(hits) != 1 || hits[0].ConsoleID != "nes" {
		t.Errorf("l'ami, NES et GBA = %d %+v", code, hits)
	}

	response := httptest.NewRecorder()
	asMember(t, testMember, server.gestures().SearchConsoles)(response, httptest.NewRequest(http.MethodGet, "/search/consoles", nil))
	var consoles struct {
		Data []searchedConsoles `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &consoles); err != nil || response.Code != http.StatusOK {
		t.Fatalf("les consoles = %d %s", response.Code, response.Body.String())
	}
	if len(consoles.Data) != 2 || consoles.Data[0].ServerID != 0 || len(consoles.Data[0].Consoles) != 0 ||
		consoles.Data[1].ServerID != 3 || strings.Join(consoles.Data[1].Consoles, ",") != "nes,snes" {
		t.Errorf("les consoles = %+v", consoles.Data)
	}
	// En dernier : un identifiant inconnu relit le registre, que ce test n'a pas.
	if code, _ := search("q=zel&server=99"); code != http.StatusNotFound {
		t.Errorf("un serveur hors de ma liste = %d, attendu 404", code)
	}
}

// LES DISQUES INTERNES AUSSI (`#990`, issue #179) : la recherche du serveur principal parcourt son dossier puis ses disques,
// un jeu à deux endroits une fois, sans les disques cachés (`hide`) ; leurs consoles comptent dans le filtre.
func TestLaRechercheParcourtLesDisquesInternes(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Mario.nes")
	withDisks(server,
		testDisk(t, "ssd", true, "nes/Mario.nes", "nes/Mario Kart.nes", "gba/Mario Golf.gba"),
		testDisk(t, "usb", true, "nes/Super Mario.nes"),
	)
	// Le disque d'un jeu trouvé sur un disque (ses images) ; rien pour le dossier.
	where := func(disk string) string {
		if disk == "" {
			return ""
		}

		return "@" + disk
	}
	search := func(query string) []string {
		t.Helper()
		response := httptest.NewRecorder()
		asMember(t, testMember, server.gestures().Search)(response, httptest.NewRequest(http.MethodGet, "/search?"+query, nil))
		var answer struct {
			Data []federation.GameHit `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &answer); err != nil || response.Code != http.StatusOK {
			t.Fatalf("recherche %q = %d %s", query, response.Code, response.Body.String())
		}
		titles := []string{}
		for _, hit := range answer.Data {
			titles = append(titles, hit.ConsoleID+":"+hit.Title+where(hit.Disk))
		}

		return titles
	}
	if got := strings.Join(search("q=mario&server=0"), ", "); got != "nes:Mario, gba:Mario Golf@ssd, nes:Mario Kart@ssd, nes:Super Mario@usb" {
		t.Errorf("« mario » = %s", got)
	}
	if got := strings.Join(search("q=mario&server=0&hide=usb"), ", "); got != "nes:Mario, gba:Mario Golf@ssd, nes:Mario Kart@ssd" {
		t.Errorf("« mario », usb caché = %s", got)
	}
	if got := strings.Join(search("q=mario&server=0&consoles=gba"), ", "); got != "gba:Mario Golf@ssd" {
		t.Errorf("« mario » en GBA = %s", got)
	}

	response := httptest.NewRecorder()
	asMember(t, testMember, server.gestures().SearchConsoles)(response, httptest.NewRequest(http.MethodGet, "/search/consoles?hide=ssd", nil))
	var consoles struct {
		Data []searchedConsoles `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &consoles); err != nil || len(consoles.Data) == 0 || strings.Join(consoles.Data[0].Consoles, ",") != "nes" {
		t.Errorf("les consoles du serveur principal, ssd caché = %d %s", response.Code, response.Body.String())
	}
}
