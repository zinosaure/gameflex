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
	if recorder := as(server.handleCreatePairingCode, federated, `{"kind":"account"}`, ""); recorder.Code != http.StatusForbidden {
		t.Fatalf("une session ouverte par jeton crée un code : %d", recorder.Code)
	}
	if frame := frameOf(t, server); frame.Server != nil || len(frame.Accounts) != 0 {
		t.Fatalf("un refus a ouvert un mode : %+v", frame)
	}

	code := newCode(t, server, invitee, `{"kind":"account"}`)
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
	code := newCode(t, server, invitee, `{"kind":"account"}`)
	clock.Advance(5 * time.Minute)
	frame := frameOf(t, server)
	if len(frame.Accounts) != 0 || len(frame.Codes) != 0 || endedReason(frame, code.ID) != pairingExpired {
		t.Fatalf("à cinq minutes : %+v", frame)
	}
	if _, err := server.RedeemInvitation(code.Code, InvitationAccount, "", "Gamebox", "a", "", "", Twin{}); err == nil {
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
	if _, err := server.RedeemInvitation(used.Code, InvitationFederation, "", "Gamebox", "a", "", "", Twin{}); err != nil {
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
	if _, err := server.RedeemInvitation(cancelled.Code, InvitationFederation, "", "Gamebox", "a", "", "", Twin{}); !errors.Is(err, ErrPairingClosed) {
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

// LE MODE D'UNE SORTE N'OUVRE PAS L'AUTRE : un code de compte ne s'échange pas comme un code d'accès, ni l'inverse.
// LE REFUS DIT QUE C'EST L'AUTRE SORTE QUI ATTEND (`#159` ; le porteur, 2026-12-11, un code de « Fédérer mon compte »
// tapé dans « Rejoindre un serveur » : « Ce serveur n'est pas en mode appairage ») — sans rien compter.
func TestPairingCodesNeedTheModeOfTheirKind(t *testing.T) {
	server, _ := pairingServer(t)
	code := newCode(t, server, invitee, `{"kind":"account"}`)
	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Gamebox", "a", "", "", Twin{}); !errors.Is(err, ErrPairingOtherKind) {
		t.Fatalf("le mode compte ouvre les codes d'accès : %v", err)
	}
	if failures := server.pairing.failures[InvitationFederation]; failures != 0 {
		t.Fatalf("le refus a compté %d essais faux", failures)
	}

	other, _ := pairingServer(t)
	access := newCode(t, other, inviter, `{"kind":"federation"}`)
	if _, err := other.RedeemInvitation(access.Code, InvitationAccount, "marc", "Téléphone", "a", "", "", Twin{}); !errors.Is(err, ErrPairingOtherKind) {
		t.Fatalf("le mode serveur ouvre les codes de compte : %v", err)
	}
}

// UN CODE SERT UNE FOIS : l'accès sous son nom et ses portées, `ended` dit à qui, puis plus rien. Ici, celui d'un
// appareil (un client de la fédération), qui n'apporte pas de jumelage.
func TestPairingCodeIsRedeemedOnce(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeServer, inviter)
	code := newCode(t, server, inviter, `{"kind":"federation","scopes":["catalog","metadata-providers"]}`)

	// SANS NOM (chantier 106) : l'accès prend celui du serveur qui échange.
	redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Gamebox", "192.168.1.20", "client", "", Twin{})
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
	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Gamebox", "192.168.1.20", "", "", Twin{}); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("second échange : %v", err)
	}
}

