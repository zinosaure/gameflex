package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"gameflex/federation"
	"gameflex/kernel/internal/config"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// LE RELAIS NE REPASSE QUE LE CATALOGUE (chantier 83) : voir et télécharger ; jamais une partie, une console Remote
// Play, l'identité, ni la recherche par les comptes des fournisseurs de l'origine.
func TestOnlyTheCatalogIsRelayed(t *testing.T) {
	for path, want := range map[string]bool{
		"/listing": true, "/listing/updated": true, "/roms/nes/abc": true, "/bios/ps1/scph1001.bin": true,
		"/metadata/nes/abc/images/cover": true, "/patches/ps4/CUSA00001": true,
		"/sessions": false, "/remoteplay/devices": false, "/identity": false, "/relay/3/listing": false,
		"/metadata/nes/providers/igdb": false, "/roms/../../secret": false,
	} {
		if got := remote.Relayable(path); got != want {
			t.Errorf("relayable(%q) = %v, attendu %v", path, got, want)
		}
	}
}

// LE LISTING RELAYÉ : rien à lancer, la portée du catalogue seule, et un seul saut.
func TestARelayedListingOnlyShowsAndDownloads(t *testing.T) {
	origin := listing.New(listing.SelfSource, "Origine")
	origin.Header.Scopes = []string{federation.ScopeCatalog, federation.ScopeMetadataProviders}
	origin.Header.RelayAllowed = true
	origin.Header.Relayed = []listing.RelayedServer{{ID: 9, Name: "Plus loin"}}
	body, _ := json.Marshal(map[string]any{"success": true, "data": origin})

	recorder := httptest.NewRecorder()
	(&Server{}).writeRelayedListing(recorder, "/listing", strings.NewReader(string(body)))
	var envelope struct {
		Data listing.Listing `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	served := envelope.Data
	if served.Header.Name != "Origine" || served.Header.Version == 0 {
		t.Fatalf("le reste de l'en-tête doit passer tel quel : %+v", served.Header)
	}
	if served.Header.RelayAllowed || len(served.Header.Relayed) != 0 {
		t.Fatalf("en-tête relayé : %+v", served.Header)
	}
	if len(served.Header.Scopes) != 1 || served.Header.Scopes[0] != federation.ScopeCatalog {
		t.Fatalf("portées relayées : %v", served.Header.Scopes)
	}
}

// GAMEFLEX FE N'EST JAMAIS RELAYÉ (chantier 107 ; le porteur, 2026-12-23) : le relais ne lit que les jumelages (EX).
// L'entrée d'un compte fédéré — même chez un serveur jumelé, même avec un jeton de connexion rangé pour un membre — n'est
// ni un jumelage, ni un pair direct, ni ce qu'on relaie à un autre.
func TestAFederatedAccountIsNeverRelayed(t *testing.T) {
	identity := newFakeIdentity(t, nil, nil)
	identity.registered = []federation.Entry{{ID: 2, Link: "https://ami.example", Token: "jeton-du-jumelage", Hostname: "ami"},
		{ID: 3, Link: "https://ami.example", Account: "marc", Code: "ami-marc", Hostname: "ami"},
		{ID: 4, Link: "https://autre.example", Account: "lea", Token: "un-jeton-qui-n-a-rien-a-faire-la", Hostname: "autre"}}
	identity.members["marc|3"] = "jeton-de-la-connexion-de-marc"
	identity.members["lea|4"] = "jeton-de-la-connexion-de-lea"
	server := &Server{config: config.Config{CredentialURL: identity.URL, InternalSecret: federationTestInternal}}

	twins := func() ([]federation.Entry, error) { return federation.ExchangeServers(server.kiosk()) }
	for name, read := range map[string]func() ([]federation.Entry, error){"jumelages": twins, "pairs directs": server.directServers} {
		entries, err := read()
		if err != nil || len(entries) != 1 || entries[0].ID != 2 || len(entries[0].Accounts) != 0 {
			t.Fatalf("%s : %+v (%v), attendu le seul jumelage", name, entries, err)
		}
	}
	if relayed := federation.RelayedServers(server.copies(), []federation.Entry{identity.registered[1], identity.registered[2]}); len(relayed) != 0 {
		t.Fatalf("relayé depuis des comptes fédérés : %+v", relayed)
	}
}
