package federation

// LES GESTES DU SERVEUR PRINCIPAL CHEZ UN PAIR (chantier 107, point 3), repris de l'écriture du serveur (federation_client.go,
// federation_invitations.go). Un compte d'ici, pour lui seul :
//
//	GET    /api/v1/servers                    sa liste FE (« Changer de serveur »), sans jeton et sans rien demander
//	GET    /api/v1/servers/{id}               un serveur de sa liste, vérifié chez lui à l'instant
//	POST   /api/v1/servers                    rajouter un compte fédéré : {link, username, code}
//	PUT    /api/v1/servers/{id}/account       s'y reconnecter, avec le même compte de là-bas
//	DELETE /api/v1/servers/{id}/account       le retirer de sa liste : la connexion se révoque chez lui
//	GET    /api/v1/servers/{id}/session       une session à son nom là-bas, pour y jouer
//	ANY    /api/v1/servers/{id}/via/{ticket}/… le relais d'un serveur du réseau local, son ticket pour clé (via.go)
//	GET    /api/v1/retrogaming/search          un jeu chez moi et chez les serveurs de sa liste (search.go)
//	GET    /api/v1/retrogaming/search/consoles les consoles qui en ont, serveur par serveur
//
// Un administrateur d'ici :
//
//	GET    /api/v1/exchange/servers           les jumelages (GameFlex EX) et les serveurs qu'ils nous relaient
//	GET    /api/v1/exchange/servers/{id}      un jumeau, vérifié chez lui à l'instant
//	POST   /api/v1/exchange/servers           jumeler par le code de l'autre : {link, code, self}
//	DELETE /api/v1/exchange/servers/{id}      retirer le jumelage, l'autre prévenu
//
// LE JETON NE SORT PAS DU KERNEL : le code s'échange chez le pair contre le jeton de la connexion, qui se range au
// registre ; la page ne reçoit que la session qu'il ouvre (le porteur, 2026-12-17 : le jeton ne se tape ni ne se colle
// plus nulle part).

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"gameflex/storage/remote"
)

// Guard — CE QU'UNE ROUTE DEMANDE À QUI L'APPELLE, que le kernel vérifie avec sa propre garde : un compte d'ici
// (GuardMember : pas une session ouverte chez nous par le jeton d'un pair, qui ne confie pas ici ses jetons chez
// d'autres), un administrateur (GuardAdmin), ou les deux (GuardLocalAdmin). GuardTicket : rien, la route juge son
// ticket elle-même (une WebSocket ne porte pas d'en-tête).
type Guard int

const (
	GuardMember Guard = iota
	GuardAdmin
	GuardLocalAdmin
	GuardTicket
)

// KioskRoute — une route des gestes : son motif (net/http, Go 1.22), sa garde, son handler.
type KioskRoute struct {
	Pattern string
	Guard   Guard
	Handler http.HandlerFunc
}

// Gestures — les gestes du serveur principal sur ce kernel.
type Gestures struct {
	kiosk Kiosk
}

// NewGestures — les gestes de `kiosk`.
func NewGestures(kiosk Kiosk) Gestures {
	return Gestures{kiosk: kiosk}
}

// Routes — LA TABLE DES GESTES, que chaque kernel monte telle quelle sous sa garde.
func (gestures Gestures) Routes() []KioskRoute {
	return []KioskRoute{
		{"GET /api/v1/servers", GuardMember, gestures.Servers},
		{"GET /api/v1/servers/{id}", GuardMember, gestures.Server},
		{"POST /api/v1/servers", GuardMember, gestures.AddAccount},
		{"PUT /api/v1/servers/{id}/account", GuardMember, gestures.SetAccount},
		{"DELETE /api/v1/servers/{id}/account", GuardMember, gestures.ForgetAccount},
		{"GET /api/v1/servers/{id}/session", GuardMember, gestures.Session},
		{"/api/v1/servers/{id}/via/{ticket}/{rest...}", GuardTicket, gestures.Via},
		{"GET /api/v1/retrogaming/search", GuardMember, gestures.Search},
		{"GET /api/v1/retrogaming/search/consoles", GuardMember, gestures.SearchConsoles},
		{"GET /api/v1/exchange/servers", GuardAdmin, gestures.Twins},
		{"GET /api/v1/exchange/servers/{id}", GuardAdmin, gestures.TwinServer},
		{"POST /api/v1/exchange/servers", GuardAdmin, gestures.Twin},
		{"DELETE /api/v1/exchange/servers/{id}", GuardAdmin, gestures.Untwin},
	}
}

