// Package remote parle à un autre serveur GameFlex — chantier 6, revu au
// chantier 15.
//
// Pourquoi ce n'est PAS une storage.Source
// ----------------------------------------
// Une Source est un arbre de dossiers qu'on liste, et que le scanner
// interprète : un nom de dossier donne la console, une extension confirme.
// Un serveur GameFlex, lui, a DÉJÀ fait ce travail — son LISTING rend ses jeux
// classés par console, avec leur UUID, leurs fichiers et leur taille, et avec
// eux ses BIOS, ses cœurs, ses correctifs et ses paramètres.
//
// Le faire passer pour un arbre reviendrait à défaire son classement pour
// que le scanner le refasse, avec deux occasions de tomber sur un désaccord :
// une console qu'il connaît et que nous non, une extension qu'il accepte et
// que nous refusons. Ce serait la deuxième copie d'une même vérité, le
// défaut que ce dépôt passe son temps à retirer.
//
// Donc : son listing se copie tel quel chez nous (copies.go), au format de
// tous les listings. Ce paquet n'est pas un montage, c'est un client.
//
// SMB et WebDAV, eux, sont bien des arbres — ils passent par Source.
package remote

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"golang.org/x/net/http2"

	"gameflex/storage/listing"
)

var (
	// ErrDenied — le jeton n'est pas (ou plus) accepté. À distinguer d'une
	// panne : un serveur injoignable se retente, un jeton révoqué non.
	ErrDenied = errors.New("jeton refusé par le serveur")
	// ErrNoLink — un serveur sans adresse n'est pas un serveur.
	ErrNoLink = errors.New("adresse de serveur manquante")
)

// Server est un serveur GameFlex distant, tel qu'on l'a ajouté : une
// adresse et un jeton.
type Server struct {
	link  string
	token string
	// transfers — ce qui pèse : un listing, un jeu, un BIOS, un émulateur.
	//
	// SANS ÉCHÉANCE : la durée d'un transfert ne se borne pas d'avance. Deux
	// minutes en tout coupaient en route un firmware de 200 Mo ou un émulateur
	// sur une liaison lente (`#998`). C'est le SILENCE qui l'arrête (`transfer`),
	// ou le contexte de l'appelant : le navigateur à qui un jeu se relaie tel
	// quel (`StreamRom`) et qui abandonne.
	transfers *http.Client
	// lister — les LISTES (identité, consoles, date du listing).
	//
	// Court exprès. Elles ne rendent que quelques kilo-octets, et surtout
	// personne ne les abandonnait : `handleFederationDevices` du kernel
	// mobile interroge ses pairs EN SÉRIE sans échéance, donc hors ligne un
	// téléphone attendait jusqu'à deux minutes PAR PAIR avant d'afficher
	// quoi que ce soit (#149, mesuré le 2026-09-17). Le chemin du catalogue
	// s'était déjà fabriqué son propre client à 20 s pour cette raison, en
	// double de celui-ci — c'est cette asymétrie qui disparaît ici.
	lister *http.Client
	// source — la source demandée pour les fichiers (PreferSource) ; vide : celle que le serveur choisit.
	source string
	// caller — qui l'on est (#781, #787) : ce que l'ami montre au propriétaire du jeton, dans la liste des connexions
	// faites avec lui. Vide : on ne se présente pas.
	caller Caller
}

// Caller — qui présente un jeton de compte chez un ami : notre nom (`X-GameFlex-From`), le compte d'ici qui l'a collé
// (`X-GameFlex-Member`), et ce que nous sommes (`X-GameFlex-Kind` : `server` ou `phone`). Pour que son propriétaire
// reconnaisse les siens ; jamais pour autoriser.
type Caller struct {
	Name   string
	Member string
	// MemberName — le nom affiché de ce compte (chantier 100, S5), dans `X-GameFlex-Member-Name` : le titulaire voit
	// « Gino chez gameflex-dev », plus seulement un identifiant.
	MemberName string
	Kind       string
}

