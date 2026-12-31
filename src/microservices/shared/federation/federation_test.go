package federation

// LA SUITE DE CONFORMITÉ (chantier 107) : chaque route de la table, chaque refus, chaque en-tête, contre un faux hôte.
// Les deux kernels montent ce module : c'est elle qui les empêche de redevenir différents.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"gameflex/consoles"
	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// Les jetons du faux hôte.
const (
	twinToken    = "jeton-du-jumelage"
	accountToken = "jeton-du-compte"
	bareToken    = "jeton-sans-portee"
	brokenToken  = "jeton-en-panne"
)

// fakeHost — un hôte qui note ce qu'on lui demande : la méthode appelée et les valeurs de chemin qu'elle a reçues.
type fakeHost struct {
	called     string
	values     map[string]string
	access     Access
	caller     Caller
	redemption Redemption
	token      string
	failure    error
	notBuilt   bool
	// game — le jeu « astro » de ce serveur, sur son disque (RomShelf).
	game string
}

func (host *fakeHost) Verify(_ context.Context, token string) (Access, error) {
	switch token {
	case twinToken:
		return Access{Label: "gamebox", Scopes: []string{ScopeCatalog, ScopeMetadataProviders}, RelayAllowed: true,
			Relayed: []int64{7}}, nil
	case accountToken:
		return Access{Label: "marc", Scopes: []string{ScopeCatalog}, Account: "marc", Consoles: []string{"nes"}}, nil
	case bareToken:
		return Access{Label: "nu"}, nil
	case brokenToken:
		return Access{}, errors.New("the accounts service is down")
	}

	return Access{}, ErrRefused
}

func (host *fakeHost) OpenSession(_ context.Context, token string, caller Caller) (Session, error) {
	host.token, host.caller = token, caller
	if host.failure != nil {
		return Session{}, host.failure
	}

	return Session{Token: "session", Username: "marc", ExpiresAt: time.Unix(1_800_000_000, 0).UTC(), PinRequired: true}, nil
}

func (host *fakeHost) RevokeSession(_ context.Context, token string) error {
	host.token = token

	return host.failure
}

func (host *fakeHost) Redeem(_ context.Context, redemption Redemption) (remote.Redeemed, error) {
	host.called, host.redemption = "Redeem", redemption
	if host.failure != nil {
		return remote.Redeemed{}, host.failure
	}

	return remote.Redeemed{Kind: redemption.Kind, Token: "jeton-ne", Identity: "gamebox", Hostname: "Salon"}, nil
}

func (host *fakeHost) Untwin(_ context.Context, token string) error {
	host.token = token

	return host.failure
}

func (host *fakeHost) Hostname() string { return "Salon" }

func (host *fakeHost) Listing(context.Context) (listing.Listing, error) {
	if host.notBuilt {
		return listing.Listing{}, errors.New("not built")
	}
	updated := time.Unix(1_700_000_000, 0).UTC()
	item := func(id, name string) listing.Item {
		return listing.Item{ID: id, Name: name, Files: []string{name + ".rom"}}
	}

	// Né comme celui d'un vrai hôte (listing.New) : un client refuse un listing sans version de format.
	served := listing.New(listing.SelfSource, "Salon")
	served.Header.UpdatedAt = updated
	served.Header.Sections = map[string]listing.SectionInfo{
		listing.Roms: {UpdatedAt: updated, Consoles: map[string]int{"nes": 2, "snes": 1}},
		listing.Bios: {UpdatedAt: updated, Consoles: map[string]int{"psx": 1}},
	}
	served.Roms = map[string][]listing.Item{"nes": {item("u1", "Metroid"), item("u2", "Zelda")}, "snes": {item("u3", "Mario")}}
	served.Bios = map[string][]listing.Item{"psx": {item("b1", "scph1001")}}

	return served, nil
}

func (host *fakeHost) UpdatedAt(context.Context) (time.Time, bool) {
	return time.Unix(1_700_000_000, 0).UTC(), !host.notBuilt
}

func (host *fakeHost) DisabledConsoles() []string { return nil }

func (host *fakeHost) StreamSizes() map[string][]string { return consoles.StreamSizesTable(nil) }

