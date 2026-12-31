package api

// MON CODE PIN DE FÉDÉRATION (chantier 107, pin.go) : tiré une fois, changé par son propriétaire seul, exigé par les
// seules connexions qui le disent, jugé un essai à la fois, et cinq codes faux de suite font attendre la connexion.

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"gameflex/credential/internal/auth"
)

// pinCall — un gestionnaire du code PIN, au nom de marc ; `federated` : depuis une session ouverte par une connexion.
func pinCall(server *Server, handler func(http.ResponseWriter, *http.Request, auth.Principal), method, body string, federated bool) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	handler(recorder, httptest.NewRequest(method, "/api/v1/auth/me/pin", strings.NewReader(body)),
		auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser, Federated: federated})

	return recorder
}

// wrongPin — un code qui n'est pas celui de marc.
func wrongPin(t *testing.T, server *Server) string {
	t.Helper()
	pin, err := server.accountPin(2)
	if err != nil {
		t.Fatal(err)
	}
	value, _ := strconv.Atoi(pin)

	return fmt.Sprintf("%04d", (value+1)%10_000)
}

// LE CODE SE TIRE UNE FOIS (« par défaut il y a déjà 4 chiffres aléatoire »), se relit et se change par son
// propriétaire — quatre chiffres, rien d'autre —, jamais depuis une session ouverte par une connexion : le kiosque ne
// retire pas ce qui le garde.
func TestMyFederationPinIsDrawnOnceAndChangedByItsOwner(t *testing.T) {
	server, _ := tokenServer(t)
	first := pinCall(server, server.handleMyPin, http.MethodGet, "", false)
	if first.Code != http.StatusOK || !pinForm.MatchString(strings.Split(strings.Split(first.Body.String(), `"pin":"`)[1], `"`)[0]) {
		t.Fatalf("mon code : %d %s", first.Code, first.Body.String())
	}
	if again := pinCall(server, server.handleMyPin, http.MethodGet, "", false); again.Body.String() != first.Body.String() {
		t.Fatalf("relu, il a changé : %s puis %s", first.Body.String(), again.Body.String())
	}
	for _, bad := range []string{"12a4", "123", "12345", ""} {
		if answer := pinCall(server, server.handleSetMyPin, http.MethodPut, `{"pin":"`+bad+`"}`, false); answer.Code != http.StatusBadRequest ||
			!strings.Contains(answer.Body.String(), "pinFourDigits") {
			t.Fatalf("le code %q : %d %s", bad, answer.Code, answer.Body.String())
		}
	}
	if answer := pinCall(server, server.handleSetMyPin, http.MethodPut, `{"pin":"0420"}`, false); answer.Code != http.StatusOK {
		t.Fatalf("le changer : %d %s", answer.Code, answer.Body.String())
	}
	if answer := pinCall(server, server.handleMyPin, http.MethodGet, "", false); !strings.Contains(answer.Body.String(), `"pin":"0420"`) {
		t.Fatalf("après le changement : %s", answer.Body.String())
	}
	if answer := pinCall(server, server.handleMyPin, http.MethodGet, "", true); answer.Code != http.StatusForbidden || strings.Contains(answer.Body.String(), "0420") {
		t.Fatalf("relu depuis le kiosque : %d %s", answer.Code, answer.Body.String())
	}
	if answer := pinCall(server, server.handleSetMyPin, http.MethodPut, `{"pin":"1111"}`, true); answer.Code != http.StatusForbidden {
		t.Fatalf("changé depuis le kiosque : %d", answer.Code)
	}
}

// SEULE UNE CONNEXION QUI LE DIT DEMANDE LE CODE : sans l'exigence, une partie part sans lui ; avec, sans code elle ne
// part pas, avec un faux non plus, avec le bon oui. Une génération inconnue, ou celle d'un autre compte, n'est pas une
// connexion.
func TestOnlyAConnectionThatSaysSoAsksForThePin(t *testing.T) {
	server, _ := tokenServer(t)
	open := newConnection(t, server, 2, "Téléphone")
	guarded, err := server.createAccountToken(2, "Kiosque", true, false)
	if err != nil || !guarded.PinRequired {
		t.Fatalf("la connexion gardée : %+v (%v)", guarded, err)
	}
	pin, _ := server.accountPin(2)
	if err := server.VerifyConnectionPin("marc", open.Token[:8], ""); err != nil {
		t.Fatalf("sans exigence : %v", err)
	}
	for name, want := range map[string]error{"": ErrPinRequired, wrongPin(t, server): ErrPinRefused, "12": ErrPinRefused} {
		if err := server.VerifyConnectionPin("marc", guarded.Token[:8], name); !errors.Is(err, want) {
			t.Fatalf("le code %q : %v, attendu %v", name, err, want)
		}
	}
	if err := server.VerifyConnectionPin("marc", guarded.Token[:8], " "+pin+" "); err != nil {
		t.Fatalf("le bon code : %v", err)
	}
	if err := server.VerifyConnectionPin("marc", "inconnue", pin); !errors.Is(err, ErrNoConnection) {
		t.Fatalf("une génération inconnue : %v", err)
	}
	if err := server.VerifyConnectionPin("admin", guarded.Token[:8], pin); !errors.Is(err, ErrNoConnection) {
		t.Fatalf("la génération d'un autre compte : %v", err)
	}
}

