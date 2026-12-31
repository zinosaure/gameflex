package federation

// CE QUE LE SERVEUR PRINCIPAL FAIT CHEZ UN PAIR (chantier 107, point 3) — le pendant de Handler : celui-ci sert les pairs,
// celui-là leur parle, pour les comptes d'ici. La liste FE de chaque compte (rajouter un compte fédéré, s'y reconnecter,
// le retirer, jouer sous lui, administrer par le jumelage) et les jumelages de ses administrateurs (jumeler, retirer).
// Ces gestes étaient écrits dans le kernel du serveur seul (federation_client.go, federation_invitations.go) : le
// téléphone, l'AppImage et l'OS ne les avaient pas.
//
// Le kernel donne au module son registre, ses copies et ses sessions chez les pairs, et le compte d'une requête (Kiosk) ;
// il garde ses gardes (un compte d'ici, un administrateur), que chaque route déclare (KioskRoute).

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// Entry — UNE LIGNE DU REGISTRE DES SERVEURS, jetons compris, telle que le service des comptes la rend au kernel. Elle a
// deux usages :
//   - le JUMELAGE (GameFlex EX) entre administrateurs : `Token`, le jeton qu'il nous a délivré, vide sans jumelage
//     (ExchangeServers) ;
//   - la LISTE FE de chaque compte : `Accounts`, les comptes d'ici qui l'ont ajouté (MemberServers, AsMember, qui rendent
//     la ligne d'UN compte, avec le jeton de SA connexion là-bas).
type Entry struct {
	ID   int64  `json:"id"`
	Link string `json:"link"`
	// Code — l'adresse de ses pages, `/<code>/…` (remote.Code) : rangé par le service des comptes, calculé par le kernel
	// pour un serveur relayé.
	Code     string `json:"code"`
	Token    string `json:"token"`
	Hostname string `json:"hostname"`
	Identity string `json:"identity"`
	// RelayedBy — un serveur qu'un jumeau nous relaie (chantier 83) : le nom de ce jumeau. Vide : un pair direct.
	RelayedBy string `json:"relayedBy,omitempty"`
	// Accounts — sa place dans les listes FE : les comptes d'ici qui l'ont ajouté, chacun avec son accès.
	Accounts []EntryAccount `json:"accounts,omitempty"`
	// Account — le compte de là-bas que cette entrée fait jouer (une entrée par compte fédéré, le porteur, 2026-12-23) ;
	// vide pour un jumelage.
	Account string `json:"account"`
	// AccountName — le nom affiché de ce compte là-bas, que l'entrée montre (le porteur, 2026-12-23 : « c'est le display
	// name qu'il faut afficher, pas le username ») : celui que sa dernière connexion a dit.
	AccountName string `json:"account_name"`
	// Member — posé par AsMember : le compte d'ici dont c'est la liste. `Token` est alors le jeton de sa connexion.
	Member string `json:"-"`
}

// EntryAccount — un compte d'ici qui a ce serveur dans sa liste FE, et son accès là-bas.
type EntryAccount struct {
	Username string `json:"username"`
	Account  string `json:"account"`
	Token    string `json:"token"`
}

// AsMember — ce serveur dans la liste FE de `member` : la même ligne, avec le jeton de SA connexion — ce que le serveur
// montre à ce compte se lit avec lui. Faux s'il n'est pas dans sa liste.
func (entry Entry) AsMember(member string) (Entry, bool) {
	for _, account := range entry.Accounts {
		if member != "" && account.Username == member {
			own := entry
			own.Token, own.Member, own.Account = account.Token, member, account.Account
			own.Accounts, own.RelayedBy = nil, ""

			return own, true
		}
	}

	return Entry{}, false
}

// Peer — la ligne telle que les copies et les sessions la lisent : le jumelage, ou la liste FE d'un compte (AsMember).
func (entry Entry) Peer() remote.Peer {
	return remote.Peer{ID: entry.ID, Link: entry.Link, Token: entry.Token, Member: entry.Member}
}

// Account — ce que le registre garde d'un compte fédéré : où, son jeton, et son compte là-bas avec son nom affiché.
type Account struct {
	Link        string
	Hostname    string
	Token       string
	Account     string
	AccountName string
}

// ErrNoAccount — ce compte d'ici n'a pas d'accès à ce serveur. ErrOtherAccount — se reconnecter à une entrée avec un
// autre compte de ce serveur : chaque compte fédéré est sa propre entrée.
var (
	ErrNoAccount    = errors.New("no federated account for this server")
	ErrOtherAccount = errors.New("another account of this server")
)