func (host *fakeHost) Relayed(_ context.Context, ids []int64) []listing.RelayedServer {
	return []listing.RelayedServer{{ID: ids[0], Name: "Chalet"}}
}

// note — le handler d'un fichier, d'une fiche ou d'un flux : il note son nom, l'accès et ses valeurs de chemin.
func (host *fakeHost) note(name string, r *http.Request, w http.ResponseWriter, keys ...string) {
	host.called, host.values, host.access = name, map[string]string{}, AccessOf(r)
	for _, key := range keys {
		host.values[key] = r.PathValue(key)
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(name))
}

func (host *fakeHost) RomShelf(r *http.Request) (gamecopy.Shelf, error) {
	switch r.PathValue("ref") {
	case "astro":
		return gamecopy.Local(host.game)
	case "steam":
		return nil, &Refusal{Status: http.StatusForbidden, Code: "not_downloadable", Message: "played on its server"}
	}

	return nil, os.ErrNotExist
}
func (host *fakeHost) ServeBios(w http.ResponseWriter, r *http.Request) {
	host.note("ServeBios", r, w, "consoleId", "name")
}
func (host *fakeHost) ServeCore(w http.ResponseWriter, r *http.Request) {
	host.note("ServeCore", r, w, "consoleId", "name")
}
func (host *fakeHost) ServeBundle(w http.ResponseWriter, r *http.Request) {
	host.note("ServeBundle", r, w, "consoleId", "file")
}
func (host *fakeHost) ServeParams(w http.ResponseWriter, r *http.Request) {
	host.note("ServeParams", r, w, "consoleId", "emulator", "preset")
}
func (host *fakeHost) ServePatch(w http.ResponseWriter, r *http.Request) {
	host.note("ServePatch", r, w, "consoleId", "name")
}
func (host *fakeHost) ServeGameMetadata(w http.ResponseWriter, r *http.Request) {
	host.note("ServeGameMetadata", r, w, "consoleId", "ref")
}
func (host *fakeHost) ServeGameImage(w http.ResponseWriter, r *http.Request) {
	host.note("ServeGameImage", r, w, "consoleId", "ref", "kind")
}
func (host *fakeHost) ServeMetadataArchive(w http.ResponseWriter, r *http.Request) {
	host.note("ServeMetadataArchive", r, w, "consoleId", "ref")
}
func (host *fakeHost) ServeMetadataSearch(w http.ResponseWriter, r *http.Request) {
	host.note("ServeMetadataSearch", r, w, "consoleId")
}
func (host *fakeHost) ServeProviderGame(w http.ResponseWriter, r *http.Request) {
	host.note("ServeProviderGame", r, w, "consoleId", "service", "externalId")
}
func (host *fakeHost) ServeConsoleBackgrounds(w http.ResponseWriter, r *http.Request) {
	host.note("ServeConsoleBackgrounds", r, w, "consoleId")
}
func (host *fakeHost) ServeConsoleBackground(w http.ResponseWriter, r *http.Request) {
	host.note("ServeConsoleBackground", r, w, "consoleId", "name")
}
func (host *fakeHost) ServeCheats(w http.ResponseWriter, r *http.Request) {
	host.note("ServeCheats", r, w, "consoleId", "gameId")
}
func (host *fakeHost) ServeDevices(w http.ResponseWriter, r *http.Request) {
	host.note("ServeDevices", r, w)
}
func (host *fakeHost) ServeRelay(w http.ResponseWriter, r *http.Request) {
	host.note("ServeRelay", r, w, "id", "rest")
	host.values["path"], host.values["escaped"] = RelayedPath(r)
}

// call — une requête au module monté comme les kernels le montent (sous Prefix), avec ce jeton et ces en-têtes.
func call(host *fakeHost, method, path, token string, body string, headers map[string]string) *httptest.ResponseRecorder {
	return serve(host, method, path, token, body, headers)
}

// callHost — la même, pour un autre hôte.
func callHost(host Host, method, path, token string) *httptest.ResponseRecorder {
	return serve(host, method, path, token, "", nil)
}

