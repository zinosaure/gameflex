package federation

// LES GESTES DU SERVEUR PRINCIPAL (chantier 107, point 3), contre un faux kernel : chaque refus, les listes sans jeton, et
// un jumelage contre le vrai module d'un pair.

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"

	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// fakeKiosk — un kernel qui note ce qu'on lui demande. Son registre : `entries` ; le compte qui fait le geste : `member`.
type fakeKiosk struct {
	member    string
	entries   []Entry
	failure   error
	pending   []int64
	dropped   []int64
	completed []Entry
	untwinned []int64
	forgotten []int64
	copies    remote.Copies
	sessions  remote.Sessions
}

func (kiosk *fakeKiosk) Servers() ([]Entry, error) { return kiosk.entries, kiosk.failure }

func (kiosk *fakeKiosk) Find(matches func(Entry) bool) (Entry, bool, error) {
	if kiosk.failure != nil {
		return Entry{}, false, kiosk.failure
	}
	for _, entry := range kiosk.entries {
		if matches(entry) {
			return entry, true, nil
		}
	}

	return Entry{}, false, nil
}

func (kiosk *fakeKiosk) Forget() {}

func (kiosk *fakeKiosk) AddAccount(string, Account) (Entry, error) {
	return Entry{}, errors.New("not in these tests")
}

func (kiosk *fakeKiosk) SetAccount(string, int64, Account) error {
	return errors.New("not in these tests")
}

func (kiosk *fakeKiosk) ForgetAccount(_ string, server int64) error {
	kiosk.forgotten = append(kiosk.forgotten, server)

	return nil
}

func (kiosk *fakeKiosk) AccountToken(member string, server int64) (string, error) {
	for _, entry := range kiosk.entries {
		if own, listed := entry.AsMember(member); listed && entry.ID == server && own.Token != "" {
			return own.Token, nil
		}
	}

	return "", ErrNoAccount
}

func (kiosk *fakeKiosk) PendingTwin(string) (int64, string, error) {
	id := int64(40 + len(kiosk.pending))
	kiosk.pending = append(kiosk.pending, id)

	return id, "notre-moitie", nil
}

func (kiosk *fakeKiosk) DropPendingTwin(id int64) error {
	kiosk.dropped = append(kiosk.dropped, id)

	return nil
}

func (kiosk *fakeKiosk) CompleteTwin(pending int64, link, token string, identity remote.Identity) (Entry, error) {
	ranged := Entry{ID: pending, Link: link, Token: token, Hostname: identity.Hostname, Identity: identity.Identity}
	kiosk.completed = append(kiosk.completed, ranged)

	return ranged, nil
}

func (kiosk *fakeKiosk) Untwin(id int64) error {
	kiosk.untwinned = append(kiosk.untwinned, id)

	return nil
}

func (kiosk *fakeKiosk) Member(*http.Request) string { return kiosk.member }

func (kiosk *fakeKiosk) Caller(member string) remote.Caller {
	return remote.Caller{Name: "Salon", Member: member, Kind: "server"}
}

func (kiosk *fakeKiosk) Copies() *remote.Copies { return &kiosk.copies }

func (kiosk *fakeKiosk) Sessions() *remote.Sessions { return &kiosk.sessions }

func (kiosk *fakeKiosk) ViaSecret() string { return "le-secret-des-jetons" }

// OwnGames — les jeux du serveur principal de ce faux kernel : « Zelda Classic » en NES, « Golden Sun » en GBA.
func (kiosk *fakeKiosk) OwnGames(_ *http.Request, query listing.Query, searched func(string) bool) []GameHit {
	hits := []GameHit{}
	for _, own := range []GameHit{{ConsoleID: "nes", Reference: "zc", Title: "Zelda Classic"}, {ConsoleID: "gba", Reference: "gs", Title: "Golden Sun"}} {
		rank, found := query.Rank(own.Title)
		if searched(own.ConsoleID) && found {
			own.Rank = rank
			hits = append(hits, own)
		}
	}

	return hits
}

func (kiosk *fakeKiosk) OwnConsoles(*http.Request) []string { return []string{"nes", "gba"} }