// CINQ CODES FAUX DE SUITE FONT ATTENDRE LA CONNEXION quinze minutes — le bon code compris —, elle seule : une autre
// connexion du compte joue encore. Un bon code remet le compte à zéro ; changer le code lève l'attente, et l'attente
// passée, le bon code repasse.
func TestFiveWrongPinsMakeTheConnectionWait(t *testing.T) {
	server, db := tokenServer(t)
	kiosk, _ := server.createAccountToken(2, "Kiosque", true, false)
	tv, _ := server.createAccountToken(2, "TV du salon", true, false)
	pin, _ := server.accountPin(2)
	wrong := wrongPin(t, server)
	try := func(token accountTokenResponse, code string) error {
		return server.VerifyConnectionPin("marc", token.Token[:8], code)
	}

	for range pinMaxFailures - 1 {
		if err := try(kiosk, wrong); !errors.Is(err, ErrPinRefused) {
			t.Fatalf("un code faux : %v", err)
		}
	}
	if err := try(kiosk, pin); err != nil {
		t.Fatalf("le bon code après quatre faux : %v", err)
	}
	for range pinMaxFailures - 1 {
		if err := try(kiosk, wrong); !errors.Is(err, ErrPinRefused) {
			t.Fatalf("le compte n'est pas revenu à zéro : %v", err)
		}
	}
	var blocked PinBlockedError
	if err := try(kiosk, wrong); !errors.As(err, &blocked) || time.Until(blocked.Until) < pinWait-time.Minute || time.Until(blocked.Until) > pinWait {
		t.Fatalf("le cinquième code faux : %v", err)
	}
	if err := try(kiosk, pin); !errors.As(err, &blocked) {
		t.Fatalf("le bon code pendant l'attente : %v", err)
	}
	if err := try(tv, pin); err != nil {
		t.Fatalf("l'autre connexion : %v", err)
	}
	// Sa page le dit.
	if state, err := server.accountToken(2, kiosk.ID, true); err != nil || state.PinBlockedUntil == nil {
		t.Fatalf("la page de la connexion : %+v (%v)", state, err)
	}

	// L'attente passée, le bon code repasse.
	if _, err := db.Exec(`UPDATE account_tokens SET pin_blocked_until = ? WHERE id = ?`, time.Now().Add(-time.Second).UTC().Format(time.RFC3339), kiosk.ID); err != nil {
		t.Fatal(err)
	}
	if err := try(kiosk, pin); err != nil {
		t.Fatalf("après l'attente : %v", err)
	}
	if state, _ := server.accountToken(2, kiosk.ID, true); state.PinBlockedUntil != nil {
		t.Fatalf("une attente passée se montre encore : %+v", state.PinBlockedUntil)
	}

	// Changer le code lève l'attente.
	for range pinMaxFailures {
		_ = try(kiosk, wrong)
	}
	if answer := pinCall(server, server.handleSetMyPin, http.MethodPut, `{"pin":"`+wrong+`"}`, false); answer.Code != http.StatusOK {
		t.Fatalf("changer le code : %d", answer.Code)
	}
	if err := try(kiosk, wrong); err != nil {
		t.Fatalf("le nouveau code, après le changement : %v", err)
	}
}

// LE KERNEL FAIT JUGER LE CODE PAR SA ROUTE INTERNE (POST /internal/federation/pin), et repasse le verdict à la page :
// 204, 403 pinRequired, 403 pinRefused, 429 pinBlocked avec Retry-After, 401 pour une connexion partie.
func TestThePinIsJudgedByTheInternalRoute(t *testing.T) {
	server, _ := tokenServer(t)
	kiosk, _ := server.createAccountToken(2, "Kiosque", true, false)
	pin, _ := server.accountPin(2)
	verify := func(secret, generation, code string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/internal/federation/pin",
			strings.NewReader(`{"username":"marc","generation":"`+generation+`","pin":"`+code+`"}`))
		if secret != "" {
			request.Header.Set("X-Internal-Secret", secret)
		}
		server.handleVerifyPin(recorder, request)

		return recorder
	}

	if answer := verify("", kiosk.Token[:8], pin); answer.Code != http.StatusUnauthorized {
		t.Fatalf("sans le secret : %d", answer.Code)
	}
	if answer := verify(testInternalSecret, kiosk.Token[:8], pin); answer.Code != http.StatusNoContent {
		t.Fatalf("le bon code : %d %s", answer.Code, answer.Body.String())
	}
	if answer := verify(testInternalSecret, kiosk.Token[:8], ""); answer.Code != http.StatusForbidden || !strings.Contains(answer.Body.String(), "pinRequired") {
		t.Fatalf("sans code : %d %s", answer.Code, answer.Body.String())
	}
	if answer := verify(testInternalSecret, "partie00", pin); answer.Code != http.StatusUnauthorized {
		t.Fatalf("une connexion partie : %d %s", answer.Code, answer.Body.String())
	}
	wrong := wrongPin(t, server)
	for range pinMaxFailures - 1 {
		if answer := verify(testInternalSecret, kiosk.Token[:8], wrong); answer.Code != http.StatusForbidden || !strings.Contains(answer.Body.String(), "pinRefused") {
			t.Fatalf("un code faux : %d %s", answer.Code, answer.Body.String())
		}
	}
	answer := verify(testInternalSecret, kiosk.Token[:8], wrong)
	if wait, _ := strconv.Atoi(answer.Header().Get("Retry-After")); answer.Code != http.StatusTooManyRequests || !strings.Contains(answer.Body.String(), "pinBlocked") ||
		wait < int(pinWait.Seconds())-60 {
		t.Fatalf("le cinquième : %d %s (Retry-After %q)", answer.Code, answer.Body.String(), answer.Header().Get("Retry-After"))
	}
}

