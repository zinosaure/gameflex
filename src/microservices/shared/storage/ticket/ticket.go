// Package ticket — le téléchargement par ticket, pour que le NAVIGATEUR
// télécharge lui-même un jeu de la bibliothèque.
//
// LE PROBLÈME. Toute route qui lit un jeu exige un compte, et un lien
// (`<a download>`, une navigation) ne peut PAS porter d'en-tête
// Authorization. La page téléchargeait donc elle-même, en mémoire, puis
// remettait un blob au navigateur — qui perdait sa barre de progression, sa
// reprise après coupure, son dossier Téléchargements, et un jeu de plusieurs
// gigaoctets ne tenait pas en mémoire.
//
// UN TICKET, ET NON UNE SIGNATURE. Un HMAC sur (console, référence,
// expiration) reste rejouable jusqu'à son expiration sans que l'hôte en garde
// trace ; un ticket ALÉATOIRE est tenu par l'hôte, qui l'oublie quand il veut.
//
// IL VAUT LE TEMPS DE SON TÉLÉCHARGEMENT (le porteur, 2026-12-30, issue #185) :
// une minute pour le commencer, puis tant qu'il descend, et un jour après la
// dernière coupure. Un navigateur coupé redemande la suite à la même adresse ;
// le ticket ne servait qu'une fois, et un jeu de 40 Go coupé à la fin repartait
// de rien.
//
// CE QU'UN TICKET N'EST PAS : un jeton de session. Il ne porte aucune identité
// et ne vaut que pour UN jeu nommé à l'émission. L'émission est authentifiée,
// la consommation non : c'est tout l'objet.
//
// PARTAGÉ PAR LES DEUX KERNELS (chantier 14, 2026-10-12) : le serveur l'avait
// seul, et le téléphone n'avait pas de téléchargement par le navigateur.
package ticket

import (
	"crypto/rand"
	"encoding/base64"
	"sync"
	"time"
)

// DefaultTTL — une minute, le temps qui sépare le clic de la première requête du
// navigateur. Assez long pour un aller-retour et un onglet lent, assez court
// pour qu'un lien copié par-dessus l'épaule ne serve à rien.
const DefaultTTL = time.Minute

// ResumeTTL — un jour pour reprendre un téléchargement coupé : l'ordinateur
// refermé le soir se rouvre le lendemain. La fin d'une réponse ne dit pas si le
// navigateur a tout reçu (un frontal peut en tenir un gigaoctet d'avance) : un
// téléchargement entier garde donc le même délai.
const ResumeTTL = 24 * time.Hour

type ticket struct {
	consoleID string
	ref       string
	// running — les réponses en cours : un ticket n'expire pas pendant qu'il sert.
	running   int
	expiresAt time.Time
}

func (held *ticket) expired(now time.Time) bool {
	return held.running == 0 && now.After(held.expiresAt)
}

// Store — les tickets en cours. Le zéro est prêt à servir.
type Store struct {
	mu      sync.Mutex
	byNonce map[string]*ticket
	// TTL — zéro : DefaultTTL.
	TTL time.Duration
	// now — l'horloge, remplacée dans les tests.
	now func() time.Time
}

func (store *Store) clock() time.Time {
	if store.now != nil {
		return store.now()
	}

	return time.Now()
}

// Mint — un ticket neuf pour ce jeu. 32 octets de crypto/rand : un ticket
// devinable ne vaudrait rien.
func (store *Store) Mint(consoleID, ref string) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	nonce := base64.RawURLEncoding.EncodeToString(raw)

	store.mu.Lock()
	defer store.mu.Unlock()

	// BALAYAGE À L'ÉMISSION, plutôt qu'une tâche de fond : les tickets sont
	// rares et minuscules.
	now := store.clock()
	if store.byNonce == nil {
		store.byNonce = map[string]*ticket{}
	}
	for key, existing := range store.byNonce {
		if existing.expired(now) {
			delete(store.byNonce, key)
		}
	}
	ttl := store.TTL
	if ttl <= 0 {
		ttl = DefaultTTL
	}
	store.byNonce[nonce] = &ticket{consoleID: consoleID, ref: ref, expiresAt: now.Add(ttl)}

	return nonce, nil
}

// Use — UN TÉLÉCHARGEMENT COMMENCE, OU REPREND : son jeu, et `done`, à appeler
// une fois la réponse finie, coupée ou non. Faux pour un ticket inconnu ou
// expiré, sans dire lequel des deux.
func (store *Store) Use(nonce string) (consoleID, ref string, done func(), ok bool) {
	store.mu.Lock()
	defer store.mu.Unlock()

	held, known := store.byNonce[nonce]
	if !known {
		return "", "", nil, false
	}
	if held.expired(store.clock()) {
		delete(store.byNonce, nonce)

		return "", "", nil, false
	}
	held.running++

	return held.consoleID, held.ref, func() {
		store.mu.Lock()
		defer store.mu.Unlock()
		held.running--
		held.expiresAt = store.clock().Add(ResumeTTL)
	}, true
}