// newKiosk — un registre : un jumelage (1), le serveur de marc dans sa liste FE (3), un serveur de sa liste sans jeton
// (4), et celui de léa (5).
func newKiosk(t *testing.T) *fakeKiosk {
	t.Helper()
	kiosk := &fakeKiosk{member: "marc", entries: []Entry{
		{ID: 1, Link: "http://203.0.113.1:10200", Hostname: "Jumeau", Token: "jeton-du-jumeau"},
		{ID: 3, Link: "http://203.0.113.3:10200", Hostname: "Chez Paul",
			Accounts: []EntryAccount{{Username: "marc", Account: "marc", Token: "jeton-de-marc"}}},
		{ID: 4, Link: "http://203.0.113.4:10200", Hostname: "Chez Jeanne",
			Accounts: []EntryAccount{{Username: "marc", Account: "marc"}}},
		{ID: 5, Link: "http://203.0.113.5:10200", Hostname: "Chez Léa",
			Accounts: []EntryAccount{{Username: "lea", Account: "lea", Token: "jeton-de-lea"}}},
	}}
	kiosk.copies.Dir = t.TempDir()

	return kiosk
}

// gesture — une requête aux gestes, montés comme les kernels les montent (la garde exceptée).
func gesture(kiosk Kiosk, method, path, body string) *httptest.ResponseRecorder {
	mux := http.NewServeMux()
	for _, route := range NewGestures(kiosk).Routes() {
		mux.HandleFunc(route.Pattern, route.Handler)
	}
	recorder := httptest.NewRecorder()
	mux.ServeHTTP(recorder, httptest.NewRequest(method, path, strings.NewReader(body)))

	return recorder
}

func TestTheGesturesRefuseAsTheServerDid(t *testing.T) {
	cases := []struct {
		name, method, path, body string
		status                   int
		code                     string
	}{
		{"un identifiant illisible", "GET", "/api/v1/servers/abc", "", 400, "bad_request"},
		{"un serveur inconnu", "GET", "/api/v1/servers/99", "", 404, "not_found"},
		{"le serveur d'un autre compte", "GET", "/api/v1/servers/5", "", 404, "not_found"},
		{"un jumelage n'est pas dans ma liste", "GET", "/api/v1/servers/1", "", 404, "not_found"},
		{"ajouter sans adresse", "POST", "/api/v1/servers", `{}`, 400, "bad_request"},
		{"ajouter sans code", "POST", "/api/v1/servers", `{"link":"http://203.0.113.9","username":"marc"}`, 400, "bad_request"},
		{"un autre compte de là-bas", "PUT", "/api/v1/servers/3/account", `{"username":"paul","code":"123456"}`, 409,
			"otherAccount"},
		{"retirer sans connexion", "DELETE", "/api/v1/servers/4/account", "", 404, "noFederatedAccount"},
		{"jouer sans connexion", "GET", "/api/v1/servers/4/session", "", 404, "noFederatedAccount"},
		{"jumeler, un corps illisible", "POST", "/api/v1/exchange/servers", `x`, 400, "bad_request"},
		{"jumeler, un code qui n'en est pas un", "POST", "/api/v1/exchange/servers",
			`{"link":"http://203.0.113.9","code":"48291","self":"http://198.51.100.2"}`, 400, "notPairingCode"},
		{"jumeler un jumeau", "POST", "/api/v1/exchange/servers",
			`{"link":"http://203.0.113.1:10200/","code":"482 913","self":"http://198.51.100.2"}`, 409, "alreadyRegistered"},
		{"un jumeau inconnu", "GET", "/api/v1/exchange/servers/3", "", 404, "not_found"},
		{"retirer un jumelage inconnu", "DELETE", "/api/v1/exchange/servers/3", "", 404, "not_found"},
	}
	for _, each := range cases {
		t.Run(each.name, func(t *testing.T) {
			kiosk := newKiosk(t)
			recorder := gesture(kiosk, each.method, each.path, each.body)
			if recorder.Code != each.status || refusal(t, recorder) != each.code {
				t.Fatalf("%d %q, attendu %d %q : %s", recorder.Code, refusal(t, recorder), each.status, each.code,
					recorder.Body)
			}
			if len(kiosk.pending) != 0 {
				t.Fatalf("une moitié créée avant le refus : %v", kiosk.pending)
			}
		})
	}

	t.Run("un registre illisible", func(t *testing.T) {
		kiosk := newKiosk(t)
		kiosk.failure = errors.New("the accounts service is down")
		if recorder := gesture(kiosk, "GET", "/api/v1/servers", ""); recorder.Code != 502 || refusal(t, recorder) != "server_failed" {
			t.Fatalf("la liste : %d %s", recorder.Code, recorder.Body)
		}
		if recorder := gesture(kiosk, "GET", "/api/v1/servers/3", ""); recorder.Code != 503 || refusal(t, recorder) != "server_failed" {
			t.Fatalf("une entrée : %d %s", recorder.Code, recorder.Body)
		}
	})
}

