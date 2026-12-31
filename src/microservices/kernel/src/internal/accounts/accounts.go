// Package accounts — l'état des comptes, tel que le service d'identité le
// pousse au kernel (chantier 20, le porteur, 2026-10-21 : « déconnecter le
// joueur depuis le serveur s'il n'est plus »).
//
// Le kernel croyait un jeton signé jusqu'à son expiration — sept jours sur un
// serveur : un compte supprimé gardait la main, un compte rétrogradé ses droits
// d'administrateur, et personne ne savait quelles consoles un compte pouvait
// lancer. Il tient désormais une COPIE des comptes (nom, rang, consoles, état
// du jeton), reçue par le canal interne du service d'identité
// (`/internal/accounts/ws`) et remplacée à chaque changement. Toute décision se
// prend sur elle : aucun appel par requête, aucun sondage.
//
// LA PROMESSE DE `internal/auth` EST GARDÉE : « une panne du service d'identité
// ne doit jamais empêcher un joueur déjà connecté de lancer ». Tant qu'aucune
// liste n'est arrivée (le service ne répond pas au démarrage), tout jeton
// valide passe, comme avant. Une fois la liste reçue, un compte retiré reste
// refusé, même si le service tombe ensuite : la copie ne s'efface pas.
package accounts

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// RoleAdmin, RoleUser — la même échelle que le service d'identité.
const (
	RoleAdmin = 1
	RoleUser  = 2
)

// Account — un compte, tel que le service d'identité le décrit.
type Account struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
	// DisplayName — son nom affiché (chantier 100, S5) : donné avec son jeton chez un serveur fédéré.
	DisplayName string   `json:"display_name"`
	RoleLevel   int      `json:"role_level"`
	Consoles    []string `json:"consoles"`
	// Tokens — ses connexions (chantier 90, une par serveur ou appareil qui joue ici sous ce compte).
	Tokens []TokenState `json:"tokens"`
	// SessionGeneration — la génération de ses sessions (chantier 55) : un jeton
	// d'une génération plus ancienne ne vaut plus.
	SessionGeneration int `json:"session_generation"`
	// GamesGeneration — la génération de ses parties : quand elle avance (une
	// réinitialisation, « Déconnecter tous les appareils »), ses parties en
	// cours finissent.
	GamesGeneration int `json:"games_generation"`
	// Blocked — le compte est suspendu ou désactivé (`#852`, `#853`) : aucun de ses jetons ne passe, quelle que soit sa
	// génération.
	Blocked bool `json:"blocked"`
}

// TokenState — une connexion vers le compte : la génération de son jeton (révoquée, elle part de la liste),
// l'exigence de « Mon code PIN de fédération » avant chaque lancement (chantier 107), et « Ce serveur peut
// m'administrer » (le porteur, 2026-12-25) : ses sessions d'administration valent tant qu'il est allumé. Sans échéance :
// elle vaut tant qu'elle est là.
type TokenState struct {
	Generation  string `json:"generation"`
	PinRequired bool   `json:"pin_required"`
	RemoteAdmin bool   `json:"remote_admin"`
}

// tokenOf — la connexion de cette génération, si elle est encore là.
func tokenOf(tokens []TokenState, generation string) (TokenState, bool) {
	for _, token := range tokens {
		if generation != "" && token.Generation == generation {
			return token, true
		}
	}

	return TokenState{}, false
}

// tokensRetired — une connexion de `before` est-elle partie de `after` (révoquée) ?
func tokensRetired(before, after []TokenState) bool {
	for _, token := range before {
		if _, present := tokenOf(after, token.Generation); !present {
			return true
		}
	}

	return false
}

// adminsRetired — une connexion de `before` qui administrait ne le fait-elle plus dans `after` (coupée, ou révoquée) ?
func adminsRetired(before, after []TokenState) bool {
	for _, token := range before {
		if !token.RemoteAdmin {
			continue
		}
		if kept, present := tokenOf(after, token.Generation); !present || !kept.RemoteAdmin {
			return true
		}
	}

	return false
}