// Registry — LE REGISTRE DES SERVEURS, au service des comptes : par HTTP au serveur, embarqué ailleurs.
type Registry interface {
	// Servers — toutes ses lignes, et les serveurs que les jumeaux nous relaient. Find — une ligne : relue une fois si
	// elle est inconnue (#230, la page vient peut-être de l'écrire). Forget — une écriture vient d'avoir lieu : la
	// prochaine lecture relit.
	Servers() ([]Entry, error)
	Find(matches func(Entry) bool) (Entry, bool, error)
	Forget()
	// AddAccount — un compte fédéré rangé dans la liste FE de `member` : la ligne telle que le registre la connaît (son
	// identifiant, son code). SetAccount — son nouvel accès (ErrOtherAccount pour un autre compte de là-bas) ;
	// ForgetAccount — oublié ; AccountToken — le jeton de sa connexion. ErrNoAccount quand il n'y en a pas.
	AddAccount(member string, account Account) (Entry, error)
	SetAccount(member string, server int64, account Account) error
	ForgetAccount(member string, server int64) error
	AccountToken(member string, server int64) (string, error)
	// PendingTwin — notre moitié d'un jumelage, en attente : l'accès que nous délivrons à l'autre ; DropPendingTwin —
	// l'échange refusé, elle part ; CompleteTwin — l'autre rangé avec son jeton, notre moitié rattachée ; Untwin — le
	// jumelage retiré d'ici.
	PendingTwin(link string) (id int64, token string, err error)
	DropPendingTwin(id int64) error
	CompleteTwin(pending int64, link, token string, identity remote.Identity) (Entry, error)
	Untwin(id int64) error
}

// Kiosk — CE QU'UN KERNEL DONNE AU MODULE POUR PARLER AUX PAIRS : son registre, ses copies des listings et ses sessions
// chez eux (remote.Copies, remote.Sessions), qui fait le geste, et la clé du relais.
type Kiosk interface {
	Registry
	// Member — le compte d'ici qui fait le geste ; la garde de la route (KioskRoute.Guard) l'a déjà reconnu.
	Member(r *http.Request) string
	// Caller — ce que ce GameFlex dit de lui chez un pair, pour `member` (vide : ce GameFlex lui-même, pour un jumelage).
	Caller(member string) remote.Caller
	Copies() *remote.Copies
	Sessions() *remote.Sessions
	// ViaSecret — ce qui signe les tickets du relais d'un serveur du réseau local (via.go) : le secret des jetons de ce
	// kernel, dont le relais tire sa propre clé.
	ViaSecret() string
	// OwnGames — les jeux du serveur principal dont le titre répond à `query`, chacun avec son rang, dans les consoles que
	// `searched` retient : son dossier puis ses disques internes, un jeu à deux endroits une fois, sans les disques que
	// ce compte a cachés (`hide`). OwnConsoles — ses consoles qui ont des jeux, disques compris (search.go).
	OwnGames(r *http.Request, query listing.Query, searched func(consoleID string) bool) []GameHit
	OwnConsoles(r *http.Request) []string
}

// MemberServers — LA LISTE FE DE CE COMPTE (le porteur, 2026-12-16 : « Chaque compte aura sa liste de FE propre à
// lui ») : ses serveurs, dans l'ordre du registre, chacun avec son jeton. C'est la liste de « Changer de serveur ».
func MemberServers(registry Registry, member string) ([]Entry, error) {
	all, err := registry.Servers()
	mine := []Entry{}
	for _, entry := range all {
		if own, listed := entry.AsMember(member); listed {
			mine = append(mine, own)
		}
	}

	return mine, err
}

// ExchangeServers — LES SERVEURS JUMELÉS (GameFlex EX) et ceux qu'ils nous relaient : l'échange des catalogues entre
// administrateurs. Un serveur que seules des listes FE connaissent n'y est pas.
func ExchangeServers(registry Registry) ([]Entry, error) {
	all, err := registry.Servers()
	twins := []Entry{}
	for _, entry := range all {
		// L'ENTRÉE D'UN COMPTE FÉDÉRÉ N'EST JAMAIS UN JUMELAGE : elle n'a pas de jeton de jumelage, et le compte qu'elle
		// fait jouer la met hors d'ici quoi qu'il arrive — GameFlex FE n'est jamais relayé.
		if entry.Token != "" && entry.Account == "" {
			entry.Accounts = nil
			twins = append(twins, entry)
		}
	}

	return twins, err
}