// MemberNameHeader — l'en-tête du nom affiché de la personne qui présente un jeton (chantier 100, S5). Un nom n'est pas
// toujours en ASCII, et un navigateur refuse un en-tête qui ne l'est pas : il passe encodé comme un chemin
// (`url.PathEscape`, `encodeURIComponent` dans une page) ; `MemberName` le lit.
const MemberNameHeader = "X-GameFlex-Member-Name"

// MemberName — le nom affiché lu dans `X-GameFlex-Member-Name` ; vide s'il ne se décode pas.
func MemberName(header string) string {
	name, err := url.PathUnescape(header)
	if err != nil {
		return ""
	}

	return name
}

// Identity est ce qu'un serveur dit de lui-même.
type Identity struct {
	// Hostname est le nom qu'il se donne — celui qui s'affichera sous ses
	// jeux.
	Hostname string `json:"hostname"`
	// Identity est le nom du jeton, donc SOUS QUEL NOM il nous connaît.
	Identity string `json:"identity"`
	// Scopes — ce que ce jeton nous ouvre chez lui : « catalog » (son
	// listing, ses fichiers), « devices » (la liste de ses consoles à
	// distance). Jouer chez lui ne passe jamais par ce jeton, mais par celui
	// d'un compte de chez lui (Session).
	Scopes []string `json:"scopes,omitempty"`
}

// New prépare un client. Ne joint rien : c'est Check() qui parle au réseau,
// pour qu'un constructeur ne puisse pas bloquer une interface.
func New(link, token string) (*Server, error) {
	link = strings.TrimRight(strings.TrimSpace(link), "/")
	if link == "" {
		return nil, ErrNoLink
	}
	if _, err := url.Parse(link); err != nil {
		return nil, fmt.Errorf("adresse invalide : %w", err)
	}

	return &Server{
		link:      link,
		token:     strings.TrimSpace(token),
		transfers: &http.Client{Transport: peerTransport},
		// Une liste, elle, arrive vite ou n'arrivera pas : cinq secondes
		// suffisent, et un pair éteint ne retient plus l'affichage.
		lister: &http.Client{Timeout: listTimeout, Transport: peerTransport},
	}, nil
}

// peerTransport — UNE CONNEXION VERS UN PAIR SE VÉRIFIE (le porteur, 2026-12-14, derrière une box 4G à l'île Maurice :
// GameFlex OS ne joignait plus ses serveurs fédérés pendant une demi-heure, quand le navigateur de la même machine les
// joignait). Go garde UNE connexion HTTP/2 par serveur. Coupée en silence en chemin (une traduction d'adresse oubliée,
// une adresse publique qui change), elle reste dans le pool : chaque requête y attend son délai — deux minutes pour
// ouvrir une session, la page de jeu avec elle — et la suivante la reprend, jusqu'à ce que le système l'abandonne.
// Un PING après 15 secondes sans rien recevoir, 10 pour y répondre : morte, elle se ferme en moins d'une demi-minute,
// et la requête d'après en ouvre une neuve. Ce n'est pas un sondage : le PING ne demande rien, il vérifie le fil.
// (`golang.org/x/net/http2` plutôt que `http.HTTP2Config` : le kernel du serveur est encore en Go 1.23.)
var peerTransport = func() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	if h2, err := http2.ConfigureTransports(transport); err == nil {
		h2.ReadIdleTimeout = 15 * time.Second
		h2.PingTimeout = 10 * time.Second
	}

	return transport
}()

// Link est l'adresse telle qu'elle a été saisie, normalisée.
func (server *Server) Link() string { return server.link }

// listTimeout — au-delà, un pair qui ne répond pas ne doit plus retenir une
// liste. Voir le champ `lister` pour le pourquoi.
const listTimeout = 5 * time.Second

// get — un TRANSFERT, que l'appelant lit APRÈS le retour (OpenBios rend
// `response.Body`).
func (server *Server) get(path string) (*http.Response, error) {
	return server.transfer(context.Background(), http.MethodGet, path, nil, nil, quiet)
}

// quiet — LE TEMPS SANS UN OCTET AU BOUT DUQUEL UN TRANSFERT EST ABANDONNÉ. Un
// Wi-Fi perdu, un intermédiaire qui garde sa connexion devant un serveur
// arrêté ne rendent aucune erreur : le téléchargement attendrait sans fin, avec
// toute la file derrière lui.
var quiet = time.Minute