// LE CODE D'UN COMPTE FAIT NAÎTRE UNE CONNEXION ; UN SECOND CODE DU MÊME AUTEUR
// TUE LE PREMIER ; L'AUTEUR L'ANNULE.
func TestAccountPairingCode(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeAccount, invitee)
	first := newCode(t, server, invitee, `{"kind":"account"}`)
	second := newCode(t, server, invitee, `{"kind":"account"}`)
	if reason := endedReason(frameOf(t, server), first.ID); reason != pairingCancelled {
		t.Fatalf("le premier code : %q", reason)
	}
	if _, err := server.RedeemInvitation(first.Code, InvitationAccount, "", "Gamebox", "a", "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) && first.Code != second.Code {
		t.Fatalf("le premier code vaut encore : %v", err)
	}

	// SANS LE NOM DU COMPTE, OU AVEC UN AUTRE (chantier 107) : un essai faux, et le code vaut encore.
	for _, name := range []string{"", "admin"} {
		if _, err := server.RedeemInvitation(second.Code, InvitationAccount, name, "Gamebox", "a", "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
			t.Fatalf("le code de marc tapé avec %q : %v, attendu un refus", name, err)
		}
	}
	// L'ÉCHANGE FAIT NAÎTRE LA CONNEXION (chantier 90) : sous le nom de qui l'échange, au compte de l'auteur du code, sans
	// échéance (chantier 107).
	redeemed, err := server.RedeemInvitation(second.Code, InvitationAccount, " Marc ", "Gamebox", "a", "", "", Twin{})
	if err != nil || redeemed.Identity != "marc" || len(redeemed.Token) != 64 {
		t.Fatalf("échange : %+v %v", redeemed, err)
	}
	var label string
	if err := server.db.QueryRow(`SELECT label FROM account_tokens WHERE token = ? AND user_id = 2`, redeemed.Token).Scan(&label); err != nil || label != "Gamebox" {
		t.Fatalf("la connexion née du code : %q (%v)", label, err)
	}
	if answer := sessionCall(server, redeemed.Token); answer.Code != http.StatusOK {
		t.Fatalf("la session de la connexion née du code : %d %s", answer.Code, answer.Body.String())
	}
	third := newCode(t, server, invitee, `{"kind":"account"}`)
	if recorder := as(server.handleCancelPairingCode, thirdMember, "", fmt.Sprint(third.ID)); recorder.Code != http.StatusNotFound {
		t.Fatalf("un autre annule le code : %d", recorder.Code)
	}
	if recorder := as(server.handleCancelPairingCode, invitee, "", fmt.Sprint(third.ID)); recorder.Code != http.StatusNoContent {
		t.Fatalf("l'auteur annule : %d", recorder.Code)
	}
	// Annulé, il a refermé le mode du compte de son auteur.
	if _, err := server.RedeemInvitation(third.Code, InvitationAccount, "", "Gamebox", "a", "", "", Twin{}); !errors.Is(err, ErrPairingClosed) {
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
			_, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Gamebox", fmt.Sprintf("10.0.0.%d", index), "", "", Twin{})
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
	accountCode := newCode(t, server, invitee, `{"kind":"account"}`)
	wrong := wrongCode(code.Code, accountCode.Code)

	for index := range 4 {
		if _, err := server.RedeemInvitation(wrong, InvitationFederation, "", "x", fmt.Sprintf("10.0.1.%d", index), "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
			t.Fatalf("faux %d : %v", index, err)
		}
	}
	server.openMode(PairingScopeServer, inviter)
	if _, err := server.RedeemInvitation(wrong, InvitationFederation, "", "x", "10.0.1.9", "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
		t.Fatalf("cinquième faux : %v", err)
	}

	frame := frameOf(t, server)
	if frame.Server != nil || endedReason(frame, code.ID) != pairingTooManyFailures || len(frame.Accounts) != 1 || len(frame.Codes) != 1 {
		t.Fatalf("après cinq faux : %+v", frame)
	}
	// Le mode compte, lui, attend toujours : le refus le dit (`#159`).
	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "x", "a", "", "", Twin{}); !errors.Is(err, ErrPairingOtherKind) {
		t.Fatalf("le bon code, après : %v", err)
	}

	// Rouvert, son compteur repart de zéro.
	server.openMode(PairingScopeServer, inviter)
	if _, err := server.RedeemInvitation(wrong, InvitationFederation, "", "x", "10.0.2.1", "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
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
	accountCode := newCode(t, server, invitee, `{"kind":"account"}`)

	// La mauvaise sorte : un faux au compteur `account`, le code federation reste.
	if _, err := server.RedeemInvitation(federationCode.Code, InvitationAccount, "", "x", "10.0.3.0", "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
		t.Fatalf("mauvaise sorte : %v", err)
	}
	wrong := wrongCode(federationCode.Code, accountCode.Code)
	for index := range 4 {
		if _, err := server.RedeemInvitation(wrong, InvitationAccount, "", "x", fmt.Sprintf("10.0.3.%d", index+1), "", "", Twin{}); !errors.Is(err, ErrInvitationRefused) {
			t.Fatalf("faux %d : %v", index, err)
		}
	}

	frame := frameOf(t, server)
	if len(frame.Accounts) != 0 || frame.Server == nil || endedReason(frame, accountCode.ID) != pairingTooManyFailures || len(frame.Closed) != 2 {
		t.Fatalf("après cinq faux : %+v", frame)
	}
	if _, err := server.RedeemInvitation(federationCode.Code, InvitationFederation, "", "Gamebox", "a", "", "", Twin{}); err != nil {
		t.Fatalf("le code federation, après : %v", err)
	}
}