func serve(host Host, method, path, token string, body string, headers map[string]string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, Prefix+path, strings.NewReader(body))
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	recorder := httptest.NewRecorder()
	http.StripPrefix(Prefix, Handler(host)).ServeHTTP(recorder, request)

	return recorder
}

// refusal — le code d'un refus, dans l'enveloppe de tous les kernels.
func refusal(t *testing.T, recorder *httptest.ResponseRecorder) string {
	t.Helper()
	var answer struct {
		Success   bool   `json:"success"`
		ErrorCode string `json:"errorCode"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || answer.Success {
		t.Fatalf("pas un refus : %d %s", recorder.Code, recorder.Body.String())
	}

	return answer.ErrorCode
}

// data — la donnée d'une réponse, dans l'enveloppe de tous les kernels.
func data(t *testing.T, recorder *httptest.ResponseRecorder, into any) {
	t.Helper()
	var answer struct {
		Success bool            `json:"success"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || !answer.Success || recorder.Code != http.StatusOK {
		t.Fatalf("pas une réponse : %d %s", recorder.Code, recorder.Body.String())
	}
	if err := json.Unmarshal(answer.Data, into); err != nil {
		t.Fatalf("donnée illisible : %v — %s", err, answer.Data)
	}
}

// CHAQUE RÉPONSE DIT LA VERSION DU PROTOCOLE, refus compris, et s'ouvre à toute origine ; le pré-vol passe sans jeton.
func TestEveryAnswerAnnouncesTheProtocol(t *testing.T) {
	host := &fakeHost{}
	for _, recorder := range []*httptest.ResponseRecorder{
		call(host, http.MethodGet, "/identity", twinToken, "", nil),
		call(host, http.MethodGet, "/listing", "", "", nil),
		call(host, http.MethodPost, "/redeem", "", `{"code":"482913"}`, nil),
		call(host, http.MethodOptions, "/roms/nes/u1", "", "", nil),
	} {
		if got := recorder.Header().Get(remote.ProtocolHeader); got != "1" {
			t.Errorf("%d : version annoncée %q", recorder.Code, got)
		}
		if recorder.Header().Get("Access-Control-Allow-Origin") != "*" ||
			!strings.Contains(recorder.Header().Get("Access-Control-Expose-Headers"), remote.ProtocolHeader) ||
			!strings.Contains(recorder.Header().Get("Access-Control-Allow-Headers"), remote.ProtocolHeader) {
			t.Errorf("%d : CORS %v", recorder.Code, recorder.Header())
		}
	}
	if preflight := call(host, http.MethodOptions, "/listing", "", "", nil); preflight.Code != http.StatusNoContent || preflight.Header().Get("Access-Control-Max-Age") != PreflightAge {
		t.Fatalf("pré-vol = %d, %v", preflight.Code, preflight.Header())
	}
}

// LA GARDE : sans jeton ou avec un jeton refusé, 401 `token_refused` ; le service des comptes en panne, 503
// `identity_unavailable` (jamais un refus) ; sans la portée, 403 `token_refused`. Le jeton d'un WebSocket ouvert par une
// page arrive dans l'adresse.
func TestTheGuardRefusesWhatItMust(t *testing.T) {
	host := &fakeHost{}
	for _, check := range []struct {
		token  string
		status int
		code   string
	}{
		{"", http.StatusUnauthorized, "token_refused"},
		{"inconnu", http.StatusUnauthorized, "token_refused"},
		{brokenToken, http.StatusServiceUnavailable, "identity_unavailable"},
		{bareToken, http.StatusForbidden, "token_refused"},
	} {
		recorder := call(host, http.MethodGet, "/listing", check.token, "", nil)
		if recorder.Code != check.status || refusal(t, recorder) != check.code {
			t.Errorf("jeton %q : %d %s", check.token, recorder.Code, recorder.Body.String())
		}
	}
	// /identity ne demande aucune portée.
	if recorder := call(host, http.MethodGet, "/identity", bareToken, "", nil); recorder.Code != http.StatusOK {
		t.Fatalf("/identity sans portée = %d", recorder.Code)
	}
	if recorder := call(host, http.MethodGet, "/remoteplay/devices?token="+twinToken, "", "", nil); recorder.Code != http.StatusOK ||
		host.called != "ServeDevices" || host.access.Token != twinToken {
		t.Fatalf("jeton dans l'adresse : %d %s %+v", recorder.Code, host.called, host.access)
	}
}

// L'IDENTITÉ : le nom de ce serveur, celui du porteur, ce que son jeton ouvre et la version du protocole.
func TestIdentitySaysWhoAndWhichVersion(t *testing.T) {
	var answer identity
	data(t, call(&fakeHost{}, http.MethodGet, "/identity", twinToken, "", nil), &answer)
	if answer.Hostname != "Salon" || answer.Identity != "gamebox" || len(answer.Scopes) != 2 || answer.Protocol != remote.Protocol {
		t.Fatalf("identité = %+v", answer)
	}
}

// LE LISTING À UN JUMEAU : tout, avec ce que son jeton ouvre, les consoles coupées (jamais nulles) et le relais ; son
// en-tête seul ; sa date ; 503 `games_not_ready` avant qu'il soit construit.
func TestTheListingOfATwin(t *testing.T) {
	host := &fakeHost{}
	var served listing.Listing
	data(t, call(host, http.MethodGet, "/listing", twinToken, "", nil), &served)
	if len(served.Roms["nes"]) != 2 || len(served.Bios["psx"]) != 1 || len(served.Header.Scopes) != 2 ||
		served.Header.DisabledConsoles == nil || !served.Header.RelayAllowed || len(served.Header.Relayed) != 1 ||
		served.Header.Relayed[0].Name != "Chalet" {
		t.Fatalf("listing = %+v", served.Header)
	}

	var header map[string]any
	data(t, call(host, http.MethodGet, "/listing/header", twinToken, "", nil), &header)
	if _, games := header["roms"]; games || header["scopes"] == nil {
		t.Fatalf("en-tête = %v", header)
	}

	var updated struct {
		UpdatedAt        time.Time               `json:"updatedAt"`
		Scopes           []string                `json:"scopes"`
		DisabledConsoles []string                `json:"disabledConsoles"`
		RelayAllowed     bool                    `json:"relayAllowed"`
		Relayed          []listing.RelayedServer `json:"relayed"`
	}
	data(t, call(host, http.MethodGet, "/listing/updated", twinToken, "", nil), &updated)
	if !updated.UpdatedAt.Equal(time.Unix(1_700_000_000, 0)) || len(updated.Scopes) != 2 || updated.DisabledConsoles == nil ||
		!updated.RelayAllowed || len(updated.Relayed) != 1 {
		t.Fatalf("date = %+v", updated)
	}

	host.notBuilt = true
	for _, path := range []string{"/listing", "/listing/header", "/listing/updated", "/games/nes"} {
		if recorder := call(host, http.MethodGet, path, twinToken, "", nil); recorder.Code != http.StatusServiceUnavailable ||
			refusal(t, recorder) != "games_not_ready" {
			t.Errorf("%s pas construit : %d", path, recorder.Code)
		}
	}
}

// CE QU'UN COMPTE VOIT (GameFlex FE) : les jeux de ses consoles, et rien de l'échange — ni BIOS, ni le relais vide
// d'un jumelage ; un relais vide se dit par une liste vide à la date.
func TestTheListingOfAnAccount(t *testing.T) {
	var served listing.Listing
	data(t, call(&fakeHost{}, http.MethodGet, "/listing", accountToken, "", nil), &served)
	if len(served.Roms) != 1 || len(served.Roms["nes"]) != 2 || len(served.Bios) != 0 ||
		served.Header.Sections[listing.Roms].Consoles["snes"] != 0 || len(served.Header.Sections[listing.Bios].Consoles) != 0 {
		t.Fatalf("listing d'un compte = %+v / %+v", served.Roms, served.Header.Sections)
	}
	var updated struct {
		Relayed []listing.RelayedServer `json:"relayed"`
	}
	data(t, call(&fakeHost{}, http.MethodGet, "/listing/updated", accountToken, "", nil), &updated)
	if updated.Relayed == nil || len(updated.Relayed) != 0 {
		t.Fatalf("relais d'un compte = %v", updated.Relayed)
	}
}

// LES JEUX D'UNE CONSOLE, MIS EN FORME : sous les noms de la liste d'edge, filtrés par titre ; une console qu'un compte
// ne lance pas n'a aucun jeu pour lui.
func TestTheGamesOfAConsole(t *testing.T) {
	var games []map[string]any
	data(t, call(&fakeHost{}, http.MethodGet, "/games/nes?q=metr", twinToken, "", nil), &games)
	if len(games) != 1 || games[0]["title"] != "Metroid" {
		t.Fatalf("jeux = %v", games)
	}
	data(t, call(&fakeHost{}, http.MethodGet, "/games/snes", accountToken, "", nil), &games)
	if len(games) != 0 {
		t.Fatalf("une console hors du compte = %v", games)
	}
}

// CHAQUE ROUTE DE LA TABLE ARRIVE À SON HANDLER avec ses valeurs de chemin ; celles de l'échange refusent le jeton d'un
// compte (403 `exchange_only`), les autres le laissent passer.
func TestEveryRouteReachesItsHandler(t *testing.T) {
	for _, route := range []struct {
		method, path, handler string
		values                map[string]string
		exchange              bool
	}{
		{"GET", "/bios/psx/scph1001.bin", "ServeBios", map[string]string{"consoleId": "psx", "name": "scph1001.bin"}, true},
		{"HEAD", "/cores/nes/fceumm?platform=android", "ServeCore", map[string]string{"name": "fceumm"}, true},
		{"GET", "/bundles/ps3/rpcs3.tar.zst", "ServeBundle", map[string]string{"file": "rpcs3.tar.zst"}, true},
		{"GET", "/params/ps2/pcsx2", "ServeParams", map[string]string{"emulator": "pcsx2", "preset": ""}, true},
		{"GET", "/params/ps2/pcsx2/presets/rapide", "ServeParams", map[string]string{"preset": "rapide"}, true},
		{"HEAD", "/patches/ps3/BLES00001.zip", "ServePatch", map[string]string{"name": "BLES00001.zip"}, true},
		{"GET", "/metadata/nes/u1", "ServeGameMetadata", map[string]string{"ref": "u1"}, false},
		{"GET", "/metadata/nes/u1/images/cover", "ServeGameImage", map[string]string{"ref": "u1", "kind": "cover"}, false},
		{"GET", "/metadata/nes/u1/archive", "ServeMetadataArchive", map[string]string{"ref": "u1"}, true},
		{"GET", "/metadata/nes/search?q=zel", "ServeMetadataSearch", map[string]string{"consoleId": "nes"}, true},
		{"GET", "/metadata/nes/providers/igdb/1022", "ServeProviderGame", map[string]string{"service": "igdb", "externalId": "1022"}, true},
		{"GET", "/metadata/nes/backgrounds", "ServeConsoleBackgrounds", map[string]string{"consoleId": "nes"}, false},
		{"GET", "/metadata/nes/backgrounds/archive", "ServeConsoleBackground", map[string]string{"name": "archive"}, false},
		{"GET", "/cheats/nes/1234ABCD", "ServeCheats", map[string]string{"gameId": "1234ABCD"}, true},
		{"GET", "/remoteplay/devices", "ServeDevices", map[string]string{}, false},
		{"HEAD", "/relay/7/api/v1/federation/listing", "ServeRelay", map[string]string{"id": "7", "rest": "api/v1/federation/listing"}, true},
		{"POST", "/relay/7/api/v1/federation/roms/ps5/u%2F1/pack", "ServeRelay", map[string]string{"id": "7", "escaped": "/roms/ps5/u%2F1/pack"}, true},
	} {
		host := &fakeHost{}
		recorder := call(host, route.method, route.path, twinToken, "", nil)
		if recorder.Code != http.StatusOK || host.called != route.handler {
			t.Errorf("%s %s → %d %q, attendu %s", route.method, route.path, recorder.Code, host.called, route.handler)

			continue
		}
		for key, want := range route.values {
			if got := host.values[key]; got != want {
				t.Errorf("%s %s : %s = %q, attendu %q", route.method, route.path, key, got, want)
			}
		}
		if host.access.Label != "gamebox" {
			t.Errorf("%s %s : l'accès n'arrive pas au handler (%+v)", route.method, route.path, host.access)
		}

		host = &fakeHost{}
		recorder = call(host, route.method, route.path, accountToken, "", nil)
		if route.exchange && (recorder.Code != http.StatusForbidden || host.called != "" ||
			(route.method == "GET" && refusal(t, recorder) != "exchange_only")) {
			t.Errorf("%s %s avec un compte : %d %q", route.method, route.path, recorder.Code, host.called)
		}
		if !route.exchange && (recorder.Code != http.StatusOK || host.called != route.handler) {
			t.Errorf("%s %s avec un compte : %d %q", route.method, route.path, recorder.Code, host.called)
		}
	}
}

// LE JEU D'UN FOURNISSEUR demande aussi `metadata-providers` ; une adresse de fiche qui n'est d'aucune sorte n'arrive
// nulle part ; une méthode d'écriture sur le catalogue non plus.
func TestWhatNoRouteServes(t *testing.T) {
	catalogOnly := &catalogOnlyHost{fakeHost: &fakeHost{}}
	recorder := callHost(catalogOnly, http.MethodGet, "/metadata/nes/providers/igdb/1022", twinToken)
	if recorder.Code != http.StatusForbidden || refusal(t, recorder) != "token_refused" || catalogOnly.called != "" {
		t.Fatalf("fournisseur sans la portée = %d %q", recorder.Code, catalogOnly.called)
	}
	for _, path := range []string{"/metadata/nes/u1/inconnu", "/metadata/nes/u1/inconnu/x"} {
		if recorder := call(&fakeHost{}, http.MethodGet, path, twinToken, "", nil); recorder.Code != http.StatusNotFound ||
			refusal(t, recorder) != "not_found" {
			t.Errorf("%s = %d", path, recorder.Code)
		}
	}
	if recorder := call(&fakeHost{}, http.MethodPost, "/listing", twinToken, "", nil); recorder.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST /listing = %d", recorder.Code)
	}
	// Un relais ne repasse qu'un POST : les petits fichiers d'un jeu.
	for _, path := range []string{"/relay/7/listing", "/relay/7/roms/nes/u1", "/relay/7/api/v1/federation/redeem", "/relay/7/patches/ps4/pack"} {
		host := &fakeHost{}
		if recorder := call(host, http.MethodPost, path, twinToken, "{}", nil); recorder.Code != http.StatusNotFound || host.called != "" {
			t.Errorf("POST %s = %d, %q", path, recorder.Code, host.called)
		}
	}
}