var errQuiet = errors.New("ce serveur ne répond plus")

// transfer — une demande sans échéance dont le silence s'arrête : `first` avant
// le premier octet, `quiet` ensuite. `body` et `extra`, comme sendWith.
func (server *Server) transfer(ctx context.Context, method, path string, body io.Reader, extra http.Header, first time.Duration) (*http.Response, error) {
	ctx, stop := context.WithCancelCause(ctx)
	silence := time.AfterFunc(first, func() { stop(errQuiet) })
	response, err := server.sendWith(ctx, method, path, body, extra, server.transfers)
	silence.Stop()
	if err != nil {
		if errors.Is(context.Cause(ctx), errQuiet) {
			err = errQuiet
		}
		stop(nil)

		return nil, err
	}
	response.Body = &heard{ReadCloser: response.Body, ctx: ctx, stop: stop, silence: silence, limit: first}

	return response, nil
}

// heard — le corps d'une réponse, dont chaque lecture a son silence permis.
// Entre deux lectures, le temps que prend celui qui écrit sur son disque ne
// compte pas.
type heard struct {
	io.ReadCloser
	ctx     context.Context
	stop    context.CancelCauseFunc
	silence *time.Timer
	limit   time.Duration
}

func (body *heard) Read(into []byte) (int, error) {
	body.silence.Reset(body.limit)
	read, err := body.ReadCloser.Read(into)
	body.silence.Stop()
	if read > 0 {
		body.limit = quiet
	}
	if err != nil && errors.Is(context.Cause(body.ctx), errQuiet) {
		err = errQuiet
	}

	return read, err
}

func (body *heard) Close() error {
	body.silence.Stop()
	err := body.ReadCloser.Close()
	body.stop(nil)

	return err
}

// list — une LISTE, bornée court. Tout le reste du paquet passe par ici.
func (server *Server) list(path string) (*http.Response, error) {
	return server.do(path, server.lister)
}

func (server *Server) do(path string, client *http.Client) (*http.Response, error) {
	return server.doContext(context.Background(), path, client)
}

func (server *Server) doContext(ctx context.Context, path string, client *http.Client) (*http.Response, error) {
	return server.send(ctx, http.MethodGet, path, client)
}

// PreferSource — une copie du client qui demande ses fichiers à une source précise (`?source=<id>`, chantier 61) :
// un serveur prête aussi ses ressources externes (`#808`), et un élément peut être dans plusieurs (listing.Item.Sources).
// Vide : la source que le serveur juge la meilleure ; un élément de sa bibliothèque ignore le paramètre.
func (server *Server) PreferSource(id string) *Server {
	copied := *server
	copied.source = strings.TrimSpace(id)

	return &copied
}

func (server *Server) send(ctx context.Context, method, path string, client *http.Client) (*http.Response, error) {
	return server.sendWith(ctx, method, path, nil, nil, client)
}

// sendWith — la même demande, avec un corps, et les en-têtes `extra` : une reprise (`Range`, `If-Range`), dont la réponse est
// alors 206.
func (server *Server) sendWith(ctx context.Context, method, path string, body io.Reader, extra http.Header, client *http.Client) (*http.Response, error) {
	if server.source != "" {
		separator := "?"
		if strings.Contains(path, "?") {
			separator = "&"
		}
		path += separator + "source=" + url.QueryEscape(server.source)
	}
	request, err := http.NewRequestWithContext(ctx, method, server.link+path, body)
	if err != nil {
		return nil, err
	}
	for header := range extra {
		request.Header.Set(header, extra.Get(header))
	}
	request.Header.Set("Authorization", "Bearer "+server.token)
	Announce(request.Header)
	for header, value := range map[string]string{
		"X-GameFlex-From": server.caller.Name, "X-GameFlex-Member": server.caller.Member, "X-GameFlex-Kind": server.caller.Kind,
		MemberNameHeader: url.PathEscape(server.caller.MemberName),
	} {
		if value != "" {
			request.Header.Set(header, value)
		}
	}

	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	if err := peerAnswered(path, response); err != nil {
		response.Body.Close()

		return nil, err
	}

	switch response.StatusCode {
	case http.StatusOK, http.StatusPartialContent:
		return response, nil
	case http.StatusUnauthorized, http.StatusForbidden:
		response.Body.Close()
		return nil, ErrDenied
	default:
		response.Body.Close()
		return nil, &answeredError{code: response.StatusCode, status: response.Status}
	}
}

