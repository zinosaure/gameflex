package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage"
	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// fakePeer — un serveur fédéré : son listing, sa date, et ses jeux. `answer`
// dit ce qu'il répond : 200, ou 403 quand il refuse notre jeton.
type fakePeer struct {
	*httptest.Server

	mu       sync.Mutex
	answer   int
	served   listing.Listing
	listings int
	dates    int
}

// announcing — un faux pair qui annonce notre version de la fédération sur chaque réponse, comme le module
// (remote.CheckProtocol, à chaque lecture).
func announcing(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		remote.Announce(w.Header())
		next.ServeHTTP(w, r)
	})
}

func newFakePeer(t *testing.T, hostname string, roms map[string][]listing.Item, files map[string]string) *fakePeer {
	t.Helper()
	served := listing.New(listing.SelfSource, hostname)
	served.Header.Scopes = []string{"catalog"}
	served.SetSection(listing.Roms, roms, time.Date(2026, 10, 13, 12, 0, 0, 0, time.UTC))
	served.SetSection(listing.Bios, map[string][]listing.Item{"ps1": {{Name: "scph5501.bin", Size: 524288}}}, served.Header.UpdatedAt)
	peer := &fakePeer{answer: http.StatusOK, served: served}

	peer.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Sa version sur chaque réponse, refus compris, comme le module de la fédération (remote.CheckProtocol).
		remote.Announce(w.Header())
		peer.mu.Lock()
		answer := peer.answer
		peer.mu.Unlock()
		if r.Header.Get("Authorization") != "Bearer jeton" || answer != http.StatusOK {
			w.WriteHeader(firstStatus(answer, http.StatusUnauthorized))

			return
		}
		switch r.URL.Path {
		case "/api/v1/federation/listing":
			peer.mu.Lock()
			peer.listings++
			peer.mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"data": peer.served})

			return
		case "/api/v1/federation/listing/updated":
			peer.mu.Lock()
			peer.dates++
			peer.mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{
				"updatedAt": peer.served.Header.UpdatedAt, "scopes": peer.served.Header.Scopes,
			}})

			return
		}
		// Un jeu, comme le module le sert (gamecopy.Download) : son nom, et une reprise.
		for path, content := range files {
			if r.URL.Path == "/api/v1/federation/roms/"+path {
				w.Header().Set("Content-Disposition", gamecopy.Attached("Metroid (hack).nes"))
				http.ServeContent(w, r, "", peer.served.Header.UpdatedAt, strings.NewReader(content))

				return
			}
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	t.Cleanup(peer.Close)

	return peer
}

func firstStatus(answer, fallback int) int {
	if answer != http.StatusOK {
		return answer
	}

	return fallback
}

func (peer *fakePeer) refuse(status int) {
	peer.mu.Lock()
	defer peer.mu.Unlock()
	peer.answer = status
}

// testMember — le compte d'ici dont les tests lisent la liste FE (chantier 107).
const testMember = "marc"

// inListOf — ces serveurs, jumelés et dans la liste FE de `member` avec le même jeton (chantier 107).
func inListOf(member string, entries ...federation.Entry) []federation.Entry {
	for index := range entries {
		entries[index].Accounts = []federation.EntryAccount{{Username: member, Account: member, Token: entries[index].Token}}
	}

	return entries
}

// asMember — le handler appelé au nom de `member`, comme auth.Middleware le passe : un jeton à son nom.
func asMember(t *testing.T, member string, handler http.HandlerFunc) http.HandlerFunc {
	t.Helper()
	token := facadeTestToken(t, member)
	guarded := auth.Middleware(facadeTestSecret, handler)

	return func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+token)
		guarded(w, r)
	}
}

// memberCopy — prendre la copie de ce que le pair `index` du registre montre à testMember.
func memberCopy(t *testing.T, server *Server, index int) {
	t.Helper()
	own, listed := server.serverRegistry.items[index].AsMember(testMember)
	if !listed {
		t.Fatalf("le serveur %d n'est pas dans la liste de %s", index, testMember)
	}
	if _, err := server.copies().Check(own.Peer()); err != nil {
		t.Fatalf("copie du listing de %s : %v", testMember, err)
	}
}