// RelayedServers — LES SERVEURS QUE NOS JUMEAUX NOUS RELAIENT (chantier 83), lus dans l'en-tête de la copie de leur
// listing, comme des lignes du registre : un identifiant négatif (remote.RelayID), l'adresse du relais suivie du
// préfixe, notre jeton chez le jumeau, et son nom (RelayedBy). `twins` : les jumelages directs.
func RelayedServers(copies *remote.Copies, twins []Entry) []Entry {
	var relayed []Entry
	for _, twin := range twins {
		header, ok := copies.Header(twin.Peer())
		if !ok {
			continue
		}
		for _, one := range header.Relayed {
			link := remote.RelayLink(twin.Link, one.ID)
			relayed = append(relayed, Entry{
				ID: remote.RelayID(twin.ID, one.ID), Link: link, Token: twin.Token, Code: remote.Code(link, nil),
				Hostname: one.Name, Identity: twin.Identity, RelayedBy: twin.Hostname,
			})
		}
	}

	return relayed
}

// CopiedPeers — LES COPIES DE LISTINGS QUE LE REGISTRE GARDE (chantiers 15 et 107) : celle de chaque jumelage, et
// celle de chaque compte de la liste FE d'un serveur, lue avec son jeton. Un serveur retiré, ou un compte qui le retire
// de sa liste, emporte la sienne (remote.Copies.Prune).
func CopiedPeers(entries []Entry) []remote.Peer {
	peers := make([]remote.Peer, 0, len(entries))
	for _, entry := range entries {
		if entry.Token != "" {
			peers = append(peers, entry.Peer())
		}
		for _, account := range entry.Accounts {
			if own, listed := entry.AsMember(account.Username); listed {
				peers = append(peers, own.Peer())
			}
		}
	}

	return peers
}

// MemberServer — UN SERVEUR DE LA LISTE FE DE `member`, par son identifiant (`raw` : le chemin, ou le `?server=` de la
// liste des jeux), avec le jeton de SA connexion là-bas ; répond lui-même en cas d'échec — 404 quand il n'est pas dans
// sa liste, même s'il est dans celle d'un autre compte.
func MemberServer(w http.ResponseWriter, registry Registry, member, raw string) (Entry, bool) {
	return resolveServer(w, registry, raw, func(entry Entry) (Entry, bool) { return entry.AsMember(member) })
}

// ExchangeServer — UN SERVEUR JUMELÉ, ou qu'un jumeau nous relaie, par son identifiant ; 404 pour un serveur que seules
// des listes FE connaissent.
func ExchangeServer(w http.ResponseWriter, registry Registry, raw string) (Entry, bool) {
	return resolveServer(w, registry, raw, func(entry Entry) (Entry, bool) {
		entry.Accounts = nil

		return entry, entry.Token != ""
	})
}

// resolveServer — UN serveur du registre par son identifiant, tel que `pick` le rend ; répond lui-même en cas d'échec :
// un registre illisible et un identifiant inconnu n'ont qu'une façon de se dire, quelle que soit la route.
func resolveServer(w http.ResponseWriter, registry Registry, raw string, pick func(Entry) (Entry, bool)) (Entry, bool) {
	wanted, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", "invalid server id")

		return Entry{}, false
	}
	var picked Entry
	_, found, err := registry.Find(func(candidate Entry) bool {
		if candidate.ID != wanted {
			return false
		}
		chosen, ok := pick(candidate)
		if ok {
			picked = chosen
		}

		return ok
	})
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "server_failed", "cannot read the server registry")

		return Entry{}, false
	}
	if !found {
		refuse(w, http.StatusNotFound, "not_found", "unknown server")

		return Entry{}, false
	}

	return picked, true
}

// twinAt — le jumelage direct à cette adresse (pas un serveur qu'un jumeau nous relaie), faux s'il n'y en a pas.
func twinAt(registry Registry, link string) (Entry, bool, error) {
	twins, err := ExchangeServers(registry)
	if err != nil {
		return Entry{}, false, err
	}
	wanted := strings.TrimRight(strings.TrimSpace(link), "/")
	for _, twin := range twins {
		if twin.RelayedBy == "" && strings.TrimRight(twin.Link, "/") == wanted {
			return twin, true, nil
		}
	}

	return Entry{}, false, nil
}