// answeredError — le serveur a répondu, mais pas 200 : son statut, pour qui
// doit distinguer un 404 (il ne connaît pas) d'une panne.
type answeredError struct {
	code   int
	status string
}

func (e *answeredError) Error() string { return "le serveur a répondu " + e.status }

// notFound — le serveur a répondu 404.
func notFound(err error) bool {
	var answered *answeredError

	return errors.As(err, &answered) && answered.code == http.StatusNotFound
}

// Check confirme que l'adresse ET le jeton sont bons, et rapporte le nom du
// serveur.
//
// Appelée au moment d'AJOUTER un serveur, avant d'enregistrer quoi que ce
// soit : sans elle, une faute de frappe ne se voit qu'au premier scan, sous
// la forme d'une liste vide qui ne dit pas pourquoi.
func (server *Server) Check() (Identity, error) {
	response, err := server.list("/api/v1/federation/identity")
	if err != nil {
		return Identity{}, err
	}
	defer response.Body.Close()

	var envelope struct {
		Data Identity `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return Identity{}, fmt.Errorf("réponse illisible : %w", err)
	}
	if envelope.Data.Hostname == "" {
		// Une réponse 200 sans nom de serveur n'est pas un serveur GameFlex
		// — c'est un portail captif, ou la page d'accueil de quelqu'un.
		return Identity{}, errors.New("ce n'est pas un serveur GameFlex")
	}

	return envelope.Data, nil
}

// Session — une session chez ce serveur, au nom d'un compte de chez lui
// (chantier 20) : celui dont un membre d'ici a collé le jeton, à la place de
// l'identifiant et du mot de passe d'autrefois. La page parle ensuite à l'hôte
// avec elle — son canal, le flux d'une partie —, comme avec n'importe quelle
// connexion de chez lui.
type Session struct {
	Token       string    `json:"token"`
	Username    string    `json:"username"`
	DisplayName string    `json:"displayName"`
	Consoles    []string  `json:"consoles"`
	ExpiresAt   time.Time `json:"expiresAt"`
	// PinRequired — la connexion exige « Mon code PIN de fédération » avant chaque lancement (chantier 107) : la page le
	// demande avant de lancer, et le serveur le juge.
	PinRequired bool `json:"pinRequired"`
}

// OpenSession — échanger le jeton de ce client contre une session chez lui :
// le jeton d'un COMPTE de chez lui, jamais celui du lien, qui n'ouvre que le
// catalogue. ErrDenied s'il le refuse (désactivé, échu, régénéré, compte
// supprimé). Chaque échange compte « une connexion » chez lui, au nom de
// `caller` (nous) — sa liste des connexions faites avec ce jeton (#781).
func (server *Server) OpenSession(caller Caller) (Session, error) {
	named := *server
	named.caller = caller
	response, err := named.send(context.Background(), http.MethodPost, "/api/v1/federation/session", server.lister)
	if err != nil {
		return Session{}, err
	}

	return sessionOf(response)
}

// sessionOf — la session qu'une réponse 200 porte, sa réponse fermée.
func sessionOf(response *http.Response) (Session, error) {
	defer response.Body.Close()

	var envelope struct {
		Data Session `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return Session{}, fmt.Errorf("réponse illisible : %w", err)
	}
	if envelope.Data.Token == "" {
		return Session{}, errors.New("ce serveur n'a pas rendu de session")
	}

	return envelope.Data, nil
}

// RevokeConnection — SE DÉCONNECTER RÉVOQUE LA CONNEXION CHEZ LUI (chantier 100 ; le porteur, 2026-12-07 : « Par
// sécurité je dirais que oui, c'est mieux de révoquer la connexion ») : le jeton de ce client, celui d'un compte de
// chez lui, cesse de valoir là-bas, et les sessions qu'il avait ouvertes avec. ErrDenied s'il ne le connaît plus
// (déjà révoqué, échu, régénéré) : il ne vaut plus, ce qui est le but.
func (server *Server) RevokeConnection() error {
	response, err := server.send(context.Background(), http.MethodPost, "/api/v1/federation/session/revoke", server.lister)
	var answered *answeredError
	if errors.As(err, &answered) && answered.code == http.StatusNoContent {
		return nil
	}
	if err != nil {
		return err
	}
	response.Body.Close()

	return nil
}

