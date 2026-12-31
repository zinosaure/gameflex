package remote

import (
	"bytes"
	"encoding/json"
	"errors"
	"image/png"
	"net/http"
	"net/http/httptest"
	"testing"
)

// LE LIEN D'UN COMPTE (chantier 55), ET LUI SEUL, SE DESSINE EN QR : le lien
// d'une ancienne invitation de serveur, ou n'importe quelle adresse, non.
func TestOnlyAMemberLinkIsDrawn(t *testing.T) {
	link := "http://192.168.1.50:11200/join/AbCdEfGhIjKlMnOpQrSt_-"
	if !IsMemberLink(link) || IsMemberLink("https://example.com/join/court") || IsMemberLink("https://example.com/invite/AbCdEfGhIjKlMnOpQrSt_-") {
		t.Fatal("IsMemberLink se trompe")
	}
	encoded, err := InvitationPNG(link, 320)
	if err != nil {
		t.Fatalf("le QR du lien d'un compte : %v", err)
	}
	if _, err := png.Decode(bytes.NewReader(encoded)); err != nil {
		t.Fatalf("le QR n'est pas un PNG : %v", err)
	}
	for _, other := range []string{"https://example.com/pas-une-invitation", "https://example.com/invite/AbCdEfGhIjKlMnOpQrSt_-"} {
		if _, err := InvitationPNG(other, 320); !errors.Is(err, ErrNotInvitation) {
			t.Fatalf("%q dessiné : %v", other, err)
		}
	}
}

// LE CODE D'APPAIRAGE (chantier 60) : six chiffres, espaces retirés ; une adresse
// tapée sans schéma reçoit http:// au réseau local, https:// ailleurs.
func TestPairingCodeAndTypedLink(t *testing.T) {
	for text, want := range map[string]string{"482913": "482913", " 482 913 ": "482913", "000042": "000042"} {
		if code, err := PairingCode(text); err != nil || code != want {
			t.Errorf("%q → %q %v", text, code, err)
		}
	}
	for _, text := range []string{"", "48291", "4829134", "48291a", "AbCdEfGhIjKlMnOpQrSt_-"} {
		if _, err := PairingCode(text); !errors.Is(err, ErrNotPairingCode) {
			t.Errorf("%q accepté (%v)", text, err)
		}
	}

	for text, want := range map[string]string{
		"192.168.1.10:11200":            "http://192.168.1.10:11200",
		"gamebox.local:10200/":          "http://gamebox.local:10200",
		"gamebox:10200":                 "http://gamebox:10200",
		"10.20.0.2:10200":               "http://10.20.0.2:10200",
		"gameflex.example.com":          "https://gameflex.example.com",
		"https://gameflex.example.com/": "https://gameflex.example.com",
		"http://203.0.113.4:10200":      "http://203.0.113.4:10200",
	} {
		if link, err := NormalizeLink(text); err != nil || link != want {
			t.Errorf("%q → %q %v, attendu %q", text, link, err, want)
		}
	}
	if _, err := NormalizeLink("  "); !errors.Is(err, ErrNoLink) {
		t.Errorf("adresse vide : %v", err)
	}
}

// UN SERVEUR HORS DU MODE DÉCOUVERTE RÉPOND 423 : c'est `pairingClosed`, que la
// page traduit ; notre nom part avec le code, et ce que nous sommes en en-tête.
func TestRedeemSaysPairingClosed(t *testing.T) {
	var sent map[string]string
	var kind string
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&sent)
		kind = r.Header.Get("X-GameFlex-Kind")
		Announce(w.Header())
		w.WriteHeader(http.StatusLocked)
	}))
	defer peer.Close()
	distant, _ := New(peer.URL, "")
	_, err := distant.Redeem("482913", InvitationFederation, "", Caller{Name: "Gamebox", Kind: "server"},
		Twin{Link: "https://gamebox.example", Token: "notre-moitie"})
	if !errors.Is(err, ErrPairingClosed) || sent["from"] != "Gamebox" || sent["code"] != "482913" || kind != "server" ||
		sent["link"] != "https://gamebox.example" || sent["token"] != "notre-moitie" {
		t.Fatalf("%v, envoyé %v", err, sent)
	}
	if status, code, ok := RefusalCode(err); !ok || code != "pairingClosed" || status != http.StatusBadRequest {
		t.Fatalf("RefusalCode : %d %q %v", status, code, ok)
	}
	if _, code, _ := RefusalCode(ErrNotPairingCode); code != "notPairingCode" {
		t.Fatalf("RefusalCode d'un code mal formé : %q", code)
	}
}