// Servers — GET /api/v1/servers : LA LISTE FE DE L'APPELANT, celle de « Changer de serveur » — les serveurs qu'il a
// ajoutés lui-même. Ceux d'un autre compte, et les jumelages, n'y sont pas.
//
// Pourquoi une route plutôt que l'adresse dans l'URL de streaming : la page enverrait alors le jeton de compte de CE
// serveur à l'adresse écrite dans l'URL, et une adresse forgée le récolterait. L'identifiant ne se résout qu'ici.
func (gestures Gestures) Servers(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	registered, err := MemberServers(kiosk, kiosk.Member(r))
	if err != nil {
		refuse(w, http.StatusBadGateway, "server_failed", "cannot read the server registry")

		return
	}
	servers := make([]Known, 0, len(registered))
	for _, entry := range registered {
		servers = append(servers, Known{
			ID: entry.ID, Link: entry.Link, Code: entry.Code, Hostname: entry.Hostname, Listing: ListingOf(entry, kiosk.Copies()),
			Account: entry.Account, AccountName: entry.AccountName, State: kiosk.Copies().State(entry.Peer()),
		})
	}

	writeJSON(w, servers)
}

// Server — GET /api/v1/servers/{id} : CE serveur, vérifié chez lui à l'instant — la date de son listing et ce que le
// jeton nous y ouvre (Copies.Check, sans la minute), et s'il répond. La fiche d'un de ses jeux s'en sert avant Play : un
// serveur éteint, ou qui a révoqué la connexion, ne lance rien — et le dit (relevé par le porteur le 2026-10-13). Un
// refus du jeton est une réponse : il répond, et ne nous ouvre plus rien.
func (gestures Gestures) Server(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	// LA FICHE D'UN SERVEUR RELIT LE REGISTRE (chantier 106) : la page y écrit directement (son nom, changé), et la
	// mémoire du kernel le montrerait encore sous l'ancien. Une relecture par ouverture de sa fiche.
	kiosk.Forget()
	entry, ok := MemberServer(w, kiosk, kiosk.Member(r), r.PathValue("id"))
	if !ok {
		return
	}
	writeJSON(w, checkedKnown(kiosk, entry, Known{Account: entry.Account, AccountName: entry.AccountName}))
}

// checkedKnown — un serveur demandé à l'instant : `known` complété de ce que sa copie dit, et de sa réponse.
func checkedKnown(kiosk Kiosk, entry Entry, known Known) Known {
	_, err := kiosk.Copies().Check(entry.Peer())
	refused := errors.Is(err, remote.ErrDenied)
	// Un serveur d'une autre version a répondu lui aussi : sa ligne dit lequel mettre à jour (State).
	online := err == nil || refused || remote.Outdated(err) != ""
	known.ID, known.Link, known.Code, known.Hostname = entry.ID, entry.Link, entry.Code, entry.Hostname
	known.Listing, known.Online, known.Refused = ListingOf(entry, kiosk.Copies()), &online, refused
	known.State = kiosk.Copies().State(entry.Peer())
	if online {
		if resources, ok := remote.PeerResources(entry.Peer()); ok {
			known.Resources = resources
		}
	}

	return known
}

// accountAccess — l'accès d'un compte d'ici à son compte chez un serveur (« Rajouter un compte fédéré ») : l'adresse,
// son nom là-bas et les six chiffres du code de son « Fédérer mon compte ». Rien d'autre (le porteur, 2026-12-23) : ni
// OTP, ni durée, ni jeton collé.
type accountAccess struct {
	Link     string `json:"link"`
	Code     string `json:"code"`
	Username string `json:"username"`
}

// openedAccess — un accès essayé chez le serveur : son jeton, la session qu'il a ouverte, et le nom que le serveur se
// donne.
type openedAccess struct {
	client   *remote.Server
	token    string
	session  remote.Session
	hostname string
}