// SessionNow — cette session vaut-elle encore chez lui, et que lance son compte
// À L'INSTANT ? Il en juge lui-même (`/api/v1/auth/me`) : un jeton désactivé ou
// un secret changé la tuent avant son échéance, et une console retirée au
// compte doit se voir sur la fiche dès sa prochaine ouverture — pas au prochain
// échange (relevé par la recette du chantier 20). Rend la session, ses
// consoles relues ; faux s'il la refuse ; une erreur s'il ne répond pas.
func (server *Server) SessionNow(session Session) (Session, bool, error) {
	holder := &Server{link: server.link, token: session.Token}
	response, err := holder.send(context.Background(), http.MethodGet, "/api/v1/auth/me", server.lister)
	if errors.Is(err, ErrDenied) {
		return Session{}, false, nil
	}
	if err != nil {
		return Session{}, false, err
	}
	defer response.Body.Close()

	var envelope struct {
		Item struct {
			Consoles *[]string `json:"consoles"`
		} `json:"item"`
	}
	// Une réponse sans consoles garde celles de l'échange : il a répondu, la
	// session vaut.
	if json.NewDecoder(response.Body).Decode(&envelope) == nil && envelope.Item.Consoles != nil {
		session.Consoles = *envelope.Item.Consoles
	}

	return session, true, nil
}

// Device — une console à distance vue chez un serveur fédéré.
//
// Ce type vit dans un paquet nommé `storage`, et ce n'est pas sa place au
// sens strict : une PS5 n'est pas un fichier. Il y vit quand même parce que
// ce paquet EST le client d'un GameFlex distant — l'adresse, le jeton, la
// façon de lire son enveloppe et de nommer ses échecs. En ouvrir un second
// pour une seule route donnerait deux clients à tenir d'accord, et c'est
// exactement ce qu'on évite ailleurs dans ce dépôt.
type Device struct {
	ID               string `json:"id"`
	HostID           string `json:"hostId"`
	HostName         string `json:"hostName"`
	HostType         string `json:"hostType"`
	IPAddress        string `json:"ipAddress"`
	Status           string `json:"status"`
	HasActiveSession bool   `json:"hasActiveSession"`
}

// Devices — les consoles à distance de ce serveur (chantier 9, C9-P2).
//
// Demande une portée que le jeton de catalogue N'A PAS : un serveur qui
// n'accorde que le catalogue répond 403, donc ErrDenied. L'appelant traite ce
// cas comme « ce serveur ne prête pas ses consoles », pas comme une panne —
// c'est une réponse, et elle est définitive tant que le jeton ne change pas.
//
// Un serveur qui ne connaît pas la route répond 404. Ce n'est pas ErrDenied
// et ce n'est pas grave — l'appelant le saute, comme il saute un serveur muet.
func (server *Server) Devices() ([]Device, error) {
	response, err := server.list("/api/v1/federation/remoteplay/devices")
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	var envelope struct {
		Data []Device `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return nil, fmt.Errorf("réponse illisible : %w", err)
	}

	return envelope.Data, nil
}

// Listing — le listing de ce serveur, en UN document (chantier 15) : ce qu'il
// possède, section par section, et dans son en-tête ce que notre jeton nous
// y ouvre (`Scopes`). Un TRANSFERT et non une liste : celui d'une grande
// bibliothèque pèse plusieurs mégaoctets.
func (server *Server) Listing() (listing.Listing, error) {
	response, err := server.get("/api/v1/federation/listing")
	if err != nil {
		return listing.Listing{}, err
	}
	defer response.Body.Close()

	var envelope struct {
		Data listing.Listing `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return listing.Listing{}, fmt.Errorf("listing illisible : %w", err)
	}
	if envelope.Data.Header.Version == 0 {
		// Une réponse 200 sans en-tête n'est pas un listing : un portail
		// captif, ou la page d'accueil de quelqu'un.
		return listing.Listing{}, errors.New("ce serveur n'a pas rendu de listing")
	}

	return envelope.Data, nil
}