// catalogOnlyHost — le même hôte, dont le jumelage n'a que la portée du catalogue.
type catalogOnlyHost struct {
	*fakeHost
}

func (host *catalogOnlyHost) Verify(ctx context.Context, token string) (Access, error) {
	access, err := host.fakeHost.Verify(ctx, token)
	access.Scopes = []string{ScopeCatalog}

	return access, err
}

// JOUER ICI SOUS SON COMPTE : le jeton de la connexion contre une session, avec qui la demande ; un jeton refusé, 401 ;
// un compte suspendu, le refus du service des comptes tel quel ; une panne, 503. Ses consoles ne sont jamais nulles.
func TestASessionUnderAnAccount(t *testing.T) {
	host := &fakeHost{}
	recorder := call(host, http.MethodPost, "/session", accountToken, "", map[string]string{
		"X-GameFlex-From": "Gamebox", "X-GameFlex-Member": "gino", remote.MemberNameHeader: "Gino%20D.",
		"X-GameFlex-Kind": "server", "X-Forwarded-For": "203.0.113.7, 198.51.100.2",
	})
	var session Session
	data(t, recorder, &session)
	if session.Token != "session" || session.Consoles == nil || !session.PinRequired || host.token != accountToken ||
		host.caller != (Caller{From: "Gamebox", Member: "gino", MemberName: "Gino D.", Kind: "server", Address: "203.0.113.7"}) {
		t.Fatalf("session = %+v, appelant %+v", session, host.caller)
	}

	if recorder := call(host, http.MethodPost, "/session", "", "", nil); recorder.Code != http.StatusUnauthorized ||
		refusal(t, recorder) != "token_refused" {
		t.Fatalf("sans jeton = %d", recorder.Code)
	}
	for _, check := range []struct {
		failure error
		status  int
		code    string
	}{
		{ErrRefused, http.StatusUnauthorized, "token_refused"},
		{&Refusal{Status: http.StatusForbidden, Code: "account_suspended", Message: "suspended"}, http.StatusForbidden, "account_suspended"},
		{errors.New("down"), http.StatusServiceUnavailable, "identity_unavailable"},
	} {
		host.failure = check.failure
		if recorder := call(host, http.MethodPost, "/session", accountToken, "", nil); recorder.Code != check.status ||
			refusal(t, recorder) != check.code {
			t.Errorf("%v : %d %s", check.failure, recorder.Code, recorder.Body.String())
		}
	}
}