// openAccess — ÉCHANGER L'ACCÈS ET L'ESSAYER chez le serveur `link` : le code s'échange chez lui contre le jeton, qui ne
// passe ainsi jamais par la page ; le jeton ouvre une session au nom du compte — un jeton refusé ne se garde pas, et le
// dit tout de suite. Répond lui-même en cas d'échec.
func (gestures Gestures) openAccess(w http.ResponseWriter, member, link string, access accountAccess) (openedAccess, bool) {
	kiosk := gestures.kiosk
	typed, username := strings.TrimSpace(access.Code), strings.TrimSpace(access.Username)
	if typed == "" || username == "" {
		refuse(w, http.StatusBadRequest, "bad_request", "a username and a pairing code are required")

		return openedAccess{}, false
	}
	var token string
	code, err := remote.PairingCode(typed)
	if err == nil {
		token, err = remote.RedeemAccountCode(link, code, username, kiosk.Caller("").Name)
	}
	if RefuseInvitation(w, err) {
		return openedAccess{}, false
	}
	if err != nil {
		refuse(w, http.StatusBadGateway, "serverUnreachable", "this server did not answer")

		return openedAccess{}, false
	}

	client, err := remote.New(link, token)
	if err != nil {
		refuse(w, http.StatusBadRequest, "peer_failed", err.Error())

		return openedAccess{}, false
	}
	session, err := client.OpenSession(kiosk.Caller(member))
	if refuseOutdated(w, err) {
		return openedAccess{}, false
	}
	if errors.Is(err, remote.ErrDenied) {
		refuse(w, http.StatusForbidden, "accountRefused", "this server refused this token")

		return openedAccess{}, false
	}
	if err != nil {
		refuse(w, http.StatusBadGateway, "serverUnreachable", "this server did not answer")

		return openedAccess{}, false
	}
	// Le nom qu'il se donne (chantier 106) : sa liste le montre sous ce nom. Une sonde qui échoue après une session
	// ouverte ne refuse rien : son adresse le nomme.
	hostname := client.Link()
	if identity, err := client.Check(); err == nil && identity.Hostname != "" {
		hostname = identity.Hostname
	}

	return openedAccess{client: client, token: token, session: session, hostname: hostname}, true
}

// AddAccount — POST /api/v1/servers {link, username, code} : RAJOUTER UN COMPTE FÉDÉRÉ À MA LISTE FE (le porteur,
// 2026-12-16 : « ça devrait être l'utilisateur lui-même qui rajoute ses serveurs au lieu que ça soit l'admin »). Tout
// compte d'ici le peut, pour lui seul. L'accès vient de son compte là-bas : son nom et le code de son « Fédérer mon
// compte ». Il s'essaie chez le serveur (openAccess), puis se range au registre avec le nom de son compte là-bas — UNE
// ENTRÉE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23) : un autre compte du même serveur en est une autre ; la copie de ce
// que ce compte voit se prend tout de suite, et la session ouverte sert à la première partie. Déjà dans sa liste,
// l'entrée prend le nouvel accès.
func (gestures Gestures) AddAccount(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	var access accountAccess
	if err := json.NewDecoder(r.Body).Decode(&access); err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", "invalid body")

		return
	}
	link, err := remote.NormalizeLink(access.Link)
	if err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", "a link is required")

		return
	}
	member := kiosk.Member(r)
	opened, ok := gestures.openAccess(w, member, link, access)
	if !ok {
		return
	}

	added, err := kiosk.AddAccount(member, Account{Link: opened.client.Link(), Hostname: opened.hostname, Token: opened.token,
		Account: opened.session.Username, AccountName: opened.session.DisplayName})
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot keep your access: "+err.Error())

		return
	}
	kiosk.Forget()
	entry := Entry{ID: added.ID, Link: added.Link, Code: added.Code, Hostname: added.Hostname, Token: opened.token,
		Member: member, Account: opened.session.Username, AccountName: added.AccountName}
	kiosk.Sessions().Hold(entry.ID, member, opened.token, opened.session)
	_, _ = kiosk.Copies().Refresh(entry.Peer())
	slog.Info("a member added a server to their list", "member", member, "server", entry.Link, "account", entry.Account)

	writeStatus(w, http.StatusCreated, Known{ID: entry.ID, Link: entry.Link, Code: entry.Code, Hostname: entry.Hostname,
		Listing: ListingOf(entry, kiosk.Copies()), Account: entry.Account, AccountName: entry.AccountName,
		State: kiosk.Copies().State(entry.Peer())})
}