// Change — ce qu'une nouvelle liste retire, pour couper.
type Change struct {
	// Deleted — les comptes qui n'existent plus.
	Deleted []string
	// Demoted — les administrateurs devenus joueurs.
	Demoted []string
	// TokenRetired — les comptes dont une connexion a été révoquée, régénérée
	// ou raccourcie : les sessions qu'elle avait ouvertes depuis un autre
	// serveur tombent (FederatedValid dit lesquelles), les autres restent.
	TokenRetired []string
	// AdminRetired — les comptes dont une connexion n'administre plus (le porteur, 2026-12-25 : l'interrupteur coupé, la
	// connexion révoquée) : ses sessions d'administration tombent (AdminValid dit lesquelles).
	AdminRetired []string
	// Revoked — les comptes dont la génération des sessions a avancé (chantier
	// 55) : les canaux d'une génération plus ancienne tombent, celui d'un jeton
	// neuf reste. Son nom → la nouvelle génération.
	Revoked map[string]int
	// GamesEnded — les comptes dont la génération des parties a avancé : TOUTES
	// leurs sessions sont coupées — un administrateur les a réinitialisés, ou ils
	// ont choisi « Déconnecter tous les appareils » —, et leurs parties finissent
	// aussi, comme celles d'un compte supprimé (« Oui, toutes les sessions » ;
	// « Oui », le porteur, 2026-11-14).
	GamesEnded []string
	// Erased — les comptes supprimés dont les sauvegardes partent (le porteur,
	// 2026-11-14 : « Supprimer ») : ceux que le service d'identité DIT supprimés
	// (`deleted`) et que cette liste retire — à la première liste, tous ceux
	// qu'il nomme et qui n'existent plus, le kernel ne les ayant pas vus partir
	// s'il redémarrait. Jamais un nom qui manque seul : une base vide ou
	// remplacée retirerait tous les comptes d'un coup.
	Erased []string
}

// Empty — rien à couper.
func (change Change) Empty() bool {
	return len(change.Deleted) == 0 && len(change.Demoted) == 0 && len(change.TokenRetired) == 0 && len(change.AdminRetired) == 0 &&
		len(change.Revoked) == 0 && len(change.GamesEnded) == 0 && len(change.Erased) == 0
}

// Store — la copie des comptes.
type Store struct {
	mu     sync.RWMutex
	ready  bool
	byName map[string]Account
	// disabled — les consoles coupées pour tout le serveur (chantier 66), arrivées avec les comptes.
	disabled []string

	// OnChange — appelé après chaque liste qui retire quelque chose.
	OnChange func(Change)
	// OnPairing — appelé à chaque trame `pairing` (chantier 60) : les modes
	// découverte et les codes d'appairage, qui passent sur le même canal.
	// `first` vaut vrai pour la première d'une connexion : le kernel rejoue
	// alors l'annonce du serveur, qu'un service relancé a pu perdre.
	OnPairing func(frame []byte, first bool)
}

// New — une copie vide : tout jeton valide passe jusqu'à la première liste.
func New() *Store {
	return &Store{byName: map[string]Account{}}
}

// Ready — une liste est-elle arrivée ?
func (store *Store) Ready() bool {
	store.mu.RLock()
	defer store.mu.RUnlock()

	return store.ready
}

// Replace — une nouvelle liste, et les comptes que le service d'identité dit
// supprimés depuis peu. Rend ce qu'elle retire par rapport à la précédente (pour
// la première, seulement les sauvegardes des comptes supprimés), et prévient
// OnChange.
func (store *Store) Replace(list []Account, deleted ...string) Change {
	next := make(map[string]Account, len(list))
	for _, account := range list {
		next[account.Username] = account
	}

	store.mu.Lock()
	previous, wasReady := store.byName, store.ready
	store.byName, store.ready = next, true
	store.mu.Unlock()

	change := Change{}
	if wasReady {
		for name, before := range previous {
			after, kept := next[name]
			switch {
			case !kept:
				change.Deleted = append(change.Deleted, name)
			default:
				if before.RoleLevel <= RoleAdmin && after.RoleLevel > RoleAdmin {
					change.Demoted = append(change.Demoted, name)
				}
				if tokensRetired(before.Tokens, after.Tokens) {
					change.TokenRetired = append(change.TokenRetired, name)
				}
				if adminsRetired(before.Tokens, after.Tokens) {
					change.AdminRetired = append(change.AdminRetired, name)
				}
				if after.SessionGeneration > before.SessionGeneration {
					if change.Revoked == nil {
						change.Revoked = map[string]int{}
					}
					change.Revoked[name] = after.SessionGeneration
				}
				if after.GamesGeneration > before.GamesGeneration {
					change.GamesEnded = append(change.GamesEnded, name)
				}
			}
		}
	}
	for _, name := range deleted {
		if _, exists := next[name]; exists {
			continue
		}
		if _, was := previous[name]; was || !wasReady {
			change.Erased = append(change.Erased, name)
		}
	}
	if !change.Empty() && store.OnChange != nil {
		store.OnChange(change)
	}

	return change
}