// serverWithPeer — un serveur qui a CE pair pour ami (l'identifiant 3), jumelé et dans la liste FE de testMember, avec
// le même jeton, et un cache de listings à lui.
func serverWithPeer(t *testing.T, peer *fakePeer) *Server {
	t.Helper()
	freshListing(t)
	server := &Server{}
	server.serverRegistry.items = []federation.Entry{
		{ID: 3, Link: peer.URL, Token: "jeton", Hostname: "ami", Identity: "moi",
			Accounts: []federation.EntryAccount{{Username: testMember, Account: testMember, Token: "jeton"}}},
	}
	server.serverRegistry.fetchedAt = time.Now()

	return server
}

// LA LISTE D'UN PAIR, POUR UNE CONSOLE (chantier 14), lue dans la copie de son
// listing (chantier 15) : ses jeux seulement, préfixés à son nom, triés par
// titre, et la recherche y mord comme ici. Trois listes ne le dérangent
// qu'une fois.
func TestLesJeuxDUnPairSeListentConsoleParConsole(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{
		"nes":  {{ID: "uuid-z", Name: "Zelda", Files: []string{"Zelda.nes"}}, {ID: "uuid-m", Name: "Metroid"}},
		"snes": {{ID: "uuid-w", Name: "Mario World"}},
	}, nil)
	server := serverWithPeer(t, peer)

	list := func(serverID, query string) (int, []retro_files.RomEntry) {
		response := httptest.NewRecorder()
		server.servePeerRoms(context.Background(), response, testMember, serverID, "nes", query)
		var payload struct {
			Data []retro_files.RomEntry `json:"data"`
		}
		_ = json.NewDecoder(response.Body).Decode(&payload)

		return response.Code, payload.Data
	}

	code, roms := list("3", "")
	if code != http.StatusOK || len(roms) != 2 {
		t.Fatalf("liste = %d, %d jeu(x) : %+v", code, len(roms), roms)
	}
	if roms[0].Title != "Metroid" || roms[1].Title != "Zelda" {
		t.Errorf("ordre = %q, %q : attendu par titre", roms[0].Title, roms[1].Title)
	}
	if roms[1].Reference != "srv3:uuid-z" || roms[1].Kind != "server" || roms[1].ServerID != 3 || roms[1].Source != "ami" ||
		roms[1].Identity != "moi" || roms[1].Files[0] != "Zelda.nes" {
		t.Errorf("entrée = %+v : la référence doit être préfixée et l'origine dite", roms[1])
	}

	if _, found := list("3", "zel"); len(found) != 1 || found[0].Title != "Zelda" {
		t.Errorf("recherche « zel » = %+v", found)
	}
	if code, _ := list("9", ""); code != http.StatusNotFound {
		t.Errorf("un serveur inconnu = %d, attendu 404", code)
	}
	if peer.listings != 1 || peer.dates != 1 {
		t.Errorf("%d listings et %d dates pour trois listes, attendu 1 et 1 : la copie est gardée", peer.listings, peer.dates)
	}
}