// SetAccount — PUT /api/v1/servers/{id}/account {username, code} : SE RECONNECTER à un compte fédéré de ma liste, quand
// sa connexion a été révoquée — le même accès qu'à l'ajout (openAccess), à l'adresse de l'entrée, avec SON compte : un
// autre compte de là-bas est une autre entrée (409 `otherAccount`, sans rien échanger).
func (gestures Gestures) SetAccount(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	member := kiosk.Member(r)
	entry, ok := MemberServer(w, kiosk, member, r.PathValue("id"))
	if !ok {
		return
	}
	var access accountAccess
	if err := json.NewDecoder(r.Body).Decode(&access); err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", "invalid body")

		return
	}
	if entry.Account != "" && !strings.EqualFold(strings.TrimSpace(access.Username), entry.Account) {
		refuse(w, http.StatusConflict, "otherAccount", "this entry plays with another account of this server")

		return
	}
	opened, ok := gestures.openAccess(w, member, entry.Link, access)
	if !ok {
		return
	}

	err := kiosk.SetAccount(member, entry.ID, Account{Token: opened.token, Account: opened.session.Username,
		AccountName: opened.session.DisplayName})
	if errors.Is(err, ErrOtherAccount) {
		refuse(w, http.StatusConflict, "otherAccount", "this entry plays with another account of this server")

		return
	}
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot keep your token: "+err.Error())

		return
	}
	kiosk.Forget()
	kiosk.Sessions().Hold(entry.ID, member, opened.token, opened.session)
	entry.Token = opened.token
	_, _ = kiosk.Copies().Refresh(entry.Peer())

	writeJSON(w, gestures.sessionWithVia(entry, member, opened.session))
}

// ForgetAccount — DELETE /api/v1/servers/{id}/account : RETIRER CE SERVEUR DE MA LISTE FE — la copie de ce qu'il me
// montrait part avec lui.
//
// LA CONNEXION SE RÉVOQUE CHEZ LUI (chantier 100 ; le porteur, 2026-12-07 : « Par sécurité je dirais que oui, c'est
// mieux de révoquer la connexion »), puis le jeton s'oublie ici. Un serveur qui ne répond pas n'empêche pas de se
// déconnecter : le jeton s'oublie quand même, et la réponse le dit (`revoked: false`) — la page avertit que la
// connexion vaut encore là-bas, jusqu'à ce qu'on l'y supprime.
func (gestures Gestures) ForgetAccount(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	member := kiosk.Member(r)
	entry, ok := MemberServer(w, kiosk, member, r.PathValue("id"))
	if !ok {
		return
	}
	token, err := kiosk.AccountToken(member, entry.ID)
	if errors.Is(err, ErrNoAccount) {
		refuse(w, http.StatusNotFound, "noFederatedAccount", "no token of yours for this server")

		return
	}
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot forget your token: "+err.Error())

		return
	}
	revoked := revokeConnection(entry.Link, token)
	if err := kiosk.ForgetAccount(member, entry.ID); err != nil && !errors.Is(err, ErrNoAccount) {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot forget your token: "+err.Error())

		return
	}
	kiosk.Sessions().Forget(entry.ID, member)
	// Le registre relu emporte la copie de ce qu'il me montrait.
	kiosk.Forget()
	_, _ = kiosk.Servers()

	writeJSON(w, map[string]bool{"revoked": revoked})
}

// revokeConnection — révoquer chez ce serveur la connexion de ce jeton (remote.RevokeConnection). Vrai si elle ne vaut
// plus là-bas : révoquée, ou déjà inconnue de lui.
func revokeConnection(link, token string) bool {
	client, err := remote.New(link, token)
	if err == nil {
		err = client.RevokeConnection()
	}
	if err != nil && !errors.Is(err, remote.ErrDenied) {
		slog.Warn("la connexion n'a pas pu être révoquée chez le serveur fédéré", "server", link, "error", err)

		return false
	}

	return true
}