// Known — UN SERVEUR DU REGISTRE TEL QUE LA PAGE LE VOIT, PAS SON JETON : il ouvre le catalogue de quelqu'un d'autre et
// ne sort jamais du kernel ; l'adresse, elle, est ce que quelqu'un a tapé pour l'ajouter, et la page en a besoin pour
// parler directement là-bas.
type Known struct {
	ID   int64  `json:"id"`
	Link string `json:"link"`
	// Code — l'adresse de ses pages dans la page, `/<code>/…`.
	Code     string        `json:"code,omitempty"`
	Hostname string        `json:"hostname"`
	Listing  *KnownListing `json:"listing,omitempty"`
	// Account — mon compte là-bas (la liste FE : une entrée par compte fédéré).
	Account string `json:"account,omitempty"`
	// AccountName — le nom affiché de ce compte là-bas : l'entrée se montre sous lui, jamais sous son identifiant (le
	// porteur, 2026-12-23).
	AccountName string `json:"accountName,omitempty"`
	// RelayedBy — dans la liste des jumelages seulement : le nom du jumeau qui nous relaie ce serveur (chantier 83). Une
	// liste FE n'a pas de serveur relayé.
	RelayedBy string `json:"relayedBy,omitempty"`
	// State — sa dernière réponse, retenue par les copies (chantier 100, idée 1) : `online`, `offline`, `refused`,
	// `peerOutdated` ou `selfOutdated` (une autre version de la fédération, chantier 107), vide tant qu'on ne lui a rien
	// demandé. Dans la liste, sans rien lui demander : la marque verte ou rouge de sa ligne.
	State string `json:"state,omitempty"`
	// Online — il a répondu à l'instant : seulement quand on vient de le lui demander (sa fiche), jamais dans la liste,
	// qui ne demande rien à personne.
	Online *bool `json:"online,omitempty"`
	// Refused — il a répondu, et refuse le jeton : la connexion a échu, ou il l'a révoquée. Ses jeux ne se lisent plus
	// d'ici. Seulement avec Online, pour la même raison.
	Refused bool `json:"refused,omitempty"`
	// Resources — ce qu'il offre à ses émulateurs de bureau, tel qu'il le déclare, relayé sans être relu : une partie
	// lancée chez lui joue avec. Avec Online seulement ; absent s'il ne le déclare pas.
	Resources json.RawMessage `json:"resources,omitempty"`
}

// KnownListing — ce que la copie du listing d'un serveur dit de lui (chantier 15) : sa date, sa version, sa machine, ce
// que notre jeton nous ouvre chez lui, ses jeux par console, et ce que notre accès y laisse lancer (chantier 66). Absent
// tant qu'on n'a pas de copie.
type KnownListing struct {
	UpdatedAt time.Time        `json:"updatedAt"`
	Server    *listing.Server  `json:"server,omitempty"`
	Machine   *listing.Machine `json:"machine,omitempty"`
	Scopes    []string         `json:"scopes"`
	// Consoles — ses jeux par console, comptés par sa copie (2026-11-15) : la bibliothèque d'une console réunit ceux
	// d'ici et les siens, et son bouton « Bibliothèque (N) » les compte sans lire leurs listes.
	Consoles map[string]int `json:"consoles"`
	// Lent — parmi eux, ceux qu'il prête sans les lancer (ses ressources externes, `#808`) : la bibliothèque les retire.
	Lent map[string]int `json:"lent,omitempty"`
	// Disabled — ce qu'il a coupé pour tout son serveur (chantier 66) : la page grise Jouer (« console désactivée »).
	Disabled []string `json:"disabled"`
	// StreamSizes — les tailles du flux que chacune de ses consoles propose (chantier 108) : l'engrenage d'un de ses
	// jeux ne montre qu'elles. Absentes : un serveur d'avant, qui propose l'échelle de la 0.24.1.
	StreamSizes map[string][]string `json:"streamSizes,omitempty"`
	// RelayAllowed — notre accès chez lui nous laisse le relayer à nos appareils (chantier 83).
	RelayAllowed bool `json:"relayAllowed,omitempty"`
}

// ListingOf — l'en-tête de la copie d'un serveur, à la forme de Known ; nul sans copie.
func ListingOf(entry Entry, copies *remote.Copies) *KnownListing {
	header, ok := copies.Header(entry.Peer())
	if !ok {
		return nil
	}
	scopes := header.Scopes
	if scopes == nil {
		scopes = []string{}
	}
	consoles := header.Sections[listing.Roms].Consoles
	if consoles == nil {
		consoles = map[string]int{}
	}
	disabled := header.DisabledConsoles
	if disabled == nil {
		disabled = []string{}
	}

	return &KnownListing{UpdatedAt: header.UpdatedAt, Server: header.Server, Machine: header.Machine, Scopes: scopes,
		Consoles: consoles, Lent: header.Sections[listing.Roms].Lent, Disabled: disabled, StreamSizes: header.StreamSizes,
		RelayAllowed: header.RelayAllowed}
}
