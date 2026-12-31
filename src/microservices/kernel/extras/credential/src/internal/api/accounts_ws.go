package api

// L'ÉTAT DES COMPTES, POUSSÉ AU KERNEL (chantier 20) — « ce qu'il faut c'est de
// déconnecter le joueur depuis le serveur s'il n'est plus » (le porteur).
//
// Le kernel croyait un jeton signé jusqu'à son expiration : un compte supprimé
// gardait la main (canal de commandes, lancements), un compte rétrogradé ses
// droits d'administrateur. Il ouvre désormais ce canal interne et reçoit la
// liste des comptes — nom, rang, consoles, état du jeton —, puis la liste à
// jour à chaque changement. Il décide sur cette copie : aucun appel par
// requête, aucun sondage (« Pas de sondage », CODE_CONVENTIONS), et une panne
// de ce service ne l'empêche pas de laisser jouer ceux qu'il connaît déjà.
//
// La liste entière à chaque fois, pas un différentiel : elle tient en
// quelques dizaines de lignes, et une liste ratée est rattrapée par la
// suivante sans qu'on ait à rejouer quoi que ce soit. Elle nomme aussi les
// comptes supprimés depuis peu (`deleted`), dont le kernel efface les
// sauvegardes (deletedAccounts).

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type accountEntry struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
	// DisplayName — son nom affiché (chantier 100, S5) : le kernel le donne avec le jeton que le membre présente chez un
	// serveur fédéré, pour que le titulaire du compte voie qui s'en sert.
	DisplayName string   `json:"display_name"`
	RoleLevel   int      `json:"role_level"`
	Consoles    []string `json:"consoles"`
	// Tokens — ses connexions (chantier 90) : une session fédérée vaut tant que la sienne y est et n'est pas échue.
	Tokens []accountTokenState `json:"tokens"`
	// SessionGeneration — la génération des sessions du compte (chantier 55) :
	// le kernel refuse un jeton d'une génération plus ancienne, et ferme en 1008
	// les canaux qu'il avait ouverts avec lui.
	SessionGeneration int `json:"session_generation"`
	// GamesGeneration — la génération de ses parties (sessions.go) : quand elle
	// avance — une réinitialisation, « Déconnecter tous les appareils » —, le
	// kernel finit ses parties en cours, comme celles d'un compte supprimé.
	GamesGeneration int `json:"games_generation"`
	// Blocked — le compte est suspendu ou désactivé (`#852`, `#853`) : le kernel refuse tout jeton de lui.
	Blocked bool `json:"blocked"`
}

// deletedAccountsKept — combien de temps la liste nomme un compte supprimé : de
// quoi rattraper un kernel qui redémarrait au moment de la suppression (il les
// lit à sa première liste), ou une construction ratée qu'on corrige.
const deletedAccountsKept = time.Hour

// deletedAccounts — LES COMPTES SUPPRIMÉS, NOMMÉS AU KERNEL (le porteur,
// 2026-11-14 : « Supprimer » — supprimer un membre supprime ses sauvegardes).
// Le kernel range les sauvegardes, ce service l'identité : il efface celles
// d'un compte quand la liste le DIT supprimé, jamais parce qu'un nom y manque.
// Une base vide ou remplacée retirerait tous les comptes d'un coup, et leurs
// sauvegardes partiraient avec ; une suppression, elle, passe par ici.
//
// En mémoire seulement : ce service redémarré n'en dit plus rien, et les
// sauvegardes restent — un défaut qui ne détruit rien. Zéro-valeur utilisable.
type deletedAccounts struct {
	mu    sync.Mutex
	since map[string]time.Time
}

// add — ce compte vient d'être supprimé.
func (deleted *deletedAccounts) add(username string, at time.Time) {
	deleted.mu.Lock()
	defer deleted.mu.Unlock()

	if deleted.since == nil {
		deleted.since = map[string]time.Time{}
	}
	deleted.since[username] = at
}

// recent — les comptes supprimés depuis moins de deletedAccountsKept, par nom ;
// les plus anciens s'oublient.
func (deleted *deletedAccounts) recent(now time.Time) []string {
	deleted.mu.Lock()
	defer deleted.mu.Unlock()

	names := []string{}
	for name, at := range deleted.since {
		if now.Sub(at) >= deletedAccountsKept {
			delete(deleted.since, name)

			continue
		}
		names = append(names, name)
	}
	sort.Strings(names)

	return names
}

// accountTokenState — ce que le kernel doit savoir d'une connexion : sa génération, pour couper les sessions qu'elle a
// ouvertes (révoquée, elle disparaît de la liste), et si ses parties demandent le code PIN de fédération (le porteur,
// 2026-12-23) — le kernel refuse alors une partie sans lui, et le fait juger ici (pin.go). `remote_admin` : elle permet
// de m'administrer d'ailleurs (le porteur, 2026-12-25, remote_admin.go) ; le kernel garde le rang de ses sessions
// d'administration tant qu'il tient, et ferme leurs canaux quand il se coupe.
type accountTokenState struct {
	Generation  string `json:"generation"`
	PinRequired bool   `json:"pin_required,omitempty"`
	RemoteAdmin bool   `json:"remote_admin,omitempty"`
}

// accountsHub — les kernels abonnés. Chacun a une place, qui garde la DERNIÈRE
// liste : un abonné lent ne retient personne, et ne rate jamais la plus récente.
type accountsHub struct {
	mu          sync.Mutex
	subscribers map[chan []byte]struct{}
}