// Admit — ce jeton (déjà vérifié : signature, date) vaut-il encore ici, et
// avec quel rang ? `subject` est l'identifiant du compte que le jeton nomme ;
// `fed` est la génération du jeton de compte qui a ouvert la session depuis un
// autre serveur, vide pour une connexion ordinaire.
//
// Avant toute liste : oui, avec le rang du jeton — la promesse de
// `internal/auth`. Ensuite : le compte doit exister, ce doit être LE MÊME — un
// compte supprimé puis recréé sous ce nom a un autre identifiant, et les
// jetons de l'ancien ne sont pas à lui (#601) —, le rang est le sien (une
// rétrogradation mord tout de suite), et une session ouverte par jeton suit
// son jeton, au rang de joueur (chantier 107) ; sa session d'administration
// (`admin`) suit « Ce serveur peut m'administrer », au rang du compte (le
// porteur, 2026-12-25). Le service d'identité met `sub` dans tout jeton qu'il
// signe.
//
// `generation` est celle des sessions que porte le jeton (chantier 55) : plus
// ancienne que celle du compte, la session a été coupée. Plus récente, elle
// passe : seul le service d'identité signe, et le jeton neuf d'un appareil qui
// vient de couper les autres peut arriver ici avant la liste qui le dit.
func (store *Store) Admit(username, subject, fed string, admin bool, generation, claimedRole int) (int, bool) {
	store.mu.RLock()
	defer store.mu.RUnlock()

	if !store.ready {
		return claimedRole, true
	}
	account, known := store.byName[username]
	if !known {
		return 0, false
	}
	if subject != "" && subject != strconv.FormatInt(account.ID, 10) {
		return 0, false
	}
	if account.Blocked {
		return 0, false
	}
	if generation < account.SessionGeneration {
		return 0, false
	}
	// UNE CONNEXION JOUE (chantier 107) : sa session, au rang de joueur, quel que soit le compte. Sa session
	// d'administration (le porteur, 2026-12-25 : « Ce serveur peut m'administrer ») garde le rang du compte tant que
	// l'interrupteur est allumé et que le compte administre ; sinon elle ne passe plus. Jamais root (rang 0).
	if fed != "" {
		token, valid := tokenOf(account.Tokens, fed)
		if !valid {
			return 0, false
		}
		if !admin {
			return RoleUser, true
		}
		if !token.RemoteAdmin || account.RoleLevel != RoleAdmin {
			return 0, false
		}

		return account.RoleLevel, true
	}
	if admin {
		return 0, false
	}

	return account.RoleLevel, true
}

// AdminValid — la connexion de génération `fed` de ce compte permet-elle encore de l'administrer d'ailleurs ? Avant
// toute liste : oui. Les coupures d'un interrupteur coupé (AdminRetired) ne ferment que les canaux des sessions
// d'administration qu'elle ne porte plus.
func (store *Store) AdminValid(username, fed string) bool {
	store.mu.RLock()
	defer store.mu.RUnlock()

	if !store.ready {
		return true
	}
	account, known := store.byName[username]
	if !known {
		return false
	}
	token, valid := tokenOf(account.Tokens, fed)

	return valid && token.RemoteAdmin && account.RoleLevel == RoleAdmin
}

// FederatedValid — la connexion de génération `fed` de ce compte vaut-elle encore ? Avant toute liste : oui. Les
// coupures d'une connexion retirée (TokenRetired) ne ferment que les canaux dont la connexion ne vaut plus.
func (store *Store) FederatedValid(username, fed string) bool {
	store.mu.RLock()
	defer store.mu.RUnlock()

	if !store.ready {
		return true
	}
	account, known := store.byName[username]

	if !known {
		return false
	}
	_, valid := tokenOf(account.Tokens, fed)

	return valid
}

// PinRequired — la connexion de génération `fed` de ce compte exige-t-elle « Mon code PIN de fédération » avant un
// lancement ? Tant qu'aucune liste n'est arrivée, ou pour une connexion qu'elle ne nomme pas, oui : seul le service des
// comptes en juge alors (la porte des lancements le lui demande), et un code exigé ne se saute jamais.
func (store *Store) PinRequired(username, fed string) bool {
	store.mu.RLock()
	defer store.mu.RUnlock()

	if !store.ready {
		return true
	}
	token, known := tokenOf(store.byName[username].Tokens, fed)

	return !known || token.PinRequired
}

