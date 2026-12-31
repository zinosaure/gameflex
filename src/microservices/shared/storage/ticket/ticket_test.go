package ticket

import (
	"testing"
	"time"
)

// UN TÉLÉCHARGEMENT COUPÉ SE REPREND AVEC LE MÊME TICKET (issue #185), pendant un jour, et n'expire pas tant qu'il descend.
func TestUnTicketVautLeTempsDeSonTelechargement(t *testing.T) {
	now := time.Now()
	store := Store{now: func() time.Time { return now }}
	nonce, err := store.Mint("nes", "abc-123")
	if err != nil {
		t.Fatal(err)
	}
	use := func(moment string) func() {
		t.Helper()
		console, ref, done, ok := store.Use(nonce)
		if !ok || console != "nes" || ref != "abc-123" {
			t.Fatalf("%s = (%q, %q, %v)", moment, console, ref, ok)
		}

		return done
	}
	first := use("le premier usage")
	now = now.Add(48 * time.Hour)
	second := use("une reprise pendant qu'il descend encore, deux jours après")
	first()
	second()
	now = now.Add(ResumeTTL)
	use("une reprise, un jour après la coupure")()
	now = now.Add(ResumeTTL + time.Second)
	if _, _, _, ok := store.Use(nonce); ok {
		t.Error("un ticket oublié plus d'un jour a été accepté")
	}
}

// Un ticket inconnu, vide ou presque bon : le même refus, sans distinction.
func TestUnTicketInconnuEstRefuse(t *testing.T) {
	var store Store
	for _, nonce := range []string{"un-ticket-qui-n-existe-pas", "", "AAAA"} {
		if _, _, _, ok := store.Use(nonce); ok {
			t.Errorf("%q accepté", nonce)
		}
	}
}

// UN TICKET JAMAIS SERVI NE VAUT QU'UNE MINUTE ; expiré, il ne reste pas en mémoire, présenté ou non.
func TestUnTicketExpireNeSertPlus(t *testing.T) {
	now := time.Now()
	store := Store{now: func() time.Time { return now }}
	presented, _ := store.Mint("ps1", "def-456")
	forgotten, _ := store.Mint("ps1", "ghi-789")
	now = now.Add(DefaultTTL + time.Second)
	if _, _, _, ok := store.Use(presented); ok {
		t.Error("un ticket expiré a été accepté")
	}
	if _, remains := store.byNonce[presented]; remains {
		t.Error("le ticket expiré est resté en mémoire")
	}
	if _, err := store.Mint("nes", "abc-123"); err != nil {
		t.Fatal(err)
	}
	if _, remains := store.byNonce[forgotten]; remains {
		t.Error("un ticket expiré que personne n'a présenté est resté en mémoire")
	}
}

// Chaque ticket ne rend que SON jeu.
func TestChaqueTicketNeRendQueSonJeu(t *testing.T) {
	var store Store
	first, _ := store.Mint("nes", "mario")
	second, _ := store.Mint("psp", "crisis-core")
	if first == second {
		t.Fatal("deux tickets identiques")
	}
	if console, ref, _, _ := store.Use(second); console != "psp" || ref != "crisis-core" {
		t.Errorf("second = (%q, %q)", console, ref)
	}
	if console, ref, _, _ := store.Use(first); console != "nes" || ref != "mario" {
		t.Errorf("premier = (%q, %q)", console, ref)
	}
}