// Session — GET /api/v1/servers/{id}/session (chantier 20) : une session chez ce serveur, au nom du compte de
// l'APPELANT là-bas — celui dont il a obtenu le jeton. Sans jeton, 404 `noFederatedAccount` : la page montre le
// formulaire pour s'y connecter, et les jeux de ce serveur restent à voir et à télécharger.
//
// Le jeton ne sort pas d'ici ; la session, si : la page en a besoin pour parler à l'hôte (son canal, le flux d'une
// partie).
func (gestures Gestures) Session(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	member := kiosk.Member(r)
	entry, ok := MemberServer(w, kiosk, member, r.PathValue("id"))
	if !ok {
		return
	}
	token, err := kiosk.AccountToken(member, entry.ID)
	if errors.Is(err, ErrNoAccount) {
		refuse(w, http.StatusNotFound, "noFederatedAccount", "no token of yours for this server")

		return
	}
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot read your token: "+err.Error())

		return
	}

	session, err := kiosk.Sessions().At(entry.ID, entry.Link, member, token, kiosk.Caller(member))
	if refuseOutdated(w, err) {
		return
	}
	if errors.Is(err, remote.ErrDenied) {
		refuse(w, http.StatusForbidden, "accountRefused", "this server refused your token")

		return
	}
	if err != nil {
		refuse(w, http.StatusBadGateway, "serverUnreachable", "this server did not answer")

		return
	}
	kiosk.Copies().Heard(entry.Peer())

	writeJSON(w, gestures.sessionWithVia(entry, member, session))
}

// relayedSession — une session chez un serveur fédéré, et le chemin de relais par lequel la page lui parle quand son
// adresse est du réseau local (ViaPath) ; absent sinon : la page lui parle directement.
type relayedSession struct {
	remote.Session
	Via string `json:"via,omitempty"`
}

func (gestures Gestures) sessionWithVia(entry Entry, member string, session remote.Session) relayedSession {
	return relayedSession{Session: session, Via: ViaPath(gestures.kiosk.ViaSecret(), entry, member, session.ExpiresAt)}
}

// Twins — GET /api/v1/exchange/servers : LES JUMELAGES (GameFlex EX) et les serveurs qu'ils nous relaient, à
// l'administrateur — ce que ses pages d'échange (le stockage d'un pair, ses correctifs, ses paramètres, ses fournisseurs
// de métadonnées) listent. Comme la liste FE, sans jeton et sans rien demander à personne.
func (gestures Gestures) Twins(w http.ResponseWriter, _ *http.Request) {
	kiosk := gestures.kiosk
	twins, err := ExchangeServers(kiosk)
	if err != nil {
		refuse(w, http.StatusBadGateway, "server_failed", "cannot read the server registry")

		return
	}
	servers := make([]Known, 0, len(twins))
	for _, entry := range twins {
		servers = append(servers, Known{
			ID: entry.ID, Link: entry.Link, Code: entry.Code, Hostname: entry.Hostname, Listing: ListingOf(entry, kiosk.Copies()),
			RelayedBy: entry.RelayedBy, State: kiosk.Copies().State(entry.Peer()),
		})
	}

	writeJSON(w, servers)
}

// TwinServer — GET /api/v1/exchange/servers/{id} : CE jumeau, vérifié chez lui à l'instant — ce que son accès nous
// ouvre et s'il répond (Server, pour le jumelage).
func (gestures Gestures) TwinServer(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	kiosk.Forget()
	entry, ok := ExchangeServer(w, kiosk, r.PathValue("id"))
	if !ok {
		return
	}
	writeJSON(w, checkedKnown(kiosk, entry, Known{RelayedBy: entry.RelayedBy}))
}