// Freshness — de quoi savoir si la copie d'un ami a vieilli, sans la
// re-télécharger (décision 12) : la date de son listing, et ce que notre jeton
// nous ouvre chez lui — une portée accordée ou retirée ne change pas la date.
type Freshness struct {
	UpdatedAt time.Time `json:"updatedAt"`
	Scopes    []string  `json:"scopes"`
	// DisabledConsoles — ce qu'il a coupé pour tout le monde (chantier 66) : elles ne changent pas la date non plus.
	// Nulles : non dites.
	DisabledConsoles *[]string `json:"disabledConsoles,omitempty"`
	// StreamSizes — les tailles du flux de ses consoles (chantier 108) : elles ne changent pas la date non plus. Nulles :
	// non dites (un serveur d'avant).
	StreamSizes *map[string][]string `json:"streamSizes,omitempty"`
	// RelayAllowed, Relayed — le relais de la fédération (chantier 83) : notre accès chez lui le laisse-t-il relayer,
	// et ce qu'il nous relaie. Ils ne changent pas la date non plus. Nuls : non dits.
	RelayAllowed *bool                    `json:"relayAllowed,omitempty"`
	Relayed      *[]listing.RelayedServer `json:"relayed,omitempty"`
}

// ListingUpdated — sa Freshness. Une LISTE, bornée court : un ami éteint ne
// retient pas l'affichage.
func (server *Server) ListingUpdated() (Freshness, error) {
	response, err := server.list("/api/v1/federation/listing/updated")
	if err != nil {
		return Freshness{}, err
	}
	defer response.Body.Close()

	var envelope struct {
		Data Freshness `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return Freshness{}, fmt.Errorf("réponse illisible : %w", err)
	}

	return envelope.Data, nil
}

// LentParams — ce qu'un ami prête d'un émulateur (chantier 15) : ses valeurs
// choisies, ou un de ses préréglages perso. Déclaré ici plutôt qu'importé :
// ce paquet parle le protocole, pas le format des paramètres.
type LentParams struct {
	Name   string         `json:"name"`
	System string         `json:"system"`
	Values map[string]any `json:"values"`
}

// ErrNotLent — ce serveur ne prête pas (ou plus) ce qu'on lui demande : il
// répond 404. Ni un refus de notre jeton, ni une panne.
var ErrNotLent = errors.New("ce serveur ne prête pas cela")

// Params — ce que ce serveur prête d'un émulateur : ses valeurs (`preset`
// vide), ou ce préréglage perso.
func (server *Server) Params(consoleID, emulator, preset string) (LentParams, error) {
	path := "/api/v1/federation/params/" + url.PathEscape(consoleID) + "/" + url.PathEscape(emulator)
	if preset != "" {
		path += "/presets/" + url.PathEscape(preset)
	}
	response, err := server.list(path)
	if err != nil {
		if notFound(err) {
			return LentParams{}, ErrNotLent
		}

		return LentParams{}, err
	}
	defer response.Body.Close()

	var envelope struct {
		Data LentParams `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return LentParams{}, fmt.Errorf("réponse illisible : %w", err)
	}

	return envelope.Data, nil
}

// OpenPatch rend un correctif (chantier 15) : un dossier arrive ZIPPÉ, comme
// un jeu-dossier. L'appelant ferme.
func (server *Server) OpenPatch(consoleID, name string) (io.ReadCloser, error) {
	response, err := server.get(
		"/api/v1/federation/patches/" + url.PathEscape(consoleID) + "/" + url.PathEscape(name),
	)
	if err != nil {
		if notFound(err) {
			return nil, ErrNotLent
		}

		return nil, err
	}

	return response.Body, nil
}