// UN SERVEUR QUI ATTEND L'AUTRE SORTE DE CODE répond 423 aussi, avec `pairingOtherKind` : la page dit alors laquelle
// ouvrir là-bas (`#159`).
func TestRedeemSaysPairingOtherKind(t *testing.T) {
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		Announce(w.Header())
		w.WriteHeader(http.StatusLocked)
		_, _ = w.Write([]byte(`{"success":false,"errorCode":"pairingOtherKind","errorMessage":"discovery mode is off for this kind of code"}`))
	}))
	defer peer.Close()
	distant, _ := New(peer.URL, "")
	_, err := distant.Redeem("482913", InvitationAccount, "marc", Caller{Name: "Gamebox"}, Twin{})
	if !errors.Is(err, ErrPairingOtherKind) {
		t.Fatalf("%v", err)
	}
	if status, code, ok := RefusalCode(err); !ok || code != "pairingOtherKind" || status != http.StatusBadRequest {
		t.Fatalf("RefusalCode : %d %q %v", status, code, ok)
	}
}

// UN SERVEUR QUI ATTENDAIT NOTRE MOITIÉ (chantier 107) le dit par `twinRequired` : la page le traduit. Un autre refus en
// 400 reste une réponse inattendue.
func TestRedeemSaysTwinRequired(t *testing.T) {
	answer := `{"success":false,"errorCode":"twinRequired"}`
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		Announce(w.Header())
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(answer))
	}))
	defer peer.Close()
	distant, _ := New(peer.URL, "")
	_, err := distant.Redeem("482913", InvitationFederation, "", Caller{Name: "Gamebox", Kind: "server"}, Twin{})
	if status, code, ok := RefusalCode(err); !errors.Is(err, ErrTwinRequired) || !ok || code != "twinRequired" || status != http.StatusBadRequest {
		t.Fatalf("%v → %d %q %v", err, status, code, ok)
	}
	answer = `{"success":false,"errorCode":"bad_request"}`
	if _, err := distant.Redeem("482913", InvitationFederation, "", Caller{Name: "Gamebox", Kind: "server"}, Twin{}); err == nil || errors.Is(err, ErrTwinRequired) {
		t.Fatalf("un autre refus : %v", err)
	}
}

// UN PAIR D'UNE AUTRE VERSION N'EN EST PAS UN (chantier 107 ; le porteur, 2026-12-24 : pas de rétro compatibilité) :
// notre requête annonce notre version ; un serveur qui n'annonce pas la sienne est à mettre à jour, et un serveur plus
// récent dit que c'est nous — l'un comme l'autre sans avoir vu le code. La page dit lequel par son code.
func TestRedeemRefusesAPeerOfAnotherVersion(t *testing.T) {
	var announced, version string
	var consumed int
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		announced = r.Header.Get(ProtocolHeader)
		if version != "" {
			w.Header().Set(ProtocolHeader, version)
		}
		if r.URL.Path == "/api/v1/federation/identity" {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		consumed++
		_ = json.NewEncoder(w).Encode(map[string]any{"data": Redeemed{Kind: InvitationFederation, Token: "jeton"}})
	}))
	defer peer.Close()
	distant, _ := New(peer.URL, "")
	redeem := func() error {
		_, err := distant.Redeem("482913", InvitationFederation, "", Caller{Name: "Gamebox", Kind: "server"}, Twin{})

		return err
	}

	err := redeem()
	if status, code, ok := RefusalCode(err); !errors.Is(err, ErrPeerOutdated) || !ok || code != "peerOutdated" || status != http.StatusConflict {
		t.Fatalf("un pair sans version : %v → %d %q %v", err, status, code, ok)
	}
	if announced != "1" {
		t.Fatalf("notre version annoncée = %q", announced)
	}
	version = "2"
	if err := redeem(); !errors.Is(err, ErrSelfOutdated) {
		t.Fatalf("un pair plus récent : %v", err)
	}
	// Un pair d'une autre version ne voit jamais le code : il l'aurait consommé, et gardé un jumelage que nous refusons.
	if consumed != 0 {
		t.Fatalf("le code confié %d fois à un pair d'une autre version", consumed)
	}
	if _, code, _ := RefusalCode(ErrSelfOutdated); code != "selfOutdated" {
		t.Fatalf("RefusalCode d'un GameFlex en retard : %q", code)
	}
	version = "1"
	if err := redeem(); err != nil || consumed != 1 {
		t.Fatalf("un pair de notre version : %v, code confié %d fois", err, consumed)
	}
}

// LE RETRAIT D'UN JUMELAGE, DIT À L'AUTRE (chantier 107) : un DELETE de /api/v1/federation/twin avec le jeton qu'il nous
// avait délivré ; son refus n'est pas une erreur, son silence si.
func TestUntwinTellsTheOtherServer(t *testing.T) {
	var method, path, bearer string
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		method, path, bearer = r.Method, r.URL.Path, r.Header.Get("Authorization")
		w.WriteHeader(http.StatusNotFound)
	}))
	distant, _ := New(peer.URL, "jeton-qu-il-nous-a-delivre")
	if err := distant.Untwin(); err != nil || method != http.MethodDelete || path != "/api/v1/federation/twin" || bearer != "Bearer jeton-qu-il-nous-a-delivre" {
		t.Fatalf("%v : %s %s %q", err, method, path, bearer)
	}
	peer.Close()
	if err := distant.Untwin(); err == nil {
		t.Fatal("un serveur éteint : aucune erreur")
	}
}
