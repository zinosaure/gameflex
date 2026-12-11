package api

// LE CODE D'APPAIRAGE (chantier 60), sur une horloge qu'on fait avancer : les
// deux modes, les codes, les deux compteurs, la trame.

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"gameflex/credential/internal/auth"
	"gameflex/credential/internal/database"
)

// fakeClock — une horloge qui n'avance que quand le test le dit ; ses
// minuteries partent dans Advance, dans l'ordre de leur échéance.
type fakeClock struct {
	mu     sync.Mutex
	now    time.Time
	timers []*fakeTimer
}

type fakeTimer struct {
	at      time.Time
	run     func()
	stopped bool
}

func newFakeClock() *fakeClock {
	// À L'HEURE D'AUJOURD'HUI, à la seconde : la purge des invitations échues lit l'horloge réelle (invitationClock).
	// Une date fixe a fait passer les codes pour échus dès que le jour réel l'a dépassée (2026-11-18).
	return &fakeClock{now: time.Now().UTC().Truncate(time.Second)}
}

func (clock *fakeClock) Now() time.Time {
	clock.mu.Lock()
	defer clock.mu.Unlock()

	return clock.now
}

func (clock *fakeClock) AfterFunc(wait time.Duration, run func()) func() bool {
	clock.mu.Lock()
	defer clock.mu.Unlock()
	timer := &fakeTimer{at: clock.now.Add(wait), run: run}
	clock.timers = append(clock.timers, timer)

	return func() bool {
		clock.mu.Lock()
		defer clock.mu.Unlock()
		alive := !timer.stopped
		timer.stopped = true

		return alive
	}
}

func (clock *fakeClock) Advance(wait time.Duration) {
	clock.mu.Lock()
	clock.now = clock.now.Add(wait)
	due := []*fakeTimer{}
	for _, timer := range clock.timers {
		if !timer.stopped && !timer.at.After(clock.now) {
			timer.stopped = true
			due = append(due, timer)
		}
	}
	clock.mu.Unlock()
	sort.Slice(due, func(left, right int) bool { return due[left].at.Before(due[right].at) })
	for _, timer := range due {
		timer.run()
	}
}