// DisplayName — le nom affiché de ce compte, vide tant qu'aucune liste n'est arrivée ou pour un compte qu'elle ne nomme
// pas (chantier 100, S5).
func (store *Store) DisplayName(username string) string {
	if store == nil {
		return ""
	}
	store.mu.RLock()
	defer store.mu.RUnlock()

	return store.byName[username].DisplayName
}

// Grants — les consoles que ce compte peut lancer. `known` est faux avant
// toute liste : l'appelant laisse alors passer, comme avant.
func (store *Store) Grants(username string) (grants []string, known bool) {
	store.mu.RLock()
	defer store.mu.RUnlock()

	if !store.ready {
		return nil, false
	}
	account, found := store.byName[username]
	if !found {
		return []string{}, true
	}

	return account.Consoles, true
}

// DisabledConsoles — les consoles coupées pour tout le serveur (chantier 66) ; vide avant la première liste.
func (store *Store) DisabledConsoles() []string {
	store.mu.RLock()
	defer store.mu.RUnlock()

	return append([]string{}, store.disabled...)
}

// ConsoleDisabled — cette console est-elle coupée pour tout le serveur ?
func (store *Store) ConsoleDisabled(consoleID string) bool {
	store.mu.RLock()
	defer store.mu.RUnlock()

	for _, id := range store.disabled {
		if id == consoleID {
			return true
		}
	}

	return false
}

// SetDisabled — les consoles coupées d'une liste (chantier 66).
func (store *Store) SetDisabled(disabled []string) {
	store.mu.Lock()
	store.disabled = append([]string{}, disabled...)
	store.mu.Unlock()
}

// Follow — se tenir à la liste du service d'identité : ouvrir son canal,
// remplacer la copie à chaque liste, et se reconnecter s'il tombe (une seconde,
// puis le double, jusqu'à trente). Rend la main quand ctx se termine.
func (store *Store) Follow(ctx context.Context, url, secret string) {
	if url == "" || secret == "" {
		slog.Warn("accounts: no identity service or internal secret — every valid token is admitted")

		return
	}
	wait := time.Second
	for ctx.Err() == nil {
		if store.follow(ctx, url, secret) {
			wait = time.Second
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		if wait *= 2; wait > 30*time.Second {
			wait = 30 * time.Second
		}
	}
}

// follow — une connexion, jusqu'à sa fin. Vrai si une liste est arrivée.
func (store *Store) follow(ctx context.Context, url, secret string) bool {
	conn, _, err := websocket.DefaultDialer.DialContext(ctx, url, http.Header{"X-Internal-Secret": {secret}})
	if err != nil {
		slog.Warn("accounts: identity service unreachable", "error", err)

		return false
	}
	defer conn.Close()
	go func() {
		<-ctx.Done()
		conn.Close()
	}()

	received, pairingSeen := false, false
	for {
		_, raw, err := conn.ReadMessage()
		if err != nil {
			if ctx.Err() == nil {
				slog.Warn("accounts: identity channel closed", "error", err)
			}

			return received
		}
		var message struct {
			Type             string    `json:"type"`
			Accounts         []Account `json:"accounts"`
			Deleted          []string  `json:"deleted"`
			DisabledConsoles []string  `json:"disabledConsoles"`
		}
		if json.Unmarshal(raw, &message) != nil {
			continue
		}
		if message.Type == "pairing" {
			if store.OnPairing != nil {
				store.OnPairing(raw, !pairingSeen)
			}
			pairingSeen = true

			continue
		}
		if message.Type != "accounts" {
			continue
		}
		store.SetDisabled(message.DisabledConsoles)
		change := store.Replace(message.Accounts, message.Deleted...)
		received = true
		if !change.Empty() {
			slog.Info("accounts: cut", "deleted", change.Deleted, "demoted", change.Demoted, "token_retired", change.TokenRetired,
				"revoked", change.Revoked, "games_ended", change.GamesEnded, "erased", change.Erased)
		}
	}
}

// decodeList — pour les tests : une liste telle que le canal la donne.
func decodeList(payload []byte) ([]Account, error) {
	var message struct {
		Accounts []Account `json:"accounts"`
	}
	err := json.Unmarshal(payload, &message)

	return message.Accounts, err
}