func newAccountsHub() *accountsHub {
	return &accountsHub{subscribers: map[chan []byte]struct{}{}}
}

func (hub *accountsHub) subscribe() chan []byte {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	slot := make(chan []byte, 1)
	hub.subscribers[slot] = struct{}{}

	return slot
}

func (hub *accountsHub) unsubscribe(slot chan []byte) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	delete(hub.subscribers, slot)
}

func (hub *accountsHub) publish(payload []byte) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	for slot := range hub.subscribers {
		select {
		case <-slot: // la liste d'avant, pas encore lue : la nouvelle la remplace
		default:
		}
		slot <- payload
	}
}

// accountsSnapshot — la liste des comptes, telle que le kernel la reçoit, chacun avec ses connexions (chantier 90).
func (server *Server) accountsSnapshot() ([]byte, error) {
	rows, err := server.db.Query(
		`SELECT id, username, display_name, role_level, consoles, session_generation, games_generation,
			suspended_at IS NOT NULL OR deactivated_at IS NOT NULL FROM users ORDER BY id`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	accounts := []accountEntry{}
	byID := map[int64]int{}
	for rows.Next() {
		var (
			entry  accountEntry
			stored string
		)
		if err := rows.Scan(&entry.ID, &entry.Username, &entry.DisplayName, &entry.RoleLevel, &stored, &entry.SessionGeneration, &entry.GamesGeneration, &entry.Blocked); err != nil {
			return nil, err
		}
		entry.Consoles = effectiveGrants(entry.RoleLevel, stored)
		entry.Tokens = []accountTokenState{}
		byID[entry.ID] = len(accounts)
		accounts = append(accounts, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()

	tokens, err := server.db.Query(`SELECT user_id, token, pin_required, remote_admin = 1 FROM account_tokens ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer tokens.Close()
	for tokens.Next() {
		var (
			userID               int64
			token                string
			pinRequired, allowed bool
		)
		if err := tokens.Scan(&userID, &token, &pinRequired, &allowed); err != nil {
			return nil, err
		}
		index, known := byID[userID]
		if !known || len(token) < 8 {
			continue
		}
		state := accountTokenState{Generation: token[:8], PinRequired: pinRequired, RemoteAdmin: allowed}
		accounts[index].Tokens = append(accounts[index].Tokens, state)
	}
	if err := tokens.Err(); err != nil {
		return nil, err
	}
	tokens.Close()

	// LES CONSOLES COUPÉES (chantier 66) voyagent avec les comptes : le kernel décide d'un lancement sur cette copie,
	// sans appel par requête.
	disabled, err := server.disabledConsoles()
	if err != nil {
		return nil, err
	}

	return json.Marshal(map[string]any{"type": "accounts", "accounts": accounts, "deleted": server.deleted.recent(time.Now()),
		"disabledConsoles": disabled})
}

// accountsChanged — un compte ou son jeton vient de changer : la liste à jour
// part à chaque kernel abonné.
func (server *Server) accountsChanged() {
	// Un accès retiré, un compte désactivé ou réactivé : les tunnels qui en dépendent suivent (chantier 101, V3).
	server.refreshVPNPeers()
	if server.accounts == nil {
		return
	}
	payload, err := server.accountsSnapshot()
	if err != nil {
		slog.Error("accounts snapshot failed", "error", err)

		return
	}
	server.accounts.publish(payload)
}

// handleAccountsWS — GET /internal/accounts/ws : le canal du kernel. La liste
// tout de suite, puis à chaque changement.
func (server *Server) handleAccountsWS(w http.ResponseWriter, r *http.Request) {
	if !server.internalCaller(w, r) {
		return
	}
	conn, err := upgradeWebSocket(w, r)
	if err != nil {
		return
	}
	defer conn.Close()

	slot := server.accounts.subscribe()
	defer server.accounts.unsubscribe(slot)
	// LES MODES DÉCOUVERTE ET LES CODES (chantier 60, pairing.go), sur le même
	// canal, dans une place à eux : une trame `pairing` ne remplace jamais une
	// liste des comptes pas encore lue, ni l'inverse.
	pairingSlot := server.pairing.hub.subscribe()
	defer server.pairing.hub.unsubscribe(pairingSlot)

	// La fermeture se voit en lisant : le kernel n'envoie rien d'autre.
	gone := make(chan struct{})
	go func() {
		defer close(gone)
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				return
			}
		}
	}()

	payload, err := server.accountsSnapshot()
	if err != nil {
		slog.Error("accounts snapshot failed", "error", err)

		return
	}
	pending := [][]byte{payload, server.PairingFrame()}
	for {
		for _, frame := range pending {
			conn.SetWriteDeadline(writeDeadline())
			if err := conn.WriteMessage(websocket.TextMessage, frame); err != nil {
				return
			}
		}
		select {
		case <-gone:
			return
		case payload = <-slot:
		case payload = <-pairingSlot:
		}
		pending = [][]byte{payload}
	}
}

// OnAccountsChanged — `callback` après chaque changement d'un compte ou de son
// jeton. Pour le téléphone (embed), dont le kernel tourne dans le même
// processus : le même signal que le canal des kernels, sans le canal — il
// rejuge alors lui-même les jetons qu'il tient.
func (server *Server) OnAccountsChanged(callback func()) {
	slot := server.accounts.subscribe()
	go func() {
		for range slot {
			callback()
		}
	}()
}