// UN SERVEUR JUMELÉ PRÊTE SES JEUX À L'ADMINISTRATEUR, ET À LUI SEUL (GameFlex EX) : `?exchange=` lit sa liste et ses
// fiches avec le jeton du jumelage, pour les copier ici. Un jumelage ne s'explore pas : `?server=` ne le connaît pas,
// même pour un administrateur.
func TestATwinLendsItsGamesToTheAdministrator(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{"nes": {{ID: "uuid-z", Name: "Zelda"}}}, nil)
	server := serverWithPeer(t, peer)
	server.serverRegistry.items[0].Accounts = nil
	administrator := testToken(t, auth.Claims{Username: "patron"})
	player := testToken(t, auth.Claims{Username: "marc", RoleLevel: 2})

	ask := func(token, query, reference string, handler http.HandlerFunc) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/roms?"+query, nil)
		request.Header.Set("Authorization", "Bearer "+token)
		request.SetPathValue("consoleId", "nes")
		request.SetPathValue("ref", reference)
		response := httptest.NewRecorder()
		auth.Middleware(facadeTestSecret, handler)(response, request)

		return response
	}
	sheet := func(w http.ResponseWriter, r *http.Request) {
		if entry, _, reference, federated, answered := server.federatedPeer(w, r, false); federated && !answered {
			writeJSON(w, http.StatusOK, entry.Token+" "+reference)
		}
	}
	if got := ask(administrator, "exchange=3", "srv3:uuid-z", sheet); !strings.Contains(got.Body.String(), "jeton uuid-z") {
		t.Errorf("la fiche se lit avec le jeton du jumelage : %s", got.Body.String())
	}
	// Le jumelage inconnu en dernier : un identifiant introuvable fait relire le registre, vide ici.
	for _, one := range []struct {
		name, token, query string
		games, sheet       int
	}{
		{"un administrateur", administrator, "exchange=3", http.StatusOK, http.StatusOK},
		{"un joueur", player, "exchange=3", http.StatusForbidden, http.StatusNotFound},
		{"un administrateur qui l'explore", administrator, "server=3", http.StatusNotFound, http.StatusNotFound},
		{"un jumelage inconnu", administrator, "exchange=9", http.StatusNotFound, http.StatusBadRequest},
	} {
		if got := ask(one.token, one.query, "", server.handleRetroRoms); got.Code != one.games {
			t.Errorf("%s, ses jeux = %d %s, attendu %d", one.name, got.Code, got.Body.String(), one.games)
		}
		if got := ask(one.token, one.query, "srv3:uuid-z", sheet); got.Code != one.sheet {
			t.Errorf("%s, une fiche = %d %s, attendu %d", one.name, got.Code, got.Body.String(), one.sheet)
		}
	}
}

// UN PAIR QUI REFUSE N'EST PAS UN PAIR ÉTEINT. La page dit « ce serveur
// n'autorise pas l'accès » dans un cas, « il ne répond pas » dans l'autre : une
// liste vide ne dirait ni l'un ni l'autre. L'icône (re-télécharger) voit
// aussitôt un accès accordé entre-temps.
func TestUnRefusSeDitAutrementQuUnPairEteint(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{"nes": {{ID: "uuid-z", Name: "Zelda"}}}, nil)
	peer.refuse(http.StatusForbidden)
	server := serverWithPeer(t, peer)
	server.peerCopies.Every = time.Nanosecond

	response := httptest.NewRecorder()
	server.servePeerRoms(context.Background(), response, testMember, "3", "nes", "")
	if response.Code != http.StatusForbidden {
		t.Errorf("un pair qui refuse = %d, attendu 403", response.Code)
	}

	peer.refuse(http.StatusOK)
	router := chi.NewRouter()
	router.Post("/servers/{id}/rescan", server.handleRemoteRescan)
	rescan := httptest.NewRecorder()
	router.ServeHTTP(rescan, httptest.NewRequest(http.MethodPost, "/servers/3/rescan", nil))
	if rescan.Code != http.StatusOK {
		t.Fatalf("l'icône, une fois l'accès accordé = %d %s", rescan.Code, rescan.Body.String())
	}
	response = httptest.NewRecorder()
	server.servePeerRoms(context.Background(), response, testMember, "3", "nes", "")
	if response.Code != http.StatusOK {
		t.Errorf("le même pair, une fois l'accès accordé = %d, attendu 200", response.Code)
	}

	peer.Close()
	response = httptest.NewRecorder()
	server.servePeerRoms(context.Background(), response, testMember, "3", "nes", "")
	if response.Code != http.StatusBadGateway {
		t.Errorf("un pair éteint = %d, attendu 502", response.Code)
	}
}