// SE DÉCONNECTER : la connexion révoquée avec son jeton même (204) ; un jeton inconnu, 401.
func TestRevokingAConnection(t *testing.T) {
	host := &fakeHost{}
	if recorder := call(host, http.MethodPost, "/session/revoke", accountToken, "", nil); recorder.Code != http.StatusNoContent ||
		host.token != accountToken {
		t.Fatalf("révoquer = %d", recorder.Code)
	}
	host.failure = ErrRefused
	if recorder := call(host, http.MethodPost, "/session/revoke", "inconnu", "", nil); recorder.Code != http.StatusUnauthorized ||
		refusal(t, recorder) != "token_refused" {
		t.Fatalf("inconnu = %d", recorder.Code)
	}
}

// PLUS PERSONNE N'ADMINISTRE PAR LA FÉDÉRATION (le porteur, 2026-12-25) : ni le jeton d'un jumelage ni celui d'un compte
// n'ouvrent ici une session d'administration. « Ce serveur peut m'administrer » vit sur la connexion d'un compte, et la
// page d'en face demande sa session au service des comptes.
func TestNoTwinAdministersThroughTheFederation(t *testing.T) {
	for _, token := range []string{twinToken, accountToken} {
		if recorder := call(&fakeHost{}, http.MethodPost, "/admin-session", token, "", nil); recorder.Code != http.StatusNotFound &&
			recorder.Code != http.StatusMethodNotAllowed {
			t.Fatalf("/admin-session = %d", recorder.Code)
		}
	}
}

