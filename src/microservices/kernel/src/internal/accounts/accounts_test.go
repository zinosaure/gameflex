package accounts

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func list(t *testing.T, payload string) []Account {
	t.Helper()
	accounts, err := decodeList([]byte(payload))
	if err != nil {
		t.Fatal(err)
	}

	return accounts
}

const twoAccounts = `{"type":"accounts","accounts":[
	{"id":1,"username":"admin","role_level":1,"consoles":["*"],"tokens":[]},
	{"id":2,"username":"marc","role_level":2,"consoles":["ps3"],"tokens":[{"generation":"bbbb2222"}]}]}`

// AVANT TOUTE LISTE, RIEN NE BLOQUE : la promesse de internal/auth — une panne
// du service d'identité n'empêche pas de jouer.
func TestBeforeAnyListEveryValidTokenPasses(t *testing.T) {
	store := New()
	if role, ok := store.Admit("inconnu", "", "", false, 0, 1); !ok || role != 1 {
		t.Fatalf("avant la liste : %d / %v, attendu 1 / true", role, ok)
	}
	if _, known := store.Grants("inconnu"); known {
		t.Fatal("avant la liste, les consoles ne sont pas connues")
	}
}

// APRÈS LA LISTE : un compte inconnu est refusé, le rang est celui de la liste
// (pas celui du jeton), les consoles aussi.
func TestAfterTheListTheAccountDecides(t *testing.T) {
	store := New()
	store.Replace(list(t, twoAccounts))
	if _, ok := store.Admit("supprime", "", "", false, 0, 1); ok {
		t.Fatal("un compte absent de la liste est entré")
	}
	if role, ok := store.Admit("marc", "", "", false, 0, 1); !ok || role != RoleUser {
		t.Fatalf("marc, jeton qui le dit administrateur : %d / %v, attendu 2 / true", role, ok)
	}
	if grants, known := store.Grants("marc"); !known || len(grants) != 1 || grants[0] != "ps3" {
		t.Fatalf("consoles de marc : %v / %v", grants, known)
	}
}

// UNE SESSION OUVERTE PAR JETON SUIT SON JETON : la bonne génération, encore là ; et jamais administrateur.
func TestATokenSessionFollowsItsToken(t *testing.T) {
	store := New()
	store.Replace(list(t, twoAccounts))
	if role, ok := store.Admit("marc", "", "bbbb2222", false, 0, 1); !ok || role != RoleUser {
		t.Fatalf("bonne génération : %d / %v", role, ok)
	}
	if _, ok := store.Admit("marc", "", "cccc3333", false, 0, 2); ok {
		t.Fatal("une génération régénérée depuis est entrée")
	}
	if _, ok := store.Admit("admin", "", "aaaa1111", false, 0, 1); ok {
		t.Fatal("un jeton désactivé a ouvert une session")
	}
}

// CE QU'UNE NOUVELLE LISTE RETIRE : un compte supprimé, un administrateur
// rétrogradé, une connexion révoquée. La première liste ne retire rien.
func TestANewListSaysWhatItRetires(t *testing.T) {
	store := New()
	var seen Change
	store.OnChange = func(change Change) { seen = change }
	if change := store.Replace(list(t, twoAccounts)); !change.Empty() {
		t.Fatalf("la première liste retire : %+v", change)
	}

	change := store.Replace(list(t, `{"accounts":[
		{"id":1,"username":"admin","role_level":2,"consoles":["*"],"tokens":[]}]}`))
	if len(change.Deleted) != 1 || change.Deleted[0] != "marc" || len(change.Demoted) != 1 || change.Demoted[0] != "admin" {
		t.Fatalf("suppression et rétrogradation : %+v", change)
	}
	if len(seen.Deleted) != 1 {
		t.Fatal("OnChange n'a pas été prévenu")
	}

	store.Replace(list(t, twoAccounts))
	for _, retire := range []string{
		`[{"generation":"dddd4444"}]`,
		`[]`,
	} {
		store.Replace(list(t, twoAccounts))
		change := store.Replace(list(t, `{"accounts":[
			{"id":1,"username":"admin","role_level":1,"consoles":["*"],"tokens":[]},
			{"id":2,"username":"marc","role_level":2,"consoles":["ps3"],"tokens":`+retire+`}]}`))
		if len(change.TokenRetired) != 1 || change.TokenRetired[0] != "marc" {
			t.Fatalf("connexions %s : %+v", retire, change)
		}
	}
	// UNE CONNEXION DE PLUS ne retire rien (chantier 90).
	store.Replace(list(t, twoAccounts))
	if change := store.Replace(list(t, `{"accounts":[
		{"id":1,"username":"admin","role_level":1,"consoles":["*"],"tokens":[]},
		{"id":2,"username":"marc","role_level":2,"consoles":["ps3"],"tokens":[{"generation":"bbbb2222"},
			{"generation":"eeee5555"}]}]}`)); len(change.TokenRetired) != 0 {
		t.Fatalf("une connexion ajoutée : %+v", change)
	}
}