// LA FICHE D'UN JEU DEMANDE À L'AMI CE QU'IL NOUS OUVRE, À L'INSTANT : une
// portée « Consoles » retirée chez lui se voit aussitôt — la liste des serveurs
// ne demandait rien, et Play restait (relevé par le porteur le 2026-10-13).
// Éteint, il le dit : la fiche refuse alors « ne répond pas ».
func TestLaFicheDemandeCeQueLAmiOuvreALInstant(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{"nes": {{ID: "uuid-z", Name: "Zelda"}}}, nil)
	peer.mu.Lock()
	peer.served.Header.Scopes = []string{"catalog", "devices"}
	peer.mu.Unlock()
	server := serverWithPeer(t, peer)
	// LA FICHE RELIT LE REGISTRE (chantier 106) : le service des comptes le lui rend, le même que celui posé à la main.
	registry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"items": inListOf(testMember,
			federation.Entry{ID: 3, Link: peer.URL, Token: "jeton", Hostname: "ami", Identity: "moi"},
		)})
	}))
	t.Cleanup(registry.Close)
	server.config.CredentialURL, server.config.InternalSecret = registry.URL, "secret"
	router := chi.NewRouter()
	router.Get("/servers/{id}", asMember(t, testMember, server.gestures().Server))
	known := func() federation.Known {
		t.Helper()
		response := httptest.NewRecorder()
		router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/servers/3", nil))
		var answer struct {
			Data federation.Known `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &answer); err != nil || response.Code != http.StatusOK {
			t.Fatalf("serveur = %d %s", response.Code, response.Body.String())
		}

		return answer.Data
	}

	if first := known(); first.Listing == nil || len(first.Listing.Scopes) != 2 || first.Online == nil || !*first.Online {
		t.Fatalf("avant : %+v", first)
	}
	peer.mu.Lock()
	peer.served.Header.Scopes = []string{"catalog"}
	peer.mu.Unlock()
	if after := known(); after.Listing == nil || len(after.Listing.Scopes) != 1 {
		t.Fatalf("« Consoles » retirée, la fiche ne le voit pas : %+v", after.Listing)
	}

	// IL A RÉVOQUÉ NOTRE LIEN (chantier 20) : il répond, et le dit.
	peer.refuse(http.StatusUnauthorized)
	if refused := known(); refused.Online == nil || !*refused.Online || !refused.Refused {
		t.Fatalf("un ami qui refuse notre jeton : %+v", refused)
	}
	peer.refuse(http.StatusOK)

	peer.Close()
	if gone := known(); gone.Online == nil || *gone.Online || gone.Refused {
		t.Fatalf("un ami éteint se dit en ligne : %+v", gone)
	}
}

// LES ÉCRANS DE STOCKAGE D'UN AMI LISENT SA COPIE, aux formes de ceux d'ici ;
// et la liste des serveurs dit ce que sa copie dit de lui.
func TestLesEcransDUnAmiLisentSaCopie(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{
		"ps1": {{ID: "uuid-ace", Name: "Ace Combat 2", Files: []string{"Ace Combat 2.bin", "Ace Combat 2.cue"}, Dir: true, Size: 9}},
	}, nil)
	server := serverWithPeer(t, peer)
	router := chi.NewRouter()
	router.Get("/servers/{id}/storage/roms", server.handleRemoteStorageRoms)
	router.Get("/servers/{id}/storage/bios", server.handleRemoteStorageBios)
	router.Get("/servers", asMember(t, testMember, server.gestures().Servers))
	read := func(path string, into any) {
		t.Helper()
		response := httptest.NewRecorder()
		router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if err := json.Unmarshal(response.Body.Bytes(), into); err != nil || response.Code != http.StatusOK {
			t.Fatalf("%s = %d %s", path, response.Code, response.Body.String())
		}
	}

	var roms struct {
		Data struct {
			Consoles []struct {
				ConsoleID string `json:"consoleId"`
				Roms      []struct {
					Reference string `json:"reference"`
					Folder    bool   `json:"folder"`
				} `json:"roms"`
			} `json:"consoles"`
		} `json:"data"`
	}
	read("/servers/3/storage/roms", &roms)
	if len(roms.Data.Consoles) != 1 || roms.Data.Consoles[0].ConsoleID != "ps1" ||
		roms.Data.Consoles[0].Roms[0].Reference != "uuid-ace" || !roms.Data.Consoles[0].Roms[0].Folder {
		t.Fatalf("jeux de l'ami = %+v", roms.Data)
	}

	var bios struct {
		Data struct {
			Consoles []consoleSection `json:"consoles"`
		} `json:"data"`
	}
	read("/servers/3/storage/bios", &bios)
	installed := false
	for _, section := range bios.Data.Consoles {
		for _, item := range section.Items {
			if section.ConsoleID == "ps1" && item.Name == "scph5501.bin" {
				installed = item.Installed && item.SizeBytes == 524288
			}
		}
	}
	if !installed {
		t.Fatalf("BIOS de l'ami = %+v", bios.Data.Consoles)
	}

	var known struct {
		Data []federation.Known `json:"data"`
	}
	memberCopy(t, server, 0)
	read("/servers", &known)
	if len(known.Data) != 1 || known.Data[0].Listing == nil || len(known.Data[0].Listing.Scopes) != 1 ||
		known.Data[0].Listing.UpdatedAt.IsZero() {
		t.Fatalf("serveurs connus = %+v", known.Data)
	}

	// SES JEUX PAR CONSOLE, tels que sa copie les compte (2026-11-15) : la
	// bibliothèque d'une console réunit ceux d'ici et les siens, et son bouton
	// « Bibliothèque (N) » les compte sans lire leurs listes. Lu en brut : une
	// structure typée ne verrait pas qu'un champ manque.
	var counted struct {
		Data []struct {
			Listing struct {
				Consoles map[string]int `json:"consoles"`
			} `json:"listing"`
		} `json:"data"`
	}
	read("/servers", &counted)
	if len(counted.Data) != 1 || counted.Data[0].Listing.Consoles["ps1"] != 1 || len(counted.Data[0].Listing.Consoles) != 1 {
		t.Fatalf("jeux de l'ami par console = %+v", counted.Data)
	}
}

// UN JEU FÉDÉRÉ SE TÉLÉCHARGE PAR LE KERNEL (chantier 14). Le ticket s'émet
// pour un jeu que la copie du listing du pair annonce, et seulement pour lui ;
// le navigateur reçoit le fichier relayé, sous son nom, et, coupé, sa suite à
// la même adresse (issue #185). Deux jeux y portent le même titre dans deux
// dossiers (#214).
func TestUnJeuFedereSeTelechargeParLeKernel(t *testing.T) {
	peer := newFakePeer(t, "A35", map[string][]listing.Item{
		"nes": {
			{ID: "uuid-metroid", Name: "Metroid", Files: []string{"Metroid.nes"}, Size: 9},
			{ID: "uuid-hack", Name: "Metroid", Files: []string{"Metroid.nes"}, Size: 7},
		},
	}, map[string]string{
		"nes/uuid-hack": "le hack!",
	})
	server := serverWithPeer(t, peer)

	router := chi.NewRouter()
	router.Post("/{consoleId}/roms/{ref}/ticket", server.handleRetroMintDownloadTicket)
	router.Get("/downloads/{ticket}", server.handleRetroDownloadByTicket)
	mint := func(escapedRef string) (int, string) {
		response := httptest.NewRecorder()
		router.ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/nes/roms/"+escapedRef+"/ticket", nil))
		var payload struct {
			Data struct {
				Ticket string `json:"ticket"`
			} `json:"data"`
		}
		_ = json.NewDecoder(response.Body).Decode(&payload)

		return response.Code, payload.Data.Ticket
	}

	// La référence telle que la page l'envoie : `encodeURIComponent`.
	code, ticket := mint("srv3%3Auuid-hack")
	if code != http.StatusOK || ticket == "" {
		t.Fatalf("émission = %d, ticket %q", code, ticket)
	}

	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/downloads/"+ticket, nil))
	if response.Code != http.StatusOK || response.Body.String() != "le hack!" {
		t.Fatalf("téléchargement = %d %q : attendu le fichier du dossier hacks", response.Code, response.Body.String())
	}
	if got := response.Header().Get("Content-Disposition"); got != `attachment; filename="Metroid (hack).nes"` {
		t.Errorf("Content-Disposition = %q, attendu le nom que le pair lui donne", got)
	}
	resumed := httptest.NewRequest(http.MethodGet, "/downloads/"+ticket, nil)
	resumed.Header.Set("Range", "bytes=3-")
	rest := httptest.NewRecorder()
	router.ServeHTTP(rest, resumed)
	if rest.Code != http.StatusPartialContent || rest.Body.String() != "hack!" || rest.Header().Get("Content-Range") != "bytes 3-7/8" {
		t.Errorf("la suite = %d %q, %v", rest.Code, rest.Body.String(), rest.Header())
	}

	if code, _ := mint("srv3%3Auuid-zelda"); code != http.StatusNotFound {
		t.Errorf("un jeu que le pair n'annonce pas = %d, attendu 404", code)
	}
	peer.refuse(http.StatusForbidden)
	server.peerCopies.Every = time.Nanosecond
	if code, _ := mint("srv3%3Auuid-metroid"); code != http.StatusForbidden {
		t.Errorf("un pair qui refuse = %d, attendu 403", code)
	}
}

// servedSurface — la surface fédérée de ce serveur (le module sur ce kernel), derrière un service des comptes qui connaît
// un jeton du catalogue (`catalog, devices`).
func servedSurface(t *testing.T, server *Server) *httptest.Server {
	t.Helper()
	identity := newFakeIdentity(t, map[string]string{catalogPlus: "catalog,devices"}, nil)
	server.config = config.Config{CredentialURL: identity.URL, InternalSecret: federationTestInternal, JWTSecret: facadeTestSecret}
	surface := httptest.NewServer(http.StripPrefix("/api/v1/federation", server.federationRouter()))
	t.Cleanup(surface.Close)

	return surface
}

// servedData — la donnée d'une route de cette surface, lue avec le jeton du catalogue.
func servedData(t *testing.T, surface *httptest.Server, path string, into any) string {
	t.Helper()
	request, _ := http.NewRequest(http.MethodGet, surface.URL+"/api/v1/federation"+path, nil)
	request.Header.Set("Authorization", "Bearer "+catalogPlus)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	var envelope struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil || response.StatusCode != http.StatusOK {
		t.Fatalf("%s = %d %s", path, response.StatusCode, body)
	}
	if err := json.Unmarshal(envelope.Data, into); err != nil {
		t.Fatalf("%s : %v — %s", path, err, envelope.Data)
	}

	return string(body)
}

// LE LISTING DE CE SERVEUR, SERVI À UN AMI (chantier 15) : en un document, avec ce que SON jeton lui ouvre ici ; et sa
// date, seule, la même que celle de son en-tête.
func TestLeListingSeSertAvecCeQueLeJetonOuvre(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Metroid.nes")
	surface := servedSurface(t, server)

	var served listing.Listing
	servedData(t, surface, "/listing", &served)
	if len(served.Header.Scopes) != 2 || served.Header.Scopes[1] != "devices" ||
		len(served.Roms["nes"]) != 1 || served.Roms["nes"][0].Name != "Metroid" {
		t.Fatalf("listing servi = %+v", served)
	}

	var updated struct {
		UpdatedAt time.Time `json:"updatedAt"`
		Scopes    []string  `json:"scopes"`
	}
	servedData(t, surface, "/listing/updated", &updated)
	if !updated.UpdatedAt.Equal(served.Header.UpdatedAt) || len(updated.Scopes) != 2 {
		t.Fatalf("date = %+v, en-tête %v", updated, served.Header.UpdatedAt)
	}
}

// LES JEUX D'UNE CONSOLE, DÉJÀ MIS EN FORME POUR LE CLIENT DE LA FÉDÉRATION (chantier 100, S3) : sous les noms de
// champs de la liste d'edge, statut compris, et filtrés par titre ; une console sans jeux rend une liste vide.
func TestLesJeuxDUneConsoleSeServentMisEnForme(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Metroid.nes", "roms/nes/Zelda.nes")
	surface := servedSurface(t, server)
	games := func(path string) []map[string]any {
		t.Helper()
		var served []map[string]any
		servedData(t, surface, path, &served)
		if served == nil {
			t.Fatalf("%s : une liste nulle", path)
		}

		return served
	}

	all := games("/games/nes")
	if len(all) != 2 {
		t.Fatalf("jeux de la NES = %+v", all)
	}
	for _, field := range []string{"reference", "title", "files", "sizeBytes", "status"} {
		if _, ok := all[0][field]; !ok {
			t.Fatalf("champ %q absent : %+v", field, all[0])
		}
	}
	if found := games("/games/nes?q=metr"); len(found) != 1 || found[0]["title"] != "Metroid" {
		t.Fatalf("la recherche = %+v", found)
	}
	if none := games("/games/snes"); len(none) != 0 {
		t.Fatalf("une console sans jeux = %+v", none)
	}
}

// L'EN-TÊTE DU LISTING SE SERT SANS SES JEUX (chantier 100, S7) : le nombre de jeux par console et ce que le jeton
// ouvre, ce que le client de la fédération lit d'un serveur ; jamais la liste des jeux elle-même.
func TestLEnTeteDuListingSeSertSansSesJeux(t *testing.T) {
	server, _ := listingServer(t, "roms/nes/Metroid.nes", "roms/nes/Zelda.nes")
	var header listing.Header
	body := servedData(t, servedSurface(t, server), "/listing/header", &header)
	if got := header.Sections[listing.Roms].Consoles["nes"]; got != 2 {
		t.Fatalf("jeux de la NES comptés = %d, attendu 2 : %s", got, body)
	}
	if len(header.Scopes) != 2 || header.Scopes[0] != "catalog" {
		t.Fatalf("portées = %v", header.Scopes)
	}
	if strings.Contains(body, "Metroid") {
		t.Fatalf("l'en-tête porte les jeux : %s", body)
	}
}

// UN JEU D'UN PAIR QUI EST DÉJÀ ICI LE DIT (chantier 53, #674) : le même
// identifiant que celui de la bibliothèque ; les autres non.
func TestAPeerGameAlreadyHereIsMarked(t *testing.T) {
	zelda := storage.RomID("nes", "Zelda.nes")
	peer := newFakePeer(t, "ami", map[string][]listing.Item{
		"nes": {{ID: zelda, Name: "Zelda", Files: []string{"Zelda.nes"}}, {ID: "uuid-m", Name: "Metroid"}},
	}, nil)
	defer peer.Close()
	server := serverWithPeer(t, peer)
	local, _ := listingServer(t, "roms/nes/Zelda.nes")
	server.storageRoot = local.storageRoot

	response := httptest.NewRecorder()
	server.servePeerRoms(context.Background(), response, testMember, "3", "nes", "")
	var listed struct {
		Data []retro_files.RomEntry `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &listed); err != nil || len(listed.Data) != 2 {
		t.Fatalf("liste : %d %s", response.Code, response.Body.String())
	}
	for _, rom := range listed.Data {
		if want := rom.Title == "Zelda"; rom.Here != want {
			t.Errorf("%s : déjà ici = %v, attendu %v", rom.Title, rom.Here, want)
		}
	}
}