// ÉCHANGER UN CODE : il faut annoncer notre version (426 `protocolMismatch` sinon, sans rien consommer), un code, et pour
// un jumelage une adresse ; les refus du service des comptes passent tels quels, `Retry-After` compris.
func TestRedeemingACode(t *testing.T) {
	version := map[string]string{remote.ProtocolHeader: "1", "X-GameFlex-Kind": "server", "X-Forwarded-For": "203.0.113.9"}
	for _, announced := range []string{"", "0", "2"} {
		host := &fakeHost{}
		headers := map[string]string{}
		if announced != "" {
			headers[remote.ProtocolHeader] = announced
		}
		recorder := call(host, http.MethodPost, "/redeem", "", `{"code":"482913","kind":"federation"}`, headers)
		if recorder.Code != http.StatusUpgradeRequired || refusal(t, recorder) != "protocolMismatch" || host.called != "" {
			t.Errorf("version %q : %d %q", announced, recorder.Code, host.called)
		}
	}

	host := &fakeHost{}
	recorder := call(host, http.MethodPost, "/redeem", "",
		`{"code":"482913","kind":"federation","username":" marc ","from":" Gamebox ","link":"gamebox.example","token":" moitie "}`, version)
	var redeemed remote.Redeemed
	data(t, recorder, &redeemed)
	if redeemed.Token != "jeton-ne" || redeemed.Hostname != "Salon" || host.redemption != (Redemption{
		Code: "482913", Kind: "federation", Username: "marc", From: "Gamebox", Link: "https://gamebox.example",
		Token: "moitie", Caller: "server", Address: "203.0.113.9",
	}) {
		t.Fatalf("échangé %+v, demandé %+v", redeemed, host.redemption)
	}

	for _, body := range []string{`{}`, `pas du json`} {
		if recorder := call(&fakeHost{}, http.MethodPost, "/redeem", "", body, version); recorder.Code != http.StatusBadRequest ||
			refusal(t, recorder) != "bad_request" {
			t.Errorf("%s = %d", body, recorder.Code)
		}
	}
	if recorder := call(&fakeHost{}, http.MethodPost, "/redeem", "", `{"code":"482913","link":"","token":"moitie"}`, version); recorder.Code != http.StatusBadRequest ||
		refusal(t, recorder) != "invalidLink" {
		t.Fatalf("un jumelage sans adresse = %d", recorder.Code)
	}

	host = &fakeHost{failure: &Refusal{Status: http.StatusTooManyRequests, Code: "invitationThrottled", Message: "slow down", RetryAfter: "60"}}
	recorder = call(host, http.MethodPost, "/redeem", "", `{"code":"482913"}`, version)
	if recorder.Code != http.StatusTooManyRequests || refusal(t, recorder) != "invitationThrottled" || recorder.Header().Get("Retry-After") != "60" {
		t.Fatalf("trop d'échecs = %d %v", recorder.Code, recorder.Header())
	}
	host.failure = errors.New("down")
	if recorder := call(host, http.MethodPost, "/redeem", "", `{"code":"482913"}`, version); recorder.Code != http.StatusServiceUnavailable ||
		refusal(t, recorder) != "identity_unavailable" {
		t.Fatalf("panne = %d", recorder.Code)
	}
}