// LA COPIE SE TIENT AU CANAL : une liste reçue, la copie est prête ; la suivante
// coupe, et son `deleted` dit les comptes dont les sauvegardes partent.
func TestTheStoreFollowsTheIdentityChannel(t *testing.T) {
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Secret") != "secret" {
			w.WriteHeader(http.StatusUnauthorized)

			return
		}
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		conn.WriteMessage(websocket.TextMessage, []byte(twoAccounts))
		// marc supprimé, et nommé (`deleted`) : ses sauvegardes partent.
		conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"accounts","accounts":[
			{"id":1,"username":"admin","role_level":1,"consoles":["*"]}],"deleted":["marc"]}`))
		conn.ReadMessage()
	}))
	defer server.Close()

	store := New()
	changes := make(chan Change, 1)
	store.OnChange = func(change Change) { changes <- change }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go store.Follow(ctx, "ws"+strings.TrimPrefix(server.URL, "http"), "secret")

	for deadline := time.Now().Add(5 * time.Second); !store.Ready(); {
		if time.Now().After(deadline) {
			t.Fatal("aucune liste reçue")
		}
		time.Sleep(20 * time.Millisecond)
	}
	select {
	case change := <-changes:
		if strings.Join(change.Deleted, ",") != "marc" || strings.Join(change.Erased, ",") != "marc" {
			t.Fatalf("la seconde liste : %+v, attendu marc supprimé et effacé", change)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("la seconde liste n'a rien coupé")
	}
	if _, ok := store.Admit("marc", "", "", false, 0, 2); ok {
		t.Fatal("marc, supprimé, est admis")
	}
}

// UN COMPTE RECRÉÉ SOUS LE MÊME NOM N'HÉRITE PAS DES JETONS DE L'ANCIEN (#601) :
// le jeton nomme l'identifiant du compte (`sub`), et celui du nouveau diffère.
func TestARecreatedAccountRefusesTheTokensOfTheOldOne(t *testing.T) {
	store := New()
	store.Replace(list(t, twoAccounts))
	if _, ok := store.Admit("marc", "2", "", false, 0, 2); !ok {
		t.Fatal("le jeton de marc (id 2) a été refusé")
	}
	store.Replace(list(t, `{"type":"accounts","accounts":[
	{"id":3,"username":"marc","role_level":2,"consoles":["ps3"]}]}`))
	if _, ok := store.Admit("marc", "2", "", false, 0, 2); ok {
		t.Fatal("le jeton de l'ancien marc (id 2) a ouvert une session au nouveau (id 3)")
	}
	if _, ok := store.Admit("marc", "3", "", false, 0, 2); !ok {
		t.Fatal("le jeton du nouveau marc a été refusé")
	}
}

// LA GÉNÉRATION DES SESSIONS (chantier 55) : avant toute liste, tout passe ;
// ensuite, un jeton d'une génération plus ancienne que celle du compte est
// refusé, celui de sa génération passe — et celui d'une génération plus récente
// aussi, le jeton neuf d'un appareil pouvant arriver avant la liste qui le dit.
func TestAnOlderSessionGenerationIsRefused(t *testing.T) {
	store := New()
	if _, ok := store.Admit("marc", "2", "", false, 0, 2); !ok {
		t.Fatal("avant la liste, un jeton valide est refusé")
	}
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"session_generation":3}]}`))
	for generation, want := range map[int]bool{0: false, 2: false, 3: true, 4: true} {
		if _, ok := store.Admit("marc", "2", "", false, generation, 2); ok != want {
			t.Fatalf("génération %d : %v, attendu %v", generation, ok, want)
		}
	}
	// Une session ouverte par jeton suit aussi la génération du compte.
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"session_generation":3,
		"tokens":[{"generation":"bbbb2222"}]}]}`))
	if _, ok := store.Admit("marc", "2", "bbbb2222", false, 2, 2); ok {
		t.Fatal("une session fédérée d'une génération coupée est entrée")
	}
}

// UN COMPTE SUSPENDU OU DÉSACTIVÉ (`#852`, `#853`) : aucun de ses jetons ne passe, ni sa génération courante, ni une
// session ouverte par une de ses connexions ; rendu, ils repassent.
func TestABlockedAccountRefusesEveryToken(t *testing.T) {
	store := New()
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"session_generation":3,"blocked":true,
		"tokens":[{"generation":"bbbb2222"}]}]}`))
	if _, ok := store.Admit("marc", "2", "", false, 3, 2); ok {
		t.Fatal("un compte bloqué est entré par sa session")
	}
	if _, ok := store.Admit("marc", "2", "bbbb2222", false, 3, 2); ok {
		t.Fatal("un compte bloqué est entré par une de ses connexions")
	}
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"session_generation":3,
		"tokens":[{"generation":"bbbb2222"}]}]}`))
	if _, ok := store.Admit("marc", "2", "", false, 3, 2); !ok {
		t.Fatal("un compte rendu est refusé")
	}
	if _, ok := store.Admit("marc", "2", "bbbb2222", false, 3, 2); !ok {
		t.Fatal("la connexion d'un compte rendu est refusée")
	}
}