// UN PAIR D'UNE AUTRE VERSION SE DIT À CHAQUE GESTE (chantier 107, point 3c) : sa version se lit sur chaque réponse ; un
// pair plus récent demande de mettre à jour ce GameFlex, un plus ancien (qui n'annonce rien) de le mettre à jour, lui —
// jamais « il ne répond pas », il a répondu. Sa fiche, puis la liste, le montrent sous `state`.
func TestAPeerOfAnotherVersionIsSaidAtEachGesture(t *testing.T) {
	newer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set(remote.ProtocolHeader, "2")
		_, _ = w.Write([]byte(`{"success":true,"data":{"hostname":"Chez Paul","token":"session"}}`))
	}))
	t.Cleanup(newer.Close)
	older := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	t.Cleanup(older.Close)
	kiosk := &fakeKiosk{member: "marc", entries: []Entry{{ID: 3, Link: newer.URL, Hostname: "Chez Paul",
		Accounts: []EntryAccount{{Username: "marc", Account: "marc", Token: "jeton-de-marc"}}}}}
	kiosk.copies.Dir = t.TempDir()

	if recorder := gesture(kiosk, "GET", "/api/v1/servers/3/session", ""); recorder.Code != http.StatusConflict ||
		refusal(t, recorder) != "selfOutdated" {
		t.Fatalf("jouer chez un pair plus récent : %d %s", recorder.Code, recorder.Body)
	}
	var known struct {
		Data Known `json:"data"`
	}
	recorder := gesture(kiosk, "GET", "/api/v1/servers/3", "")
	if err := json.Unmarshal(recorder.Body.Bytes(), &known); err != nil || known.Data.State != "selfOutdated" ||
		known.Data.Online == nil || !*known.Data.Online || known.Data.Listing != nil {
		t.Fatalf("sa fiche : %d %s", recorder.Code, recorder.Body)
	}
	if recorder := gesture(kiosk, "GET", "/api/v1/servers", ""); !strings.Contains(recorder.Body.String(), `"state":"selfOutdated"`) {
		t.Fatalf("la liste : %s", recorder.Body)
	}
	if recorder := gesture(kiosk, "POST", "/api/v1/servers", `{"link":"`+older.URL+`","username":"marc","code":"482913"}`); recorder.Code !=
		http.StatusConflict || refusal(t, recorder) != "peerOutdated" {
		t.Fatalf("rajouter un compte chez un pair plus ancien : %d %s", recorder.Code, recorder.Body)
	}
}

// UN SERVEUR QUI REVIENT PERD SA CROIX dès que ma session s'ouvre chez lui (`#963`) : la liste le redit en ligne, sans
// attendre la minute ni recharger la page.
func TestAServerThatAnswersAgainIsOnlineInTheList(t *testing.T) {
	silent := true
	paul := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		remote.Announce(w.Header())
		if silent || r.URL.Path != "/api/v1/federation/session" {
			w.WriteHeader(http.StatusBadGateway)

			return
		}
		_, _ = w.Write([]byte(`{"success":true,"data":{"token":"session","username":"marc","expiresAt":"2099-01-01T00:00:00Z"}}`))
	}))
	t.Cleanup(paul.Close)
	kiosk := &fakeKiosk{member: "marc", entries: []Entry{{ID: 3, Link: paul.URL, Hostname: "Chez Paul",
		Accounts: []EntryAccount{{Username: "marc", Account: "marc", Token: "jeton-de-marc"}}}}}
	kiosk.copies.Dir = t.TempDir()

	gesture(kiosk, "GET", "/api/v1/servers/3", "")
	if recorder := gesture(kiosk, "GET", "/api/v1/servers", ""); !strings.Contains(recorder.Body.String(), `"state":"offline"`) {
		t.Fatalf("un serveur muet : %s", recorder.Body)
	}
	if recorder := gesture(kiosk, "GET", "/api/v1/servers/3/session", ""); recorder.Code != http.StatusBadGateway {
		t.Fatalf("la session chez un serveur muet : %d", recorder.Code)
	}
	silent = false
	if recorder := gesture(kiosk, "GET", "/api/v1/servers/3/session", ""); recorder.Code != http.StatusOK {
		t.Fatalf("la session d'un serveur revenu : %d %s", recorder.Code, recorder.Body)
	}
	if recorder := gesture(kiosk, "GET", "/api/v1/servers", ""); !strings.Contains(recorder.Body.String(), `"state":"online"`) {
		t.Fatalf("un serveur revenu : %s", recorder.Body)
	}
}