// NOTRE JUMELAGE RETIRÉ PAR L'AUTRE : 204 avec le jeton que nous lui avions délivré, 404 `not_found` avec un autre.
func TestTheOtherRemovesOurTwin(t *testing.T) {
	host := &fakeHost{}
	if recorder := call(host, http.MethodDelete, "/twin", twinToken, "", nil); recorder.Code != http.StatusNoContent || host.token != twinToken {
		t.Fatalf("retirer = %d", recorder.Code)
	}
	host.failure = ErrRefused
	if recorder := call(host, http.MethodDelete, "/twin", "inconnu", "", nil); recorder.Code != http.StatusNotFound ||
		refusal(t, recorder) != "not_found" {
		t.Fatalf("inconnu = %d", recorder.Code)
	}
}

// UN RELAIS REPASSE LA ROUTE TELLE QU'ELLE EST ARRIVÉE (chantier 107) : une référence de jeu qui porte un `/` (`%2F`, la
// forme `<montage>/<chemin>` du téléphone) repart chez l'origine en un seul segment ; ce qui se juge (Relayable, `..`)
// se lit déséchappé. Le chemin entier d'un pair virtuel redevient la route seule.
func TestARelayKeepsThePathAsItCame(t *testing.T) {
	host := &fakeHost{}
	for asked, want := range map[string][2]string{
		"/relay/7/roms/nes/disque%2FMario%20Bros.zip":            {"/roms/nes/disque/Mario Bros.zip", "/roms/nes/disque%2FMario%20Bros.zip"},
		"/relay/7/api/v1/federation/roms/nes/disque%2FMario.zip": {"/roms/nes/disque/Mario.zip", "/roms/nes/disque%2FMario.zip"},
		"/relay/7/listing":                   {"/listing", "/listing"},
		"/relay/7/api/v1/federation/listing": {"/listing", "/listing"},
		"/relay/7/roms/nes/%2E%2E%2Fsecret":  {"/roms/nes/../secret", "/roms/nes/%2E%2E%2Fsecret"},
	} {
		if recorder := call(host, http.MethodGet, asked, twinToken, "", nil); recorder.Code != http.StatusOK || host.called != "ServeRelay" {
			t.Fatalf("%s = %d %s", asked, recorder.Code, host.called)
		}
		if got := [2]string{host.values["path"], host.values["escaped"]}; got != want {
			t.Errorf("%s : jugé %q, repassé %q ; attendu %q, %q", asked, got[0], got[1], want[0], want[1])
		}
	}
}