// pairingServer — un service à l'horloge injectée, un administrateur (1) et un
// joueur (2), le jeton du joueur actif ; plus un second joueur (3), actif aussi.
func pairingServer(t *testing.T) (*Server, *fakeClock) {
	t.Helper()
	server := invitationServer(t)
	clock := newFakeClock()
	server.pairing = newPairing(clock)
	if _, err := server.db.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('lea', 'x', 'Léa', ?)`, auth.RoleUser); err != nil {
		t.Fatal(err)
	}
	return server, clock
}

var thirdMember = auth.Principal{ID: 3, Username: "lea", DisplayName: "Léa", RoleLevel: auth.RoleUser}

// as — un gestionnaire, au nom de `principal`, avec son corps et son {id}.
func as(handler func(http.ResponseWriter, *http.Request, auth.Principal), principal auth.Principal, body, id string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	request.SetPathValue("id", id)
	handler(recorder, request, principal)

	return recorder
}

// newCode — un code créé, ou l'échec du test.
func newCode(t *testing.T, server *Server, principal auth.Principal, body string) invitationResponse {
	t.Helper()
	recorder := as(server.handleCreatePairingCode, principal, body, "")
	if recorder.Code != http.StatusCreated {
		t.Fatalf("création d'un code : %d %s", recorder.Code, recorder.Body.String())
	}
	var envelope struct {
		Item invitationResponse `json:"item"`
	}
	_ = json.Unmarshal(recorder.Body.Bytes(), &envelope)
	if !pairingCodeForm.MatchString(envelope.Item.Code) {
		t.Fatalf("le code n'a pas six chiffres : %q", envelope.Item.Code)
	}

	return envelope.Item
}

// frame — la trame `pairing` d'aujourd'hui, décodée.
type decodedFrame struct {
	Type   string `json:"type"`
	Server *struct {
		OpenUntil string `json:"open_until"`
		OpenedBy  string `json:"opened_by"`
	} `json:"server"`
	Accounts []struct {
		Username  string `json:"username"`
		OpenUntil string `json:"open_until"`
	} `json:"accounts"`
	Codes []struct {
		ID        int64  `json:"id"`
		Kind      string `json:"kind"`
		Author    string `json:"author"`
		ExpiresAt string `json:"expires_at"`
	} `json:"codes"`
	Ended  []pairingEnded  `json:"ended"`
	Closed []pairingClosed `json:"closed"`
}

func frameOf(t *testing.T, server *Server) decodedFrame {
	t.Helper()
	var frame decodedFrame
	if err := json.Unmarshal(server.PairingFrame(), &frame); err != nil {
		t.Fatal(err)
	}

	return frame
}

func endedReason(frame decodedFrame, id int64) string {
	for _, entry := range frame.Ended {
		if entry.ID == id {
			return entry.Reason
		}
	}

	return ""
}

// CRÉER UN CODE OUVRE SON MODE (le porteur, 2026-11-30 : « pas besoin d'avoir le switch mode découverte ») : le mode
// serveur à l'administrateur, le mode compte à chacun pour le sien ; jamais depuis une session venue d'ailleurs. Le code
// vit autant que le mode, cinq minutes.
func TestCreatingACodeOpensItsMode(t *testing.T) {
	server, clock := pairingServer(t)
	if recorder := as(server.handleCreatePairingCode, invitee, `{"kind":"federation"}`, ""); recorder.Code != http.StatusForbidden {
		t.Fatalf("un membre crée un code d'accès : %d", recorder.Code)
	}
	federated := thirdMember
	federated.Federated = true
	if recorder := as(server.handleCreatePairingCode, federated, `{"kind":"account","duration":"1w"}`, ""); recorder.Code != http.StatusForbidden {
		t.Fatalf("une session ouverte par jeton crée un code : %d", recorder.Code)
	}
	if frame := frameOf(t, server); frame.Server != nil || len(frame.Accounts) != 0 {
		t.Fatalf("un refus a ouvert un mode : %+v", frame)
	}

	code := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	until := pairingStamp(clock.Now().Add(5 * time.Minute))
	frame := frameOf(t, server)
	if frame.Server != nil || len(frame.Accounts) != 1 || frame.Accounts[0].Username != "marc" || frame.Accounts[0].OpenUntil != until || code.ExpiresAt != until {
		t.Fatalf("le code de compte et son mode : %+v (code jusqu'à %s)", frame, code.ExpiresAt)
	}
	newCode(t, server, inviter, `{"kind":"federation"}`)
	if frame := frameOf(t, server); frame.Server == nil || len(frame.Accounts) != 1 {
		t.Fatalf("le code d'accès ouvre le mode serveur, et lui seul : %+v", frame)
	}
}

// À CINQ MINUTES, LE CODE ÉCHOIT ET SON MODE S'ÉTEINT ; la base l'oublie.
func TestACodeAndItsModeLastFiveMinutes(t *testing.T) {
	server, clock := pairingServer(t)
	code := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	clock.Advance(5 * time.Minute)
	frame := frameOf(t, server)
	if len(frame.Accounts) != 0 || len(frame.Codes) != 0 || endedReason(frame, code.ID) != pairingExpired {
		t.Fatalf("à cinq minutes : %+v", frame)
	}
	if _, err := server.RedeemInvitation(code.Code, InvitationAccount, "Gamebox", "a", "", ""); err == nil {
		t.Fatal("un code échu a servi")
	}
	var rows int
	_ = server.db.QueryRow(`SELECT COUNT(*) FROM invitations WHERE pairing = 1`).Scan(&rows)
	if rows != 0 {
		t.Fatalf("%d codes restent en base", rows)
	}
}

// LE CODE SERVI OU ANNULÉ REFERME SON MODE (« 5 min ou jusqu'à activation ») ; le redémarrage efface les codes.
func TestUsingOrCancellingACodeClosesItsMode(t *testing.T) {
	server, _ := pairingServer(t)
	used := newCode(t, server, inviter, `{"kind":"federation","scopes":["catalog"]}`)
	if _, err := server.RedeemInvitation(used.Code, InvitationFederation, "Gamebox", "a", "", ""); err != nil {
		t.Fatal(err)
	}
	if frame := frameOf(t, server); frame.Server != nil || len(frame.Closed) != 1 || frame.Closed[0].Reason != pairingUsed {
		t.Fatalf("après l'échange : %+v", frame)
	}

	cancelled := newCode(t, server, inviter, `{"kind":"federation"}`)
	if recorder := as(server.handleCancelPairingCode, inviter, "", fmt.Sprint(cancelled.ID)); recorder.Code != http.StatusNoContent {
		t.Fatalf("annuler : %d", recorder.Code)
	}
	frame := frameOf(t, server)
	if frame.Server != nil || endedReason(frame, cancelled.ID) != pairingCancelled || frame.Closed[len(frame.Closed)-1].Reason != pairingOwner {
		t.Fatalf("après l'annulation : %+v", frame)
	}
	if _, err := server.RedeemInvitation(cancelled.Code, InvitationFederation, "Gamebox", "a", "", ""); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("le code annulé : %v", err)
	}

	newCode(t, server, inviter, `{"kind":"federation"}`)
	server.db.Close()
	db, err := database.Open()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var rows int
	_ = db.QueryRow(`SELECT COUNT(*) FROM invitations WHERE pairing = 1`).Scan(&rows)
	if rows != 0 {
		t.Fatalf("%d codes restent après un redémarrage", rows)
	}
}

// LE MODE D'UNE SORTE N'OUVRE PAS L'AUTRE : un code de compte ne s'échange pas comme un code d'accès.
func TestPairingCodesNeedTheModeOfTheirKind(t *testing.T) {
	server, _ := pairingServer(t)
	code := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "Gamebox", "a", "", ""); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("le mode compte ouvre les codes d'accès : %v", err)
	}
}

// UN CODE SERT UNE FOIS : le jeton de catalogue sous son nom et ses portées,
// `ended` dit à qui, puis plus rien. La liste et la révocation ne le voient pas.
func TestPairingCodeIsRedeemedOnce(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeServer, inviter)
	code := newCode(t, server, inviter, `{"kind":"federation","scopes":["catalog","metadata-providers"]}`)
	_, link := createInvitation(t, server, inviter, `{"kind":"federation","label":"Lien"}`)

	list := adminCall(server, server.handleListInvitations, http.MethodGet, "", "")
	if strings.Contains(list.Body.String(), `"label":""`) || !strings.Contains(list.Body.String(), "Lien") {
		t.Fatalf("la liste montre le code : %s", list.Body.String())
	}
	if recorder := adminCall(server, server.handleRevokeInvitation, http.MethodDelete, fmt.Sprint(code.ID), ""); recorder.Code != http.StatusNotFound {
		t.Fatalf("la révocation voit le code : %d", recorder.Code)
	}

	// SANS NOM (chantier 106) : l'accès prend celui du serveur qui échange.
	redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "Gamebox", "192.168.1.20", "client", "")
	if err != nil || redeemed.Identity != "Gamebox" || redeemed.Scopes != "catalog,metadata-providers" {
		t.Fatalf("échange : %+v %v", redeemed, err)
	}
	if recorder := internalCall(server, server.handleVerifyFederationToken, redeemed.Token); recorder.Code != http.StatusOK {
		t.Fatalf("le jeton né du code est refusé : %d", recorder.Code)
	}
	// Qui l'a échangé (chantier 100, S2) : un client de la fédération, gardé avec l'accès.
	if tokens := adminCall(server, server.handleListFederationTokens, http.MethodGet, "", ""); !strings.Contains(tokens.Body.String(), `"kind":"client"`) {
		t.Fatalf("la sorte de l'accès : %s", tokens.Body.String())
	}
	frame := frameOf(t, server)
	if len(frame.Ended) != 1 || frame.Ended[0].Reason != pairingUsed || frame.Ended[0].By != "Gamebox" || frame.Ended[0].From != "192.168.1.20" {
		t.Fatalf("ended : %+v", frame.Ended)
	}
	if strings.Contains(string(server.PairingFrame()), code.Code) {
		t.Fatal("la trame porte la valeur du code")
	}
	// Servi, il a refermé son mode : un second échange trouve le mode fermé.
	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "Gamebox", "192.168.1.20", "", ""); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("second échange : %v", err)
	}

	// L'invitation en lien suit son chemin, inchangée.
	if _, err := server.RedeemInvitation(link.Code, InvitationFederation, "", "a", "", ""); err != nil {
		t.Fatalf("le lien de 22 caractères : %v", err)
	}
}

// LE CODE D'UN COMPTE FAIT NAÎTRE UNE CONNEXION ; UN SECOND CODE DU MÊME AUTEUR
// TUE LE PREMIER ; L'AUTEUR L'ANNULE.
func TestAccountPairingCode(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeAccount, invitee)
	first := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	second := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	if reason := endedReason(frameOf(t, server), first.ID); reason != pairingCancelled {
		t.Fatalf("le premier code : %q", reason)
	}
	if _, err := server.RedeemInvitation(first.Code, InvitationAccount, "Gamebox", "a", "", ""); !errors.Is(err, ErrInvitationRefused) && first.Code != second.Code {
		t.Fatalf("le premier code vaut encore : %v", err)
	}

	// L'ÉCHANGE FAIT NAÎTRE LA CONNEXION (chantier 90) : sous le nom et pour la durée du code, au compte de son auteur.
	redeemed, err := server.RedeemInvitation(second.Code, InvitationAccount, "Gamebox", "a", "", "")
	if err != nil || redeemed.Identity != "marc" || len(redeemed.Token) != 64 {
		t.Fatalf("échange : %+v %v", redeemed, err)
	}
	var label, expiresAt string
	if err := server.db.QueryRow(`SELECT label, expires_at FROM account_tokens WHERE token = ? AND user_id = 2`, redeemed.Token).Scan(&label, &expiresAt); err != nil || label != "Gamebox" {
		t.Fatalf("la connexion née du code : %q %q (%v)", label, expiresAt, err)
	}
	if answer := sessionCall(server, redeemed.Token); answer.Code != http.StatusOK {
		t.Fatalf("la session de la connexion née du code : %d %s", answer.Code, answer.Body.String())
	}
	if recorder := as(server.handleCreatePairingCode, invitee, `{"kind":"account"}`, ""); recorder.Code != http.StatusBadRequest {
		t.Fatalf("un code de compte sans durée : %d, attendu 400", recorder.Code)
	}

	third := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	if recorder := as(server.handleCancelPairingCode, thirdMember, "", fmt.Sprint(third.ID)); recorder.Code != http.StatusNotFound {
		t.Fatalf("un autre annule le code : %d", recorder.Code)
	}
	if recorder := as(server.handleCancelPairingCode, invitee, "", fmt.Sprint(third.ID)); recorder.Code != http.StatusNoContent {
		t.Fatalf("l'auteur annule : %d", recorder.Code)
	}
	// Annulé, il a refermé le mode du compte de son auteur.
	if _, err := server.RedeemInvitation(third.Code, InvitationAccount, "Gamebox", "a", "", ""); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("code annulé : %v", err)
	}
}

// HUIT ÉCHANGES SIMULTANÉS, UN SEUL GAGNANT.
func TestConcurrentPairingRedeemsHaveOneWinner(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeServer, inviter)
	code := newCode(t, server, inviter, `{"kind":"federation"}`)

	var group sync.WaitGroup
	results := make(chan error, 8)
	for index := range 8 {
		group.Add(1)
		go func() {
			defer group.Done()
			_, err := server.RedeemInvitation(code.Code, InvitationFederation, "Gamebox", fmt.Sprintf("10.0.0.%d", index), "", "")
			results <- err
		}()
	}
	group.Wait()
	close(results)
	won := 0
	for err := range results {
		switch {
		case err == nil:
			won++
		case !errors.Is(err, ErrInvitationRefused) && !errors.Is(err, ErrPairingClosed):
			t.Fatalf("échec inattendu : %v", err)
		}
	}
	if won != 1 {
		t.Fatalf("%d gagnants, attendu 1", won)
	}
}

// wrongCode — un code de six chiffres qui n'est pas `except`.
func wrongCode(except ...string) string {
	for value := 0; ; value++ {
		candidate := fmt.Sprintf("%06d", value)
		taken := false
		for _, code := range except {
			taken = taken || code == candidate
		}
		if !taken {
			return candidate
		}
	}
}

// CINQ FAUX `federation`, DEPUIS CINQ ADRESSES : le mode serveur se ferme et
// ses codes partent ; les modes compte n'en savent rien. Prolonger ne rend
// aucun essai.
func TestFiveWrongFederationCodesCloseTheServerMode(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeServer, inviter)
	server.openMode(PairingScopeAccount, invitee)
	code := newCode(t, server, inviter, `{"kind":"federation"}`)
	accountCode := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	wrong := wrongCode(code.Code, accountCode.Code)

	for index := range 4 {
		if _, err := server.RedeemInvitation(wrong, InvitationFederation, "x", fmt.Sprintf("10.0.1.%d", index), "", ""); !errors.Is(err, ErrInvitationRefused) {
			t.Fatalf("faux %d : %v", index, err)
		}
	}
	server.openMode(PairingScopeServer, inviter)
	if _, err := server.RedeemInvitation(wrong, InvitationFederation, "x", "10.0.1.9", "", ""); !errors.Is(err, ErrInvitationRefused) {
		t.Fatalf("cinquième faux : %v", err)
	}

	frame := frameOf(t, server)
	if frame.Server != nil || endedReason(frame, code.ID) != pairingTooManyFailures || len(frame.Accounts) != 1 || len(frame.Codes) != 1 {
		t.Fatalf("après cinq faux : %+v", frame)
	}
	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "x", "a", "", ""); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("le bon code, après : %v", err)
	}

	// Rouvert, son compteur repart de zéro.
	server.openMode(PairingScopeServer, inviter)
	if _, err := server.RedeemInvitation(wrong, InvitationFederation, "x", "10.0.2.1", "", ""); !errors.Is(err, ErrInvitationRefused) {
		t.Fatal(err)
	}
	if frameOf(t, server).Server == nil {
		t.Fatal("le compteur n'est pas reparti de zéro")
	}
}

// CINQ FAUX `account` FERMENT TOUS LES MODES COMPTE, LE MODE SERVEUR RESTE ;
// UN CODE DE LA MAUVAISE SORTE COMPTE UN FAUX À SA SORTE, SANS RIEN CONSOMMER.
func TestFiveWrongAccountCodesCloseEveryAccountMode(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeServer, inviter)
	server.openMode(PairingScopeAccount, invitee)
	server.openMode(PairingScopeAccount, thirdMember)
	federationCode := newCode(t, server, inviter, `{"kind":"federation"}`)
	accountCode := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)

	// La mauvaise sorte : un faux au compteur `account`, le code federation reste.
	if _, err := server.RedeemInvitation(federationCode.Code, InvitationAccount, "x", "10.0.3.0", "", ""); !errors.Is(err, ErrInvitationRefused) {
		t.Fatalf("mauvaise sorte : %v", err)
	}
	wrong := wrongCode(federationCode.Code, accountCode.Code)
	for index := range 4 {
		if _, err := server.RedeemInvitation(wrong, InvitationAccount, "x", fmt.Sprintf("10.0.3.%d", index+1), "", ""); !errors.Is(err, ErrInvitationRefused) {
			t.Fatalf("faux %d : %v", index, err)
		}
	}

	frame := frameOf(t, server)
	if len(frame.Accounts) != 0 || frame.Server == nil || endedReason(frame, accountCode.ID) != pairingTooManyFailures || len(frame.Closed) != 2 {
		t.Fatalf("après cinq faux : %+v", frame)
	}
	if _, err := server.RedeemInvitation(federationCode.Code, InvitationFederation, "Gamebox", "a", "", ""); err != nil {
		t.Fatalf("le code federation, après : %v", err)
	}
}

// UN CODE DE SIX CHIFFRES HORS DE TOUT MODE EST REFUSÉ SANS RIEN COMPTER, et
// la route interne le dit en 423.
func TestPairingCodeOutsideAnyModeIsLocked(t *testing.T) {
	server, _ := pairingServer(t)
	for range 10 {
		if _, err := server.RedeemInvitation("123456", InvitationAccount, "x", "10.0.0.1", "", ""); !errors.Is(err, ErrPairingClosed) {
			t.Fatalf("hors mode : %v", err)
		}
	}
	server.openMode(PairingScopeAccount, invitee)
	code := newCode(t, server, invitee, `{"kind":"account","duration":"1w"}`)
	if _, err := server.RedeemInvitation(code.Code, InvitationAccount, "x", "10.0.0.1", "", ""); err != nil {
		t.Fatalf("le frein a compté les essais hors mode : %v", err)
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"code":"123456","kind":"federation","from":"x","address":"a"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	server.handleRedeemInvitation(recorder, request)
	if recorder.Code != http.StatusLocked || !strings.Contains(recorder.Body.String(), "pairingClosed") {
		t.Fatalf("route interne : %d %s", recorder.Code, recorder.Body.String())
	}
}

// L'ADMINISTRATION À DISTANCE CHOISIE À LA CRÉATION (chantier 73) suit l'invitation et le code d'appairage jusqu'à l'accès
// qu'ils font naître ; coupée, l'accès naît sans. Jamais accordée depuis une session venue d'ailleurs.
func TestRemoteAdministrationTravelsWithInvitationAndPairingCode(t *testing.T) {
	server, _ := pairingServer(t)
	rightOf := func(token string) int {
		var allowed int
		_ = server.db.QueryRow(`SELECT remote_admin FROM federation_tokens WHERE token_hash = ?`, hashToken(token)).Scan(&allowed)
		return allowed
	}
	_, link := createInvitation(t, server, inviter, `{"kind":"federation","label":"Tablette","remote_admin":true}`)
	redeemed, err := server.RedeemInvitation(link.Code, InvitationFederation, "", "a", "", "")
	if err != nil || rightOf(redeemed.Token) != 1 {
		t.Fatalf("invitation avec l'administration : %v, droit %d", err, rightOf(redeemed.Token))
	}
	_, plain := createInvitation(t, server, inviter, `{"kind":"federation","label":"Télé"}`)
	if redeemed, _ := server.RedeemInvitation(plain.Code, InvitationFederation, "", "a", "", ""); rightOf(redeemed.Token) != 0 {
		t.Fatal("une invitation sans l'administration la donne")
	}
	server.openMode(PairingScopeServer, inviter)
	code := newCode(t, server, inviter, `{"kind":"federation","remote_admin":true}`)
	if redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "Gamebox", "a", "", ""); err != nil || rightOf(redeemed.Token) != 1 {
		t.Fatalf("code d'appairage avec l'administration : %v", err)
	}
	federated := inviter
	federated.Federated = true
	if code, _ := createInvitation(t, server, federated, `{"kind":"federation","label":"x","remote_admin":true}`); code != http.StatusForbidden {
		t.Fatalf("depuis une session venue d'ailleurs : %d, attendu 403", code)
	}
}

// « PEUT ME RELAYER » CHOISI À LA CRÉATION (chantier 83 ; le porteur, 2026-11-26) suit l'invitation et le code d'appairage
// comme l'administration ; coupé, l'accès naît sans. Jamais accordé depuis une session venue d'ailleurs.
func TestRelayTravelsWithInvitationAndPairingCode(t *testing.T) {
	server, _ := pairingServer(t)
	relayOf := func(token string) int {
		var allowed int
		_ = server.db.QueryRow(`SELECT relay_allowed FROM federation_tokens WHERE token_hash = ?`, hashToken(token)).Scan(&allowed)
		return allowed
	}
	_, link := createInvitation(t, server, inviter, `{"kind":"federation","label":"Tablette","relay_allowed":true}`)
	redeemed, err := server.RedeemInvitation(link.Code, InvitationFederation, "", "a", "", "")
	if err != nil || relayOf(redeemed.Token) != 1 {
		t.Fatalf("invitation avec le relais : %v, droit %d", err, relayOf(redeemed.Token))
	}
	_, plain := createInvitation(t, server, inviter, `{"kind":"federation","label":"Télé"}`)
	if redeemed, _ := server.RedeemInvitation(plain.Code, InvitationFederation, "", "a", "", ""); relayOf(redeemed.Token) != 0 {
		t.Fatal("une invitation sans le relais le donne")
	}
	server.openMode(PairingScopeServer, inviter)
	code := newCode(t, server, inviter, `{"kind":"federation","relay_allowed":true}`)
	if redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "Gamebox", "a", "", ""); err != nil || relayOf(redeemed.Token) != 1 {
		t.Fatalf("code d'appairage avec le relais : %v", err)
	}
	federated := inviter
	federated.Federated = true
	if code, _ := createInvitation(t, server, federated, `{"kind":"federation","label":"x","relay_allowed":true}`); code != http.StatusForbidden {
		t.Fatalf("depuis une session venue d'ailleurs : %d, attendu 403", code)
	}
}

// LE NOM DE CE QUE FAIT NAÎTRE UN CODE (chantier 106) : celui de qui l'échange, sinon son adresse.
func TestPairedNameIsTheRedeemersName(t *testing.T) {
	if name := pairedName("  Salon ", "192.168.1.20"); name != "Salon" {
		t.Fatalf("le nom : %q", name)
	}
	if name := pairedName("", "192.168.1.20"); name != "192.168.1.20" {
		t.Fatalf("sans nom : %q", name)
	}
}