// Twin — POST /api/v1/exchange/servers {link, code, self} : JUMELER CE SERVEUR À UN AUTRE (GameFlex EX ; le porteur,
// 2026-12-16 : « On fait le jumelage qu'une seule fois et les 2 serveurs se partagent les contenus »). L'administrateur
// tape le code d'appairage que l'autre montre, avec son adresse (tapée, ou choisie parmi les serveurs du réseau local) ;
// `self` : notre adresse, celle que l'autre joindra — celle que la page partage (useShareOrigin).
//
//  1. le registre crée notre moitié en attente : l'accès que nous délivrons à l'autre ;
//  2. le code s'échange chez l'autre avec cette moitié et notre adresse : il nous range, et rend la sienne ;
//  3. la sonde, avec le jeton reçu : son nom ;
//  4. le registre range l'autre avec son jeton, et y rattache notre moitié.
//
// Un échange refusé retire notre moitié en attente. Un serveur déjà jumelé est refusé AVANT l'échange : le code n'est
// pas perdu. La réponse : le serveur rangé (`{id, link, code, hostname}`).
func (gestures Gestures) Twin(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	var body struct {
		Link string `json:"link"`
		Code string `json:"code"`
		Self string `json:"self"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", "invalid body")

		return
	}
	link, err := remote.NormalizeLink(body.Link)
	var code, self string
	if err == nil {
		code, err = remote.PairingCode(body.Code)
	}
	if err == nil {
		self, err = remote.NormalizeLink(body.Self)
	}
	if RefuseInvitation(w, err) {
		return
	}
	if err != nil {
		refuse(w, http.StatusBadRequest, "bad_request", err.Error())

		return
	}
	if _, twinned, err := twinAt(kiosk, link); err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot read the server list: "+err.Error())

		return
	} else if twinned {
		refuse(w, http.StatusConflict, "alreadyRegistered", "this server is already twinned")

		return
	}

	pending, half, err := kiosk.PendingTwin(link)
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot create our half: "+err.Error())

		return
	}
	distant, err := remote.New(link, "")
	var redeemed remote.Redeemed
	if err == nil {
		redeemed, err = distant.Redeem(code, remote.InvitationFederation, "", kiosk.Caller(""), remote.Twin{Link: self, Token: half})
	}
	if err != nil {
		// Le meilleur effort : le registre retire de toute façon une moitié en attente à son prochain démarrage.
		if dropped := kiosk.DropPendingTwin(pending); dropped != nil {
			slog.Warn("pending twin not dropped", "id", pending, "error", dropped)
		}
		if !RefuseInvitation(w, err) {
			refuse(w, http.StatusBadGateway, "peer_failed", err.Error())
		}

		return
	}

	// La sonde, avec le jeton qui vient de naître. L'échange a eu lieu : une sonde qui échoue ne perd pas le jumelage, il
	// se range sous le nom que l'échange a rendu.
	identity := remote.Identity{Hostname: redeemed.Hostname, Identity: redeemed.Identity}
	if probe, err := remote.New(link, redeemed.Token); err == nil {
		if seen, err := probe.Check(); err == nil {
			identity = seen
		}
	}
	ranged, err := kiosk.CompleteTwin(pending, link, redeemed.Token, identity)
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot range the twin: "+err.Error())

		return
	}
	kiosk.Forget()
	slog.Info("twinned", "with", identity.Hostname, "link", link)
	writeStatus(w, http.StatusCreated, Known{ID: ranged.ID, Link: ranged.Link, Code: ranged.Code, Hostname: ranged.Hostname})
}

// Untwin — DELETE /api/v1/exchange/servers/{id} : RETIRER LE JUMELAGE. L'autre est prévenu d'abord, avec le jeton qu'il
// nous avait délivré : il retire chez lui les deux moitiés ; qu'il ne réponde pas n'empêche pas de le retirer ici. Un
// serveur qu'un compte garde dans sa liste FE reste connu, sans jumelage.
func (gestures Gestures) Untwin(w http.ResponseWriter, r *http.Request) {
	kiosk := gestures.kiosk
	twins, err := ExchangeServers(kiosk)
	if err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot read the server list: "+err.Error())

		return
	}
	id := r.PathValue("id")
	var twin *Entry
	for index := range twins {
		if twins[index].RelayedBy == "" && strconv.FormatInt(twins[index].ID, 10) == id {
			twin = &twins[index]
		}
	}
	if twin == nil {
		refuse(w, http.StatusNotFound, "not_found", "no twin with this id")

		return
	}
	if distant, err := remote.New(twin.Link, twin.Token); err == nil {
		if err := distant.Untwin(); err != nil {
			slog.Warn("the twin was not told", "server", twin.Hostname, "error", err)
		}
	}
	if err := kiosk.Untwin(twin.ID); err != nil {
		refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot remove the twin: "+err.Error())

		return
	}
	kiosk.Forget()
	slog.Info("untwinned", "server", twin.Hostname)
	w.WriteHeader(http.StatusNoContent)
}

// refuseOutdated — UN PAIR D'UNE AUTRE VERSION, lue sur sa réponse (remote.CheckProtocol, à chaque lecture) : 409 et le
// côté à mettre à jour (`peerOutdated`, `selfOutdated`), que la page traduit. Il a répondu : jamais « il ne répond pas ».
func refuseOutdated(w http.ResponseWriter, err error) bool {
	return remote.Outdated(err) != "" && RefuseInvitation(w, err)
}

// RefuseInvitation — un échec d'échange dit à la page, par un code qu'elle traduit (remote.RefusalCode) ; le QR du lien
// d'un compte s'en sert aussi. Faux quand ce n'en est pas un.
func RefuseInvitation(w http.ResponseWriter, err error) bool {
	status, code, ok := remote.RefusalCode(err)
	if ok {
		refuse(w, status, code, err.Error())
	}

	return ok
}