// StreamRom ouvre un jeu pour le RELAYER : la réponse entière, en-têtes
// compris — sa taille et le nom de son fichier voyagent avec lui jusqu'au
// navigateur qui le télécharge (chantier 14). L'appelant ferme le corps.
//
// `ctx` borne le transfert, et lui seul : un navigateur qui abandonne coupe
// aussi la lecture chez le pair. Un jeu en plusieurs fichiers arrive zippé à
// la volée : le navigateur n'en prend qu'un. Entre serveurs, il se copie
// fichier par fichier (`GameOrigin`). `resumed` : où ce navigateur reprend
// (`Range`, resumption).
func (server *Server) StreamRom(ctx context.Context, consoleID, reference string, resumed http.Header) (*http.Response, error) {
	return server.sendWith(ctx, http.MethodGet,
		"/api/v1/federation/roms/"+url.PathEscape(consoleID)+"/"+url.PathEscape(reference),
		nil, resumed, server.transfers,
	)
}

// OpenCore rend le fichier d'un cœur. L'appelant ferme.
//
// `name` est l'identifiant du registre (« fceumm »), pas un nom de fichier :
// c'est le serveur d'en face qui ajoute `_libretro.so`, comme partout ailleurs
// dans ce dépôt. Passer « fceumm_libretro.so » ferait chercher un suffixe
// doublé — l'erreur a coûté une journée le 2026-09-17, voir
// docs/TROUBLESHOOTING.md.
func (server *Server) OpenCore(consoleID, name string) (io.ReadCloser, error) {
	response, err := server.get(
		"/api/v1/federation/cores/" + url.PathEscape(consoleID) + "/" + url.PathEscape(name),
	)
	if err != nil {
		return nil, err
	}

	return response.Body, nil
}

// OpenEmulatorFile rend un FICHIER D'ÉMULATEUR DE BUREAU du pair (chantier 29) :
// l'archive de l'éditeur, sa construction, ou un paquet du téléphone, désigné
// par son nom tel que son listing l'annonce. L'appelant ferme.
func (server *Server) OpenEmulatorFile(consoleID, file string) (io.ReadCloser, error) {
	response, err := server.get(
		"/api/v1/federation/bundles/" + url.PathEscape(consoleID) + "/" + url.PathEscape(file),
	)
	if err != nil {
		return nil, err
	}

	return response.Body, nil
}

// OpenAndroidCore rend la VARIANTE ANDROID d'un cœur (`<nom>_libretro_android.so`,
// arm64), celle que les téléphones chargent (chantier 13, phase 5). Même route
// que OpenCore, `?platform=android` : c'est encore le serveur d'en face qui
// choisit le fichier. L'appelant ferme.
func (server *Server) OpenAndroidCore(consoleID, name string) (io.ReadCloser, error) {
	response, err := server.get(
		"/api/v1/federation/cores/" + url.PathEscape(consoleID) + "/" + url.PathEscape(name) + "?platform=android",
	)
	if err != nil {
		return nil, err
	}

	return response.Body, nil
}

// HasAndroidCore — ce serveur a-t-il la variante Android de ce cœur ? Une
// question COURTE (le client des listes, en HEAD) : un serveur injoignable ne
// doit pas retenir un lancement le temps d'un transfert.
func (server *Server) HasAndroidCore(consoleID, name string) bool {
	request, err := http.NewRequest(http.MethodHead,
		server.link+"/api/v1/federation/cores/"+url.PathEscape(consoleID)+"/"+url.PathEscape(name)+"?platform=android", nil)
	if err != nil {
		return false
	}
	request.Header.Set("Authorization", "Bearer "+server.token)
	Announce(request.Header)
	response, err := server.lister.Do(request)
	if err != nil {
		return false
	}
	response.Body.Close()

	return response.StatusCode == http.StatusOK && peerProtocol(response) == nil
}

// OpenBios rend le contenu d'un BIOS : un dump en dossier (un .bin et ses
// fichiers compagnons) arrive zippé. ErrNotLent s'il ne l'a plus.
func (server *Server) OpenBios(consoleID, name string) (io.ReadCloser, error) {
	response, err := server.get(
		"/api/v1/federation/bios/" + url.PathEscape(consoleID) + "/" + url.PathEscape(name),
	)
	if err != nil {
		if notFound(err) {
			return nil, ErrNotLent
		}

		return nil, err
	}

	return response.Body, nil
}