// CE QUE DIT UNE GÉNÉRATION QUI AVANCE : `Revoked` porte la nouvelle ;
// `GamesEnded` seulement quand la génération des parties avance avec (une
// réinitialisation, « Déconnecter tous les appareils ») — changer son mot de
// passe ou couper ses autres appareils ne finit aucune partie.
func TestAnAdvancedGenerationIsRevokedAndAllDevicesEndTheGames(t *testing.T) {
	store := New()
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"session_generation":0},{"id":3,"username":"lea","role_level":2,"session_generation":0}]}`))

	change := store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"session_generation":1},{"id":3,"username":"lea","role_level":2,"session_generation":0}]}`))
	if change.Revoked["marc"] != 1 || len(change.Revoked) != 1 || len(change.GamesEnded) != 0 {
		t.Fatalf("mot de passe changé : %+v", change)
	}
	change = store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"session_generation":2,"games_generation":1},{"id":3,"username":"lea","role_level":2,"session_generation":0}]}`))
	if change.Revoked["marc"] != 2 || len(change.GamesEnded) != 1 || change.GamesEnded[0] != "marc" {
		t.Fatalf("tous les appareils, ou réinitialisé : %+v", change)
	}
	// Le lien accepté, une nouvelle connexion : rien à couper.
	if change := store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"session_generation":2,"games_generation":1},{"id":3,"username":"lea","role_level":2,"session_generation":0}]}`)); !change.Empty() {
		t.Fatalf("rien n'a avancé, et la liste coupe : %+v", change)
	}
}