// UN CODE DE SIX CHIFFRES HORS DE TOUT MODE EST REFUSÉ SANS RIEN COMPTER, et
// la route interne le dit en 423.
func TestPairingCodeOutsideAnyModeIsLocked(t *testing.T) {
	server, _ := pairingServer(t)
	for range 10 {
		if _, err := server.RedeemInvitation("123456", InvitationAccount, "", "x", "10.0.0.1", "", "", Twin{}); !errors.Is(err, ErrPairingClosed) {
			t.Fatalf("hors mode : %v", err)
		}
	}
	server.openMode(PairingScopeAccount, invitee)
	code := newCode(t, server, invitee, `{"kind":"account"}`)
	if _, err := server.RedeemInvitation(code.Code, InvitationAccount, "marc", "x", "10.0.0.1", "", "", Twin{}); err != nil {
		t.Fatalf("le frein a compté les essais hors mode : %v", err)
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"code":"123456","kind":"federation","from":"x","address":"a"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	server.handleRedeemInvitation(recorder, request)
	if recorder.Code != http.StatusLocked || !strings.Contains(recorder.Body.String(), "pairingClosed") {
		t.Fatalf("route interne : %d %s", recorder.Code, recorder.Body.String())
	}

	// Un mode compte ouvert : le code d'accès est refusé en 423 aussi, mais la route dit que c'est l'autre sorte (`#159`).
	newCode(t, server, invitee, `{"kind":"account"}`)
	recorder = httptest.NewRecorder()
	request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"code":"123456","kind":"federation","from":"x","address":"a"}`))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	server.handleRedeemInvitation(recorder, request)
	if recorder.Code != http.StatusLocked || !strings.Contains(recorder.Body.String(), `"pairingOtherKind"`) {
		t.Fatalf("route interne, l'autre sorte ouverte : %d %s", recorder.Code, recorder.Body.String())
	}
}

// « EXIGER MON CODE PIN DE FÉDÉRATION POUR LANCER LES JEUX » CHOISI À « FÉDÉRER MON COMPTE » (chantier 107 ; le porteur,
// 2026-12-23) suit le code d'appairage jusqu'à la connexion qu'il fait naître ; coupé, elle naît sans. Un accès délivré
// à un serveur (EX) ne le porte pas : il ne fait lancer personne.
func TestThePinRequirementTravelsWithThePairingCode(t *testing.T) {
	server, _ := pairingServer(t)
	requiredOf := func(token string) int {
		required := -1
		_ = server.db.QueryRow(`SELECT pin_required FROM account_tokens WHERE token = ?`, token).Scan(&required)
		return required
	}
	server.openMode(PairingScopeAccount, invitee)
	guarded := newCode(t, server, invitee, `{"kind":"account","pin_required":true}`)
	if redeemed, err := server.RedeemInvitation(guarded.Code, InvitationAccount, "marc", "Kiosque", "a", "", "", Twin{}); err != nil || requiredOf(redeemed.Token) != 1 {
		t.Fatalf("un code qui exige le code PIN : %v", err)
	}
	server.openMode(PairingScopeAccount, invitee)
	plain := newCode(t, server, invitee, `{"kind":"account","pin_required":false}`)
	if redeemed, err := server.RedeemInvitation(plain.Code, InvitationAccount, "marc", "Télé", "b", "", "", Twin{}); err != nil || requiredOf(redeemed.Token) != 0 {
		t.Fatalf("un code sans l'exigence la donne : %v", err)
	}
	var stored int
	federation := newCode(t, server, inviter, `{"kind":"federation","pin_required":true}`)
	if err := server.db.QueryRow(`SELECT pin_required FROM invitations WHERE id = ?`, federation.ID).Scan(&stored); err != nil || stored != 0 {
		t.Fatalf("un code de serveur garde l'exigence : %d (%v)", stored, err)
	}
}

// « PEUT ME RELAYER » CHOISI À LA CRÉATION (chantier 83 ; le porteur, 2026-11-26) suit le code d'appairage jusqu'à
// l'accès qu'il fait naître ; coupé, l'accès naît sans. Jamais accordé depuis une session venue d'ailleurs.
func TestRelayTravelsWithThePairingCode(t *testing.T) {
	server, _ := pairingServer(t)
	relayOf := func(token string) int {
		var allowed int
		_ = server.db.QueryRow(`SELECT relay_allowed FROM federation_tokens WHERE token_hash = ?`, hashToken(token)).Scan(&allowed)
		return allowed
	}
	code := newCode(t, server, inviter, `{"kind":"federation","relay_allowed":true}`)
	if redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Gamebox", "a", "", "", Twin{}); err != nil || relayOf(redeemed.Token) != 1 {
		t.Fatalf("code d'appairage avec le relais : %v", err)
	}
	plain := newCode(t, server, inviter, `{"kind":"federation"}`)
	if redeemed, _ := server.RedeemInvitation(plain.Code, InvitationFederation, "", "Télé", "a", "", "", Twin{}); relayOf(redeemed.Token) != 0 {
		t.Fatal("un code sans le relais le donne")
	}
	federated := inviter
	federated.Federated = true
	if recorder := as(server.handleCreatePairingCode, federated, `{"kind":"federation","relay_allowed":true}`, ""); recorder.Code != http.StatusForbidden {
		t.Fatalf("depuis une session venue d'ailleurs : %d, attendu 403", recorder.Code)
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