// LES DISQUES D'UN JEU D'UN AMI SONT UN JEU AUSSI (chantier 57, `#716`) : la
// liste d'un serveur fédéré les groupe comme celle d'ici, par leurs noms.
func TestAPeerListingGroupsItsDiscs(t *testing.T) {
	peer := newFakePeer(t, "ami", map[string][]listing.Item{"ps1": {
		{ID: "uuid-2", Name: "Final Fantasy IX [F] [Disc2of4][SLES-12966]"},
		{ID: "uuid-1", Name: "Final Fantasy IX [F] [Disc1of4][SLES-02966]"},
		{ID: "uuid-4", Name: "Final Fantasy IX [F] [Disc4of4][SLES-32966]"},
		{ID: "uuid-3", Name: "Final Fantasy IX [F] [Disc3of4][SLES-22966]"},
		{ID: "uuid-t", Name: "Tekken 3 [E] [SCES-01237]"},
	}}, nil)
	server := serverWithPeer(t, peer)

	response := httptest.NewRecorder()
	server.servePeerRoms(context.Background(), response, testMember, "3", "ps1", "")
	var payload struct {
		Data []map[string]any `json:"data"`
	}
	_ = json.NewDecoder(response.Body).Decode(&payload)
	if response.Code != http.StatusOK || len(payload.Data) != 5 {
		t.Fatalf("liste = %d, %v", response.Code, payload.Data)
	}

	for _, rom := range payload.Data {
		if rom["reference"] == "srv3:uuid-t" {
			if rom["discGroup"] != nil || rom["series"] != "Tekken" {
				t.Errorf("Tekken 3 : %v", rom)
			}

			continue
		}
		disc := float64(rom["reference"].(string)[len("srv3:uuid-")] - '0')
		if rom["discGroup"] != "Final Fantasy IX [F]" || rom["disc"] != disc || rom["discCount"] != float64(4) || rom["series"] != "Final Fantasy" {
			t.Errorf("FF IX, disque %v : %v", disc, rom)
		}
	}
}