// LES SAUVEGARDES D'UN COMPTE NE PARTENT QUE S'IL EST DIT SUPPRIMÉ (le porteur,
// 2026-11-14 : « Supprimer ») : un nom qui manque seul — une base vide ou
// remplacée — coupe ses sessions, et n'efface rien ; un nom que le service
// d'identité dit supprimé, et que la liste retire, s'efface ; à la première
// liste (le kernel redémarrait), tous ceux qu'il nomme et qui n'existent plus ;
// jamais un compte qui existe.
func TestOnlyAnAccountNamedDeletedLosesItsSaves(t *testing.T) {
	store := New()
	store.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":1},{"id":2,"username":"marc","role_level":2},{"id":3,"username":"lea","role_level":2}]}`))

	change := store.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":1}]}`), "lea")
	if len(change.Deleted) != 2 || strings.Join(change.Erased, ",") != "lea" {
		t.Fatalf("lea supprimée, marc seulement absent : %+v", change)
	}
	// Plus tard, la même liste : lea est déjà partie, rien ne s'efface deux fois.
	if change := store.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":1}]}`), "lea"); !change.Empty() {
		t.Fatalf("une liste de plus efface encore : %+v", change)
	}

	restarted := New()
	change = restarted.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":1},{"id":4,"username":"paul","role_level":2}]}`), "lea", "paul")
	if strings.Join(change.Erased, ",") != "lea" || len(change.Deleted) != 0 {
		t.Fatalf("la première liste d'un kernel qui redémarrait : %+v, attendu lea seule (paul existe de nouveau)", change)
	}
}

// UNE CONNEXION N'ADMINISTRE JAMAIS (chantier 107 ; le porteur, 2026-12-23 : « dans FE (qui gère que le compte
// fédéré) n'a rien à administrer ») : la session ouverte par le jeton d'un administrateur est joueur ; la sienne, ici,
// garde son rang.
func TestAConnectionNeverAdministers(t *testing.T) {
	store := New()
	store.Replace(list(t, `{"type":"accounts","accounts":[
		{"id":1,"username":"admin","role_level":1,"consoles":["*"],"tokens":[{"generation":"aaaa1111","remote_admin":true}]}]}`))
	if role, ok := store.Admit("admin", "", "aaaa1111", false, 0, 1); !ok || role != RoleUser {
		t.Fatalf("la session d'une connexion : %d / %v, attendu joueur", role, ok)
	}
	if role, ok := store.Admit("admin", "", "", false, 0, 1); !ok || role != 1 {
		t.Fatalf("session d'ici : %d / %v, attendu administrateur", role, ok)
	}
}

// « MON CODE PIN DE FÉDÉRATION » EXIGÉ, CONNEXION PAR CONNEXION (chantier 107) : la copie le dit ; avant toute liste, ou
// pour une connexion qu'elle ne nomme pas, il est exigé — seul le service des comptes en juge alors.
func TestTheCopySaysWhichConnectionAsksForThePin(t *testing.T) {
	store := New()
	if !store.PinRequired("marc", "bbbb2222") {
		t.Fatal("avant toute liste, le code n'est pas exigé")
	}
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"tokens":[
		{"generation":"bbbb2222","pin_required":true},{"generation":"cccc3333"}]}]}`))
	if !store.PinRequired("marc", "bbbb2222") || store.PinRequired("marc", "cccc3333") {
		t.Fatal("l'exigence des connexions est mal lue")
	}
	if !store.PinRequired("marc", "dddd4444") || !store.PinRequired("inconnu", "bbbb2222") {
		t.Fatal("une connexion inconnue de la copie n'exige pas le code")
	}
	// Retirer l'exigence ne coupe rien.
	if change := store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"tokens":[
		{"generation":"bbbb2222"},{"generation":"cccc3333"}]}]}`)); len(change.TokenRetired) != 0 || store.PinRequired("marc", "bbbb2222") {
		t.Fatalf("l'exigence retirée : %+v", change)
	}
}