func TestTheListsKeepTheirTokens(t *testing.T) {
	kiosk := newKiosk(t)
	read := func(path string) []Known {
		t.Helper()
		recorder := gesture(kiosk, "GET", path, "")
		if recorder.Code != http.StatusOK || strings.Contains(recorder.Body.String(), "jeton-") {
			t.Fatalf("%s : %d %s", path, recorder.Code, recorder.Body)
		}
		var envelope struct {
			Data []Known `json:"data"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}

		return envelope.Data
	}
	ids := func(known []Known) []int64 {
		listed := []int64{}
		for _, each := range known {
			listed = append(listed, each.ID)
		}

		return listed
	}

	if mine := read("/api/v1/servers"); !slices.Equal(ids(mine), []int64{3, 4}) || mine[0].Account != "marc" {
		t.Fatalf("la liste FE de marc : %+v", mine)
	}
	if twins := read("/api/v1/exchange/servers"); !slices.Equal(ids(twins), []int64{1}) {
		t.Fatalf("les jumelages : %+v", twins)
	}
}

// peer — un pair à jour : le vrai module, sur un faux hôte.
func peer(t *testing.T, host *fakeHost) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.Handle(Prefix+"/", http.StripPrefix(Prefix, Handler(host)))
	distant := httptest.NewServer(mux)
	t.Cleanup(distant.Close)

	return distant
}

func TestATwinIsRangedOrItsHalfDropped(t *testing.T) {
	host := &fakeHost{}
	distant := peer(t, host)
	body := `{"link":"` + distant.URL + `","code":"482 913","self":"http://198.51.100.2:10200"}`

	kiosk := newKiosk(t)
	recorder := gesture(kiosk, "POST", "/api/v1/exchange/servers", body)
	if recorder.Code != http.StatusCreated || len(kiosk.completed) != 1 || len(kiosk.dropped) != 0 {
		t.Fatalf("le jumelage : %d %s, rangé %+v, retiré %v", recorder.Code, recorder.Body, kiosk.completed, kiosk.dropped)
	}
	// L'échange a porté notre moitié chez l'autre ; sa sonde, avec un jeton qu'il ne reconnaît pas, a échoué : le
	// jumelage se range sous le nom que l'échange a rendu.
	if host.redemption.Code != "482913" || host.redemption.Token != "notre-moitie" || host.redemption.Link != "http://198.51.100.2:10200" ||
		kiosk.completed[0].Hostname != "Salon" || kiosk.completed[0].Token != "jeton-ne" {
		t.Fatalf("l'échange %+v, le rangé %+v", host.redemption, kiosk.completed[0])
	}
	if !strings.Contains(recorder.Body.String(), `"id":`+strconv.FormatInt(kiosk.completed[0].ID, 10)) {
		t.Fatalf("la page lit l'identifiant du rangé : %s", recorder.Body)
	}

	host.failure = &Refusal{Status: http.StatusLocked, Code: "pairingClosed", Message: "discovery mode is off"}
	kiosk = newKiosk(t)
	recorder = gesture(kiosk, "POST", "/api/v1/exchange/servers", body)
	// Le client dit le refus de l'autre comme la page le lit (remote.RefusalCode) : un code hors du mode découverte.
	if recorder.Code != http.StatusBadRequest || refusal(t, recorder) != "pairingClosed" ||
		!slices.Equal(kiosk.dropped, kiosk.pending) || len(kiosk.completed) != 0 {
		t.Fatalf("un échange refusé : %d %s, en attente %v, retiré %v", recorder.Code, recorder.Body, kiosk.pending, kiosk.dropped)
	}
}

func TestUntwiningTellsTheOther(t *testing.T) {
	host := &fakeHost{}
	distant := peer(t, host)
	kiosk := newKiosk(t)
	kiosk.entries[0].Link = distant.URL

	recorder := gesture(kiosk, "DELETE", "/api/v1/exchange/servers/1", "")
	if recorder.Code != http.StatusNoContent || !slices.Equal(kiosk.untwinned, []int64{1}) || host.token != "jeton-du-jumeau" {
		t.Fatalf("retirer : %d %s, retiré %v, prévenu avec %q", recorder.Code, recorder.Body, kiosk.untwinned, host.token)
	}

	// Un jumeau qui ne répond pas n'empêche pas de le retirer ici.
	distant.Close()
	kiosk = newKiosk(t)
	kiosk.entries[0].Link = distant.URL
	if recorder := gesture(kiosk, "DELETE", "/api/v1/exchange/servers/1", ""); recorder.Code != http.StatusNoContent ||
		!slices.Equal(kiosk.untwinned, []int64{1}) {
		t.Fatalf("un jumeau muet : %d %s", recorder.Code, recorder.Body)
	}
}