// L'EXIGENCE SE CHANGE SUR LA PAGE DE LA CONNEXION, par son propriétaire (« dans Mes fédérations ») ; le kernel le sait
// tout de suite (la trame des comptes) ; une session ouverte par une connexion ne la retire pas.
func TestTheConnectionPinSwitch(t *testing.T) {
	server, _ := tokenServer(t)
	kiosk, _ := server.createAccountToken(2, "Kiosque", true, false)
	if answer := connectionCall(server, server.handleUpdateMyAccountToken, 2, kiosk.ID, `{"pin_required":false}`); answer.Code != http.StatusOK ||
		!strings.Contains(answer.Body.String(), `"pin_required":false`) {
		t.Fatalf("la retirer : %d %s", answer.Code, answer.Body.String())
	}
	if err := server.VerifyConnectionPin("marc", kiosk.Token[:8], ""); err != nil {
		t.Fatalf("sans l'exigence : %v", err)
	}
	if answer := connectionCall(server, server.handleUpdateMyAccountToken, 2, kiosk.ID, `{"pin_required":true}`); answer.Code != http.StatusOK ||
		!strings.Contains(answer.Body.String(), `"pin_required":true`) {
		t.Fatalf("la remettre : %d %s", answer.Code, answer.Body.String())
	}
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/", strings.NewReader(`{"pin_required":false}`))
	request.SetPathValue("id", strconv.FormatInt(kiosk.ID, 10))
	server.handleUpdateMyAccountToken(recorder, request, auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser, Federated: true})
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("retirée depuis le kiosque : %d %s", recorder.Code, recorder.Body.String())
	}
	if err := server.VerifyConnectionPin("marc", kiosk.Token[:8], ""); !errors.Is(err, ErrPinRequired) {
		t.Fatalf("après le refus : %v", err)
	}
}

// L'EXIGENCE SE RELIT : `/auth/me` d'une session ouverte par une connexion dit si elle exige le code À L'INSTANT — la
// session, elle, le disait à son ouverture. Ni une session ordinaire, ni celle d'une autre connexion ne le disent.
func TestTheSessionReadsItsConnectionPinNow(t *testing.T) {
	server, _ := tokenServer(t)
	kiosk, _ := server.createAccountToken(2, "Kiosque", true, false)
	me := func(principal auth.Principal) string {
		recorder := httptest.NewRecorder()
		server.handleMe(recorder, httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil), principal)
		if recorder.Code != http.StatusOK {
			t.Fatalf("/auth/me : %d %s", recorder.Code, recorder.Body.String())
		}

		return recorder.Body.String()
	}
	federated := auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser, Federated: true, Connection: kiosk.ID}
	if body := me(federated); !strings.Contains(body, `"pin_required":true`) {
		t.Fatalf("exigée : %s", body)
	}
	if answer := connectionCall(server, server.handleUpdateMyAccountToken, 2, kiosk.ID, `{"pin_required":false}`); answer.Code != http.StatusOK {
		t.Fatalf("la couper : %d %s", answer.Code, answer.Body.String())
	}
	if body := me(federated); !strings.Contains(body, `"pin_required":false`) {
		t.Fatalf("coupée depuis : %s", body)
	}
	if body := me(auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser}); strings.Contains(body, "pin_required") {
		t.Fatalf("une session ordinaire : %s", body)
	}
	other, _ := server.createAccountToken(1, "Ailleurs", true, false)
	if body := me(auth.Principal{ID: 2, Username: "marc", RoleLevel: auth.RoleUser, Federated: true, Connection: other.ID}); strings.Contains(body, "pin_required") {
		t.Fatalf("la connexion d'un autre compte : %s", body)
	}
}
