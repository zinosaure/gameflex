package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

// twinCall — une route interne des jumelages, avec son corps et son {id}.
func twinCall(server *Server, handler http.HandlerFunc, method, id, body string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, "/", strings.NewReader(body))
	request.Header.Set("X-Internal-Secret", testInternalSecret)
	request.SetPathValue("id", id)
	handler(recorder, request)

	return recorder
}

// twinsOf — les jumelages de la liste de l'administrateur, chacun avec la moitié que nous lui délivrons.
func twinsOf(t *testing.T, server *Server) []FederationServer {
	t.Helper()
	recorder := adminCall(server, server.handleListFederationServers, http.MethodGet, "", "")
	var envelope struct {
		Items []FederationServer `json:"items"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); recorder.Code != http.StatusOK || err != nil {
		t.Fatalf("la liste des jumelages : %d %s", recorder.Code, recorder.Body.String())
	}

	return envelope.Items
}

// CHEZ CELUI QUI MONTRE LE CODE (chantier 107, GameFlex EX) : un serveur qui l'échange sans sa moitié est refusé, et le
// code reste bon ; avec elle, il est rangé avec le jeton qu'il nous délivre, sous son nom, et reçoit le nôtre, rattaché
// à lui. Refait, le jumelage remplace l'ancien. Un appareil, lui, reçoit un accès sans jumelage.
func TestAServerTwinsBothWaysWithTheCode(t *testing.T) {
	server, _ := pairingServer(t)
	code := newCode(t, server, inviter, `{"kind":"federation","scopes":["metadata-providers"]}`)

	if _, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", "", Twin{}); !errors.Is(err, ErrTwinRequired) {
		t.Fatalf("sans sa moitié : %v, attendu ErrTwinRequired", err)
	}
	twin := Twin{Link: " https://salon.example/ ", Token: "jeton-que-salon-nous-delivre", Self: "Gamebox"}
	redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", "", twin)
	if err != nil || redeemed.Token == "" || redeemed.Identity != "Salon" || redeemed.Scopes != "catalog,metadata-providers" {
		t.Fatalf("le jumelage : %+v %v", redeemed, err)
	}
	if verified, err := server.VerifyFederationToken(redeemed.Token); err != nil || verified.Label != "Salon" {
		t.Fatalf("notre moitié, vérifiée : %+v %v", verified, err)
	}
	twins := twinsOf(t, server)
	if len(twins) != 1 || twins[0].Link != "https://salon.example" || twins[0].Hostname != "Salon" || twins[0].Identity != "Gamebox" ||
		twins[0].Issued == nil || twins[0].Issued.Scopes != "catalog,metadata-providers" || twins[0].Issued.Kind != "server" {
		t.Fatalf("le jumelage rangé : %+v", twins)
	}
	var kept string
	if err := server.db.QueryRow(`SELECT token FROM federation_servers WHERE id = ?`, twins[0].ID).Scan(&kept); err != nil || kept != "jeton-que-salon-nous-delivre" {
		t.Fatalf("sa moitié gardée : %q %v", kept, err)
	}
	// Les accès des appareils ne montrent pas celui d'un jumelage.
	if devices := adminCall(server, server.handleListFederationTokens, http.MethodGet, "", ""); strings.Contains(devices.Body.String(), `"Salon"`) {
		t.Fatalf("un jumelage dans les accès des appareils : %s", devices.Body.String())
	}
	// L'accès d'un jumelage ne se révoque pas seul.
	if recorder := adminCall(server, server.handleRevokeFederationToken, http.MethodDelete, strconv.FormatInt(twins[0].Issued.ID, 10), ""); recorder.Code != http.StatusNotFound {
		t.Fatalf("révoquer la moitié d'un jumelage : %d, attendu 404", recorder.Code)
	}

	// Refait : le même serveur, un nouveau jeton, une seule moitié délivrée ; son nom reste.
	again := newCode(t, server, inviter, `{"kind":"federation"}`)
	renewed, err := server.RedeemInvitation(again.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", "",
		Twin{Link: "https://salon.example", Token: "nouveau-jeton-de-salon"})
	if err != nil {
		t.Fatal(err)
	}
	var halves int
	_ = server.db.QueryRow(`SELECT count(*) FROM federation_tokens WHERE server_id = ?`, twins[0].ID).Scan(&halves)
	if twins = twinsOf(t, server); len(twins) != 1 || halves != 1 {
		t.Fatalf("refait : %+v, %d moitiés délivrées", twins, halves)
	}
	if _, err := server.VerifyFederationToken(redeemed.Token); !errors.Is(err, ErrCatalogTokenRefused) {
		t.Fatalf("l'ancienne moitié vaut encore : %v", err)
	}
	if _, err := server.VerifyFederationToken(renewed.Token); err != nil {
		t.Fatalf("la nouvelle moitié : %v", err)
	}

	// Un appareil : son accès, sans jumelage.
	device := newCode(t, server, inviter, `{"kind":"federation"}`)
	if _, err := server.RedeemInvitation(device.Code, InvitationFederation, "", "Télé", "10.0.0.3", "client", "", twin); err != nil {
		t.Fatal(err)
	}
	if twins = twinsOf(t, server); len(twins) != 1 {
		t.Fatalf("un appareil s'est jumelé : %+v", twins)
	}
}

// CHEZ CELUI QUI TAPE LE CODE : la moitié en attente, puis le jumelage rangé avec le jeton reçu ; un échange refusé
// retire la moitié en attente, et une moitié rattachée ne se retire pas ainsi.
func TestTheJoinerRangesItsTwin(t *testing.T) {
	server, _ := pairingServer(t)
	pending := func() (int64, string) {
		t.Helper()
		recorder := twinCall(server, server.handlePendingTwin, http.MethodPost, "", `{"link":"https://ami.example/"}`)
		var envelope struct {
			Item struct {
				ID    int64  `json:"id"`
				Token string `json:"token"`
			} `json:"item"`
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); recorder.Code != http.StatusCreated || err != nil || envelope.Item.Token == "" {
			t.Fatalf("la moitié en attente : %d %s", recorder.Code, recorder.Body.String())
		}

		return envelope.Item.ID, envelope.Item.Token
	}

	refused, _ := pending()
	if recorder := twinCall(server, server.handleDropPendingTwin, http.MethodDelete, strconv.FormatInt(refused, 10), ""); recorder.Code != http.StatusNoContent {
		t.Fatalf("retirer la moitié en attente : %d", recorder.Code)
	}
	var left int
	if _ = server.db.QueryRow(`SELECT count(*) FROM federation_tokens WHERE id = ?`, refused).Scan(&left); left != 0 {
		t.Fatal("la moitié d'un échange refusé reste")
	}

	id, token := pending()
	if devices := adminCall(server, server.handleListFederationTokens, http.MethodGet, "", ""); strings.Contains(devices.Body.String(), `"id":`+strconv.FormatInt(id, 10)+`,`) {
		t.Fatalf("une moitié en attente parmi les accès des appareils : %s", devices.Body.String())
	}
	completed := twinCall(server, server.handleCompleteTwin, http.MethodPost, "",
		`{"pending":`+strconv.FormatInt(id, 10)+`,"link":"https://ami.example","token":"jeton-que-l-ami-nous-delivre","hostname":"Chez l'ami","identity":"Gamebox"}`)
	if completed.Code != http.StatusCreated {
		t.Fatalf("ranger le jumelage : %d %s", completed.Code, completed.Body.String())
	}
	twins := twinsOf(t, server)
	if len(twins) != 1 || twins[0].Hostname != "Chez l'ami" || twins[0].Issued == nil || twins[0].Issued.ID != id || twins[0].Issued.Label != "Chez l'ami" {
		t.Fatalf("le jumelage rangé : %+v", twins)
	}
	if verified, err := server.VerifyFederationToken(token); err != nil || verified.Label != "Chez l'ami" {
		t.Fatalf("notre moitié : %+v %v", verified, err)
	}
	if recorder := twinCall(server, server.handleDropPendingTwin, http.MethodDelete, strconv.FormatInt(id, 10), ""); recorder.Code != http.StatusNoContent {
		t.Fatalf("retirer une moitié rattachée : %d", recorder.Code)
	}
	if _, err := server.VerifyFederationToken(token); err != nil {
		t.Fatalf("une moitié rattachée retirée comme une moitié en attente : %v", err)
	}
}

// RETIRÉ PAR L'UN, RETIRÉ CHEZ L'AUTRE : l'autre serveur présente le jeton que nous lui avions délivré, et les deux
// moitiés partent ici aussi ; un jeton qui n'est pas celui d'un jumelage n'y fait rien. Le compte FE qu'un membre a chez
// ce même serveur est sa propre entrée : il reste.
func TestTheOtherServerForgetsTheTwin(t *testing.T) {
	server, _ := pairingServer(t)
	code := newCode(t, server, inviter, `{"kind":"federation"}`)
	redeemed, err := server.RedeemInvitation(code.Code, InvitationFederation, "", "Salon", "10.0.0.2", "server", "",
		Twin{Link: "https://salon.example", Token: "jeton-que-salon-nous-delivre"})
	if err != nil {
		t.Fatal(err)
	}
	twinID := twinsOf(t, server)[0].ID
	entry, err := server.AddFederatedAccount("marc", "https://salon.example", "Salon", "marc", FederatedAccess{Token: "jeton-de-marc", Account: "marc"})
	if err != nil || entry.ID == twinID {
		t.Fatalf("le compte FE de Marc chez le même serveur : %+v (%v)", entry, err)
	}

	if recorder := twinCall(server, server.handleForgetTwin, http.MethodPost, "", `{"token":"`+testAccess+`"}`); recorder.Code != http.StatusNotFound {
		t.Fatalf("un jeton qui n'est pas celui d'un jumelage : %d, attendu 404", recorder.Code)
	}
	if recorder := twinCall(server, server.handleForgetTwin, http.MethodPost, "", `{"token":"`+redeemed.Token+`"}`); recorder.Code != http.StatusNoContent {
		t.Fatalf("l'autre retire le jumelage : %d %s", recorder.Code, recorder.Body.String())
	}
	if twins := twinsOf(t, server); len(twins) != 0 {
		t.Fatalf("après le retrait : %+v", twins)
	}
	if _, err := server.VerifyFederationToken(redeemed.Token); !errors.Is(err, ErrCatalogTokenRefused) {
		t.Fatalf("notre moitié vaut encore : %v", err)
	}
	if kept, err := server.FederatedAccountToken("marc", entry.ID); err != nil || kept != "jeton-de-marc" {
		t.Fatalf("la liste FE de Marc : %q %v", kept, err)
	}
	if recorder := twinCall(server, server.handleRemoveTwin, http.MethodDelete, strconv.FormatInt(twinID, 10), ""); recorder.Code != http.StatusNotFound {
		t.Fatalf("retirer un jumelage déjà retiré : %d, attendu 404", recorder.Code)
	}
}