// UNE CONNEXION RÉVOQUÉE NE COUPE QUE SES SESSIONS (chantier 90) : l'autre connexion du compte vaut encore.
func TestARevokedConnectionCutsOnlyItsOwnSessions(t *testing.T) {
	store := New()
	store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"tokens":[
		{"generation":"bbbb2222"},{"generation":"cccc3333"}]}]}`))
	change := store.Replace(list(t, `{"accounts":[{"id":2,"username":"marc","role_level":2,"consoles":["*"],"tokens":[
		{"generation":"cccc3333"}]}]}`))
	if len(change.TokenRetired) != 1 || change.TokenRetired[0] != "marc" {
		t.Fatalf("la révocation : %+v", change)
	}
	if store.FederatedValid("marc", "bbbb2222") || !store.FederatedValid("marc", "cccc3333") {
		t.Fatal("la révocation d'une connexion a mal tranché entre ses sessions et celles de l'autre")
	}
	if _, ok := store.Admit("marc", "2", "bbbb2222", false, 0, 2); ok {
		t.Fatal("une session de la connexion révoquée est entrée")
	}
	if _, ok := store.Admit("marc", "2", "cccc3333", false, 0, 2); !ok {
		t.Fatal("une session de l'autre connexion est refusée")
	}
}

// UNE CONNEXION ADMINISTRE TANT QUE C'EST ALLUMÉ (le porteur, 2026-12-25 : « Ce serveur peut m'administrer » dans
// Fédérer mon compte) : sa session d'administration garde le rang du compte tant que la connexion le permet et que le
// compte administre ; sa session qui joue reste au rang de joueur, et une connexion qui ne le permet pas n'administre
// pas. Coupé, ou le compte rétrogradé, elle ne passe plus, et la liste le dit (AdminRetired) : la session d'ici reste.
func TestAConnectionAdministersWhileItsSwitchIsOn(t *testing.T) {
	store := New()
	if !store.AdminValid("admin", "aaaa1111") {
		t.Fatal("avant toute liste, une session d'administration est refusée")
	}
	store.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":1,"consoles":["*"],
		"tokens":[{"generation":"aaaa1111","remote_admin":true},{"generation":"bbbb2222"}]}]}`))
	if role, ok := store.Admit("admin", "1", "aaaa1111", true, 0, 1); !ok || role != 1 {
		t.Fatalf("allumé : %d / %v, attendu administrateur", role, ok)
	}
	if role, ok := store.Admit("admin", "1", "aaaa1111", false, 0, 1); !ok || role != RoleUser {
		t.Fatalf("la session qui joue : %d / %v, attendu joueur", role, ok)
	}
	if _, ok := store.Admit("admin", "1", "bbbb2222", true, 0, 1); ok {
		t.Fatal("une connexion qui ne le permet pas administre")
	}
	if _, ok := store.Admit("admin", "1", "", true, 0, 1); ok {
		t.Fatal("une session d'administration sans connexion passe")
	}
	change := store.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":1,"consoles":["*"],
		"tokens":[{"generation":"aaaa1111"},{"generation":"bbbb2222"}]}]}`))
	if len(change.AdminRetired) != 1 || change.AdminRetired[0] != "admin" || store.AdminValid("admin", "aaaa1111") {
		t.Fatalf("coupé : %+v", change)
	}
	if _, ok := store.Admit("admin", "1", "aaaa1111", true, 0, 1); ok {
		t.Fatal("coupé, la session d'administration passe")
	}
	if role, ok := store.Admit("admin", "1", "", false, 0, 1); !ok || role != 1 {
		t.Fatalf("la session d'ici : %d / %v", role, ok)
	}
	store.Replace(list(t, `{"accounts":[{"id":1,"username":"admin","role_level":2,"consoles":["*"],
		"tokens":[{"generation":"aaaa1111","remote_admin":true}]}]}`))
	if _, ok := store.Admit("admin", "1", "aaaa1111", true, 0, 1); ok || store.AdminValid("admin", "aaaa1111") {
		t.Fatal("rétrogradé, la session d'administration passe")
	}
}
