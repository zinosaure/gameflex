package api

import (
	"errors"
	"fmt"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
)

// atOnce — `count` essais lancés au même instant, chacun avec son numéro ; la fonction rend quand tous ont répondu.
func atOnce(count int, attempt func(index int)) {
	start := make(chan struct{})
	var group sync.WaitGroup
	for index := range count {
		group.Add(1)
		go func() {
			defer group.Done()
			<-start
			attempt(index)
		}()
	}
	close(start)
	group.Wait()
}

// DES CODES D'APPAIRAGE TAPÉS TOUS EN MÊME TEMPS NE PASSENT PAS LE FREIN (chantier 107 ; le porteur, 2026-12-17 : « il
// faut avoir le mécanisme pour éviter les brute force ») : quarante codes faux simultanés, depuis quarante adresses,
// n'en voient que cinq jugés — les autres trouvent le mode fermé —, et le vrai code ne s'échange plus.
func TestSimultaneousWrongPairingCodesStopAtFive(t *testing.T) {
	server, _ := pairingServer(t)
	server.openMode(PairingScopeAccount, invitee)
	code := newCode(t, server, invitee, `{"kind":"account"}`)
	wrong := wrongCode(code.Code)

	var refused, closed atomic.Int32
	atOnce(40, func(index int) {
		_, err := server.RedeemInvitation(wrong, InvitationAccount, "marc", "x", fmt.Sprintf("10.0.4.%d", index), "", "", Twin{})
		switch {
		case errors.Is(err, ErrInvitationRefused):
			refused.Add(1)
		case errors.Is(err, ErrPairingClosed):
			closed.Add(1)
		default:
			t.Errorf("essai %d : %v", index, err)
		}
	})
	if refused.Load() != pairingWrongTries || closed.Load() != 40-pairingWrongTries {
		t.Fatalf("%d codes jugés, %d trouvant le mode fermé : le frein en laisse passer", refused.Load(), closed.Load())
	}
	if _, err := server.RedeemInvitation(code.Code, InvitationAccount, "marc", "x", "10.0.4.99", "", "", Twin{}); !errors.Is(err, ErrPairingClosed) {
		t.Fatalf("le vrai code, après : %v", err)
	}
}

// DES CODES PIN DE FÉDÉRATION TAPÉS TOUS EN MÊME TEMPS PASSENT UN PAR UN (chantier 107) : quarante codes faux
// simultanés pour une connexion n'en voient que cinq jugés — le cinquième ferme la connexion —, les autres trouvent
// l'attente ; et le bon code, ensuite, attend aussi.
func TestSimultaneousWrongPinsStopAtFive(t *testing.T) {
	server, _ := tokenServer(t)
	connection, err := server.createAccountToken(2, "Kiosque", true, false)
	if err != nil {
		t.Fatal(err)
	}
	pin, err := server.accountPin(2)
	if err != nil {
		t.Fatal(err)
	}
	value, _ := strconv.Atoi(pin)
	wrong := fmt.Sprintf("%04d", (value+1)%10_000)

	var refused, blocked atomic.Int32
	atOnce(40, func(index int) {
		err := server.VerifyConnectionPin("marc", connection.Token[:8], wrong)
		var waiting PinBlockedError
		switch {
		case errors.Is(err, ErrPinRefused):
			refused.Add(1)
		case errors.As(err, &waiting):
			blocked.Add(1)
		default:
			t.Errorf("essai %d : %v", index, err)
		}
	})
	if refused.Load() != pinMaxFailures-1 || blocked.Load() != 40-(pinMaxFailures-1) {
		t.Fatalf("%d codes refusés, %d mis en attente : le frein en laisse passer", refused.Load(), blocked.Load())
	}
	var waiting PinBlockedError
	if err := server.VerifyConnectionPin("marc", connection.Token[:8], pin); !errors.As(err, &waiting) {
		t.Fatalf("le bon code pendant l'attente : %v", err)
	}
}
