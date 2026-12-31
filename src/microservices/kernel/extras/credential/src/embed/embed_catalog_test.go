package embed

// LES ACCÈS DÉLIVRÉS PAR LE TÉLÉPHONE (`#756`) : `/api/v1/catalog-tokens` y est celui du serveur, et VerifyFederationToken
// dit le nom et les portées d'un jeton émis ici, jusqu'à sa révocation ; un jeton inconnu ou vide est refusé. Un accès
// ne se crée plus à la main (chantier 107) : celui d'un appareil naît de l'échange d'un code d'appairage.

import (
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strconv"
	"testing"
)

func TestThePhoneIssuesAndRevokesCatalogTokens(t *testing.T) {
	service, err := New(Options{
		DBPath: filepath.Join(t.TempDir(), "identity.db"), JWTSecret: "secret-de-test", RootPassword: "mot-de-passe-du-porteur",
	})
	if err != nil {
		t.Fatal(err)
	}
	admin := administrator(t, service)

	created := call(t, service, http.MethodPost, "/api/v1/token-invitations/pairing/codes", admin, map[string]any{
		"kind": "federation", "scopes": []string{"metadata-providers"},
	})
	var code struct {
		Item struct {
			Code string `json:"code"`
		} `json:"item"`
	}
	_ = json.Unmarshal(created.Body.Bytes(), &code)
	if created.Code != http.StatusCreated {
		t.Fatalf("le code : %d %s", created.Code, created.Body.String())
	}
	redeemed, err := service.RedeemInvitation(code.Item.Code, "federation", "", "Ami", "192.0.2.11", "client", "", Twin{})
	if err != nil {
		t.Fatal(err)
	}
	if verified, err := service.VerifyFederationToken(redeemed.Token); err != nil || verified.Label != "Ami" || verified.Scopes != "catalog,metadata-providers" {
		t.Fatalf("vérification : %+v %v", verified, err)
	}
	listed := call(t, service, http.MethodGet, "/api/v1/catalog-tokens", admin, nil)
	var envelope struct {
		Items []struct {
			ID int64 `json:"id"`
		} `json:"items"`
	}
	if _ = json.Unmarshal(listed.Body.Bytes(), &envelope); len(envelope.Items) != 1 {
		t.Fatalf("la liste des accès : %s", listed.Body.String())
	}
	for _, refused := range []string{"", "pas-un-jeton"} {
		if _, err := service.VerifyFederationToken(refused); !errors.Is(err, ErrCatalogTokenRefused) {
			t.Fatalf("le jeton %q : %v, attendu ErrCatalogTokenRefused", refused, err)
		}
	}

	revoked := call(t, service, http.MethodDelete, "/api/v1/catalog-tokens/"+strconv.FormatInt(envelope.Items[0].ID, 10), admin, nil)
	if revoked.Code != http.StatusOK && revoked.Code != http.StatusNoContent {
		t.Fatalf("révocation : %d %s", revoked.Code, revoked.Body.String())
	}
	if _, err := service.VerifyFederationToken(redeemed.Token); !errors.Is(err, ErrCatalogTokenRefused) {
		t.Fatalf("un jeton révoqué : %v", err)
	}
}
