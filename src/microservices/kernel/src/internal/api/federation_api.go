// Surface fédérée — chantier 6, revue aux chantiers 15 et 20.
//
// Ce que voit quelqu'un qui n'a PAS de compte ici, et qui présente un jeton
// de catalogue : le LISTING de ce serveur (ses jeux, ses BIOS, ses cœurs, ses
// correctifs, ses paramètres), sa date, les fichiers qu'il annonce, et les
// fiches de ses jeux, en lecture (chantier 57). Pas de
// session, pas de sauvegarde, pas de stockage, pas d'administration. C'est le
// LIEN entre deux serveurs, « comme avant » (le porteur, 2026-10-21).
//
// À PART, une seule porte de plus (chantier 20) : un membre de l'autre serveur
// qui a un COMPTE ici y joue sous ce compte. Son serveur échange le jeton de ce
// compte — que le membre a recopié de son profil d'ici et collé là-bas, à la
// place de l'identifiant et du mot de passe d'autrefois — contre une session à
// son nom (handleFederationSession). Le jeton de catalogue n'y ouvre rien.
//
// Pourquoi une famille de routes séparée plutôt qu'un middleware de plus sur
// /api/v1/retrogaming : parce que la liste de ce qui est ouvert doit se lire
// d'un coup d'oeil. Un jeton greffé sur le routeur existant s'ouvrirait à
// tout ce qu'on y ajouterait ensuite, sans que personne ne l'ait décidé —
// c'est exactement comme ça que /api/v1/remoteplay s'est retrouvé sans
// authentification du tout pendant des mois.
//
// Le fichier lui-même est servi par les MÊMES fonctions que le chemin
// authentifié (retro_files) : une seule façon de résoudre un jeu, donc pas
// de second résolveur qui divergerait — y compris sur le cas du jeu-dossier
// zippé à la volée.
package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"gameflex/resources"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/retro_files"
	"gameflex/metadata"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// federationIdentity — ce qu'un client apprend du serveur avant même
// d'afficher quoi que ce soit : comment il s'appelle, sous quel nom il nous
// connaît, et ce que son jeton lui ouvre ici. Ce dernier point dit à
// l'ami s'il peut lancer nos jeux chez nous (« devices », chantier 15).
type federationIdentity struct {
	Hostname string   `json:"hostname"`
	Identity string   `json:"identity"`
	Scopes   []string `json:"scopes"`
}

// tokenLabelKey — l'identité du porteur, posée sur la requête par le
// middleware pour que les handlers n'aient pas à re-vérifier.
type tokenLabelKey struct{}

// tokenScopesKey — ce que le porteur a le droit de faire.
type tokenScopesKey struct{}

// tokenConsolesKey — ce que l'accès du porteur laisse lancer (chantier 66).
type tokenConsolesKey struct{}

// tokenRelayAllowedKey, tokenRelayedKey — le relais de la fédération par cet accès (chantier 83, federation_relay.go).
type tokenRelayAllowedKey struct{}
type tokenRelayedKey struct{}

// scopeCatalog — lire le catalogue et télécharger un jeu ou un BIOS. La
// seule portée qui existe, et le service d'identité n'en accorde pas
// d'autre.
//
// Elle est VÉRIFIÉE ici plutôt que déduite du fait qu'aucune autre route ne
// soit montée sous ce préfixe. La différence compte le jour où quelqu'un
// ajoutera une route à ce routeur sans se demander à qui il l'ouvre : sans
// portée exigée, elle serait ouverte à tous les porteurs par le seul fait
// d'avoir été écrite là.
const scopeCatalog = "catalog"

// LA PORTÉE `devices` EST PARTIE (chantier 66) : les consoles Remote Play se voient avec le catalogue, et y jouer suit
// les consoles de l'accès (consoleRefusal) — ce que l'interrupteur « Partager aussi les consoles » ne disait pas.

// scopeMetadataProviders — PARTAGER MES FOURNISSEURS DE MÉTADONNÉES (chantier 57, `#719` ; le porteur, 2026-11-15 :
// « En plus de partager les jeux et consoles on propose de partager les fournisseurs metadata. Comme ça si je partage
// à moi-même il n'y a pas de risques d'abus de quota »). Sans elle, ce serveur ne prête que les fiches de ses jeux ;
// avec elle, sa recherche interroge aussi ses comptes (IGDB, SteamGridDB) pour un titre qu'il n'a pas, et relit le jeu
// d'un de ses fournisseurs pour le porteur du jeton. Ses clés ne sortent jamais. Séparée de scopeCatalog pour la même
// raison : coupée par défaut, et aucun jeton déjà distribué ne s'élargit sans qu'on le décide.
const scopeMetadataProviders = "metadata-providers"

// verifiedToken — ce que le service d'identité rend d'un jeton valide.
type verifiedToken struct {
	Label  string
	Scopes string
	// Consoles — ce que cet accès laisse lancer (chantier 66).
	Consoles []string
	// RelayAllowed, RelayedServers — le relais de la fédération (chantier 83, federation_relay.go).
	RelayAllowed   bool
	RelayedServers []int64
}

// verifyFederationToken demande au service d'identité si ce jeton existe.
//
// Aucun cache, volontairement : une révocation doit mordre tout de suite.
// Le coût est un aller-retour local par requête, contre un téléchargement
// de plusieurs mégaoctets — il ne se mesure pas.
//
// SEUL UN 401 EST UN REFUS (chantier 20). Toute autre réponse du service
// d'identité est une panne, et se dit comme telle : l'autre serveur lisait
// sinon un refus de son jeton à la moindre panne d'ici, et effaçait sa copie
// de notre catalogue (remote.Copies.failed).
func (server *Server) verifyFederationToken(token string) (verifiedToken, error) {
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return verifiedToken{}, errors.New("federation is not configured")
	}

	response, err := server.identityRelay("/internal/federation/verify", token)
	if err != nil {
		return verifiedToken{}, err
	}
	defer response.Body.Close()

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		return verifiedToken{}, errFederationDenied
	default:
		return verifiedToken{}, errors.New("identity service answered " + response.Status)
	}

	var decoded struct {
		Item struct {
			Label          string   `json:"label"`
			Scopes         string   `json:"scopes"`
			Consoles       []string `json:"consoles"`
			RelayAllowed   bool     `json:"relay_allowed"`
			RelayedServers []int64  `json:"relayed_servers"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		return verifiedToken{}, err
	}
	return verifiedToken{Label: decoded.Item.Label, Scopes: decoded.Item.Scopes, Consoles: decoded.Item.Consoles,
		RelayAllowed: decoded.Item.RelayAllowed, RelayedServers: decoded.Item.RelayedServers}, nil
}

// identityRelay — porter un jeton à une route interne du service d'identité.
func (server *Server) identityRelay(path, token string) (*http.Response, error) {
	return server.identityPost(path, map[string]string{"token": token})
}

// identityPost — un corps JSON à une route interne du service d'identité.
func (server *Server) identityPost(path string, body any) (*http.Response, error) {
	payload, _ := json.Marshal(body)
	request, err := http.NewRequest(http.MethodPost, server.config.CredentialURL+path, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)

	return (&http.Client{Timeout: 5 * time.Second}).Do(request)
}

var errFederationDenied = errors.New("invalid catalogue token")

// federationCORS — cette surface est faite pour être appelée D'AILLEURS.
//
// C'est toute sa raison d'être : le client est le GameFlex de quelqu'un
// d'autre, donc une autre origine. Sans en-têtes CORS, un navigateur (ou la
// WebView de l'application) refuse la réponse avant même de la lire, et
// l'erreur qu'il rapporte ne parle jamais du jeton — on cherche du mauvais
// côté pendant une heure.
//
// Origine libre et AUCUN cookie : l'autorisation tient entièrement dans le
// jeton porté par l'en-tête Authorization. Rien ici ne dépend de l'identité
// ambiante du navigateur, donc rien à protéger contre une requête forgée par
// un site tiers — il n'obtiendrait que ce qu'il a déjà, à savoir un jeton
// qu'il faudrait lui avoir donné.
//
// CE QUE CETTE SURFACE DEMANDE, dit ici ; c'est la sortie du kernel qui a le
// dernier mot (normalizeCORS, api.go). Le POST et les en-têtes X-GameFlex-* :
// `/session` et `/redeem`, qu'appelle aussi une page, le client de la
// fédération (chantier 100). Les routes du catalogue restent en lecture seule
// par leur routage, pas par ces en-têtes.
func federationCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-GameFlex-Access, X-GameFlex-From, X-GameFlex-Member, X-GameFlex-Member-Name, X-GameFlex-Kind")
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS")
		// Le pré-vol n'a pas de jeton à présenter : il demande la permission
		// de poser la question, pas la réponse. Le laisser traverser
		// l'authentification le ferait échouer en 401, et le navigateur
		// n'enverrait jamais la vraie requête.
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// federationAuth — le jeton arrive comme un Bearer, comme partout ailleurs.
// Il n'est PAS un JWT et ne doit jamais être confondu avec un : c'est
// pourquoi il ne passe pas par auth.Middleware.
func (server *Server) federationAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := auth.BearerToken(r)
		if token == "" {
			writeErrorCode(w, http.StatusUnauthorized, "token_refused", "missing catalogue token")
			return
		}

		verified, err := server.verifyFederationToken(token)
		if errors.Is(err, errFederationDenied) {
			writeErrorCode(w, http.StatusUnauthorized, "token_refused", "invalid catalogue token")
			return
		}
		if err != nil {
			writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot verify catalogue token: "+err.Error())
			return
		}

		ctx := context.WithValue(r.Context(), tokenLabelKey{}, verified.Label)
		ctx = context.WithValue(ctx, tokenScopesKey{}, verified.Scopes)
		ctx = context.WithValue(ctx, tokenConsolesKey{}, verified.Consoles)
		ctx = context.WithValue(ctx, tokenRelayAllowedKey{}, verified.RelayAllowed)
		ctx = context.WithValue(ctx, tokenRelayedKey{}, verified.RelayedServers)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// handleFederationIdentity — GET /api/v1/federation/identity.
// Appelée par le formulaire d'ajout de serveur : elle confirme que le jeton
// est bon ET rapporte le nom du serveur, pour qu'une faute de frappe se voie
// tout de suite au lieu d'attendre le premier scan.
func (server *Server) handleFederationIdentity(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, federationIdentity{
		Hostname: server.federationHostname(),
		Identity: tokenLabelOf(r),
		Scopes:   scopesOf(r),
	})
}

// handleFederationListing — GET /api/v1/federation/listing (chantier 15).
//
// LE LISTING DE CE SERVEUR, EN UN DOCUMENT : ce que l'ami copie chez lui à
// notre ajout, et re-télécharge quand sa date avance. Il remplace les trois
// listes construites à la volée (`/catalog`, `/storage/cores`,
// `/storage/bios`), supprimées. Dans l'en-tête, ce que SON jeton lui ouvre
// ici : c'est par là qu'il sait s'il peut lancer nos jeux chez nous.
func (server *Server) handleFederationListing(w http.ResponseWriter, r *http.Request) {
	served, err := server.friendListing(r)
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

		return
	}

	writeJSON(w, http.StatusOK, served)
}

// handleFederationListingHeader — GET /api/v1/federation/listing/header (chantier 100, S7) : l'en-tête du même listing,
// sans ses jeux. Le client de la fédération n'a pas de copie à tenir : il lit ses jeux console par console (S3), et de
// l'en-tête ce qu'un kernel lit de sa copie (le nombre de jeux par console, ce que l'accès laisse lancer, ce qui est
// coupé). Le listing complet porte chaque jeu : plusieurs Mo, qu'un téléviseur relirait à chaque ouverture.
func (server *Server) handleFederationListingHeader(w http.ResponseWriter, r *http.Request) {
	served, err := server.friendListing(r)
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

		return
	}

	writeJSON(w, http.StatusOK, served.Header)
}

// friendListing — le listing tel qu'un porteur de jeton le reçoit : servedListing, sa date, et le relais (chantier 83 :
// l'accès du porteur le laisse-t-il nous relayer à ses appareils, et ce qu'on lui relaie).
func (server *Server) friendListing(r *http.Request) (listing.Listing, error) {
	served, err := server.servedListing(r)
	if err != nil {
		return listing.Listing{}, err
	}
	server.withFreshness(&served)
	served.Header.RelayAllowed, _ = r.Context().Value(tokenRelayAllowedKey{}).(bool)
	served.Header.Relayed = server.relayedFor(r)

	return served, nil
}

// servedListing — le listing tel que le porteur d'un jeton le lit : la bibliothèque, les disques internes (chantier 23)
// et ce que les seules ressources externes portent (`#808`) ne font qu'un, avec ce que son jeton lui ouvre ici.
func (server *Server) servedListing(r *http.Request) (listing.Listing, error) {
	server.ensureSelf()
	served, err := listing.Load(listingCacheDir, listing.SelfKey)
	if err != nil {
		return listing.Listing{}, err
	}
	served.Header.Scopes = scopesOf(r)
	served.Header.Consoles, served.Header.DisabledConsoles = server.consolesFor(r)
	server.withInternalDisks(r.Context(), &served)
	server.withResources(&served)

	return served, nil
}

// handleFederationGames — GET /api/v1/federation/games/{consoleId}?q= (chantier 100, S3) : les jeux d'une console,
// MIS EN FORME ICI comme la liste des jeux d'edge les montre — statut, disques, série (metadata.GameRows). Pour le client
// de la fédération, qui n'a pas de kernel pour le faire ; un serveur, lui, garde la copie du listing.
func (server *Server) handleFederationGames(w http.ResponseWriter, r *http.Request) {
	served, err := server.servedListing(r)
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

		return
	}
	consoleID := chi.URLParam(r, "consoleId")
	writeJSON(w, http.StatusOK, metadata.GameRows(consoleID, served.Header.Statuses[consoleID], served.Section(listing.Roms)[consoleID], r.URL.Query().Get("q")))
}

// handleFederationListingUpdated — GET /api/v1/federation/listing/updated : la
// date du listing (décision 12) — de quoi savoir s'il a changé sans le
// re-télécharger —, et ce que le jeton du porteur lui ouvre ici : une portée
// accordée ou retirée ne change pas la date.
//
// DE MÉMOIRE (journal 629) : l'ami ne l'attend que cinq secondes, et un disque
// endormi en demandait jusqu'à trente-cinq. Rien ne s'y lit sur un disque ;
// ce qui change le listing fait avancer la date (listing_freshness.go).
func (server *Server) handleFederationListingUpdated(w http.ResponseWriter, r *http.Request) {
	updatedAt, known := server.listingUpdatedAt()
	if !known {
		// Avant la fin du démarrage (startListingFreshness) : l'en-tête se
		// lit une fois, et reste en mémoire.
		server.ensureSelf()
		server.rememberSelfListing()
		if updatedAt, known = server.listingUpdatedAt(); !known {
			writeErrorCode(w, http.StatusServiceUnavailable, "games_not_ready", "the listing of this server is not built yet")

			return
		}
	}

	consoles, disabled := server.consolesFor(r)
	relayAllowed, _ := r.Context().Value(tokenRelayAllowedKey{}).(bool)
	relayed := server.relayedFor(r)
	if relayed == nil {
		relayed = []listing.RelayedServer{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"updatedAt": updatedAt, "scopes": scopesOf(r), "consoles": consoles, "disabledConsoles": disabled,
		"relayAllowed": relayAllowed, "relayed": relayed})
}

// federationSession — une session ouverte ici par le jeton d'un compte. `ExpiresAt` est celle de la SESSION (sept jours
// au plus) ; `ConnectionExpiresAt` celle de la CONNEXION même (chantier 100, S6), que la fiche d'un jeu dit (« Claude
// (jusqu'au 13 déc. 2026) ») : nulle pour « jusqu'à déconnexion ».
type federationSession struct {
	Token               string     `json:"token"`
	Username            string     `json:"username"`
	DisplayName         string     `json:"displayName"`
	Consoles            []string   `json:"consoles"`
	ExpiresAt           time.Time  `json:"expiresAt"`
	ConnectionExpiresAt *time.Time `json:"connectionExpiresAt"`
}

// handleFederationSession — POST /api/v1/federation/session (chantier 20).
//
// UN MEMBRE D'UN AUTRE SERVEUR JOUE ICI, SOUS SON COMPTE D'ICI : son serveur
// présente le jeton de ce compte — celui que le membre a recopié de son profil
// d'ici et collé là-bas — et reçoit en échange une session à son nom. Ses pages
// lancent ensuite avec elle comme avec n'importe quelle connexion : les mêmes
// routes, les mêmes refus par console. C'est l'ancien formulaire de connexion,
// sans mot de passe : « un token et c'est bon » (le porteur).
//
// La session n'est jamais administrateur, ne dure pas plus que le jeton, et
// meurt avec lui : le service d'identité la signe avec la génération du jeton,
// que la porte des comptes vérifie (internal/accounts). Un compte sans console
// en reçoit une aussi : il ne lance rien, et la page le dit.
//
// Le jeton de CATALOGUE n'ouvre rien ici : il n'a pas de compte derrière lui.
func (server *Server) handleFederationSession(w http.ResponseWriter, r *http.Request) {
	token := auth.BearerToken(r)
	if token == "" || server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		writeErrorCode(w, http.StatusUnauthorized, "token_refused", "missing account token")

		return
	}
	// QUI LE PRÉSENTE (#781) : le nom qu'il se donne et l'adresse vue — la liste des connexions faites avec ce jeton.
	// PAR QUEL ACCÈS (chantier 66) : le jeton de catalogue que ce serveur tient de nous. Sans lui, pas de session.
	response, err := server.identityPost("/internal/federation/session", map[string]string{
		"token": token, "from": r.Header.Get("X-GameFlex-From"), "member": r.Header.Get("X-GameFlex-Member"),
		"member_name": remote.MemberName(r.Header.Get(remote.MemberNameHeader)), "kind": r.Header.Get("X-GameFlex-Kind"),
		"address": claimedAddress(r), "access": r.Header.Get("X-GameFlex-Access"),
	})
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot open a session: "+err.Error())

		return
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		writeErrorCode(w, http.StatusUnauthorized, "token_refused", "invalid account token")

		return
	case http.StatusForbidden:
		writeErrorCode(w, http.StatusForbidden, "accessRefused", "no valid access of this server was presented")

		return
	default:
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot open a session: identity service answered "+response.Status)

		return
	}

	var decoded struct {
		Item struct {
			AccessToken         string     `json:"access_token"`
			ConnectionExpiresAt *time.Time `json:"connection_expires_at"`
			User                struct {
				Username    string   `json:"username"`
				DisplayName string   `json:"display_name"`
				Consoles    []string `json:"consoles"`
			} `json:"user"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot open a session: "+err.Error())

		return
	}
	// La session se relit avec NOTRE secret avant de partir : une session que
	// ce kernel refuserait ensuite ne doit pas sortir d'ici.
	claims, err := auth.ParseToken(server.config.JWTSecret, decoded.Item.AccessToken)
	if err != nil || claims.ExpiresAt == nil || claims.Fed == "" {
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "the identity service returned an unusable session")

		return
	}
	if decoded.Item.User.Consoles == nil {
		decoded.Item.User.Consoles = []string{}
	}

	writeJSON(w, http.StatusOK, federationSession{
		Token:       decoded.Item.AccessToken,
		Username:    decoded.Item.User.Username,
		DisplayName: decoded.Item.User.DisplayName,
		Consoles:    decoded.Item.User.Consoles,
		ExpiresAt:   claims.ExpiresAt.Time.UTC(),
		// L'échéance de la connexion telle que le service des comptes la dit : nulle, jusqu'à déconnexion.
		ConnectionExpiresAt: decoded.Item.ConnectionExpiresAt,
	})
}

// handleRevokeFederationSession — POST /api/v1/federation/session/revoke (chantier 100, S4).
//
// L'APPAREIL QUI SE DÉCONNECTE RÉVOQUE SA CONNEXION, avec le jeton même (`Authorization: Bearer`) : c'est ce qui finit
// une connexion « jusqu'à déconnexion », que rien d'autre n'arrêterait — oublier le jeton sur la TV le laisserait valoir
// pour toujours. Avoir le jeton suffit : qui l'a joue déjà avec, la révoquer est moins. Ni accès délivré, ni compte
// d'ici : une page sans kernel (le FE) l'appelle comme un serveur.
func (server *Server) handleRevokeFederationSession(w http.ResponseWriter, r *http.Request) {
	token := auth.BearerToken(r)
	if token == "" || server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		writeErrorCode(w, http.StatusUnauthorized, "token_refused", "missing account token")

		return
	}
	response, err := server.identityPost("/internal/federation/session/revoke", map[string]string{"token": token})
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot revoke the connection: "+err.Error())

		return
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusNoContent:
		w.WriteHeader(http.StatusNoContent)
	case http.StatusUnauthorized:
		writeErrorCode(w, http.StatusUnauthorized, "token_refused", "invalid account token")
	default:
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot revoke the connection: identity service answered "+response.Status)
	}
}

// handleFederationCore — GET /api/v1/federation/cores/{consoleId}/{name}.
//
// LE PENDANT MANQUANT DE /storage/cores, qui ne faisait que LISTER. Sans cette
// route, un pair pouvait dire « j'ai fceumm » sans qu'on puisse jamais le
// rapatrier — la liste sans le fichier (#154).
//
// Le nom est vérifié CONTRE LE REGISTRE, comme partout ailleurs : c'est lui qui
// devient un chemin sur le disque, et un nom arbitraire ne doit jamais pouvoir
// en sortir.
func (server *Server) handleFederationCore(w http.ResponseWriter, r *http.Request) {
	consoleID := chi.URLParam(r, "consoleId")
	name := chi.URLParam(r, "name")
	if !coreBelongsTo(consoleID, name) {
		writeErrorCode(w, http.StatusBadRequest, "emulator_unknown", fmt.Sprintf("le core « %s » n'est pas déclaré pour %s", name, consoleID))

		return
	}

	// LA VARIANTE DEMANDÉE (chantier 13, phase 5) : `?platform=android` rend
	// le fichier que les téléphones chargent, rangé à côté de la version Linux.
	file := retro_files.CoreFileName(name)
	if r.URL.Query().Get("platform") == "android" {
		file = retro_files.AndroidCoreFileName(name)
	}
	// La bibliothèque, puis les disques internes (chantier 24) : pour un ami,
	// ils ne font qu'un.
	for _, roots := range server.libraryRootsInOrder(r.Context()) {
		path := filepath.Join(roots.Cores, consoleID, file)
		if _, err := os.Stat(path); err == nil {
			http.ServeFile(w, r, path)

			return
		}
	}
	// Les ressources externes (`#808`) : la variante demandée, comme le faisait gameflex-federation.
	android := r.URL.Query().Get("platform") == "android"
	if server.serveFromResources(w, r, listing.Cores, consoleID, name, func(copy resources.Copy) string {
		if android {
			return copy.Where.Android
		}
		if copy.Item.Variants["linux"] == 0 && copy.Where.Path == "" {
			return ""
		}

		return copy.Where.Path
	}) {
		return
	}
	writeErrorCode(w, http.StatusNotFound, "not_found", "core not found")
}

// handleFederationBundle — GET /api/v1/federation/bundles/{consoleId}/{file}.
//
// UN FICHIER D'ÉMULATEUR DE BUREAU, que le listing annonce : un paquet du
// téléphone pour un téléphone ami (chantier 28, #447), l'archive de l'éditeur ou
// notre construction pour un serveur ami (chantier 29) —
// `cores/<console>/<fichier>`. Le nom passe par sa règle
// (`retro_files.IsEmulatorFile`, qui exige une console à émulateur de bureau) :
// rien d'autre ne se lit par cette route.
func (server *Server) handleFederationBundle(w http.ResponseWriter, r *http.Request) {
	consoleID := chi.URLParam(r, "consoleId")
	file := chi.URLParam(r, "file")
	if !retro_files.IsEmulatorFile(consoleID, file) {
		writeErrorCode(w, http.StatusBadRequest, "not_found", "paquet inconnu")

		return
	}
	for _, roots := range server.libraryRootsInOrder(r.Context()) {
		path := filepath.Join(roots.Cores, consoleID, file)
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			http.ServeFile(w, r, path)

			return
		}
	}
	if server.serveFromResources(w, r, listing.Cores, consoleID, file, resources.LocatorPath) {
		return
	}
	writeErrorCode(w, http.StatusNotFound, "not_found", "bundle not found")
}

// handleFederationRom — GET/HEAD /api/v1/federation/roms/{consoleId}/{ref}.
// Délègue mot pour mot au chemin authentifié : même résolution, même zip à
// la volée pour un jeu-dossier.
//
// Un jeu qu'aucune bibliothèque d'ici n'a se sert depuis les ressources externes qui le portent (`#808`).
func (server *Server) handleFederationRom(w http.ResponseWriter, r *http.Request) {
	consoleID, ref := chi.URLParam(r, "consoleId"), chi.URLParam(r, "ref")
	if _, _, _, err := server.findRom(r.Context(), consoleID, ref); errors.Is(err, os.ErrNotExist) &&
		server.serveFromResources(w, r, listing.Roms, consoleID, ref, resources.LocatorPath) {
		return
	}
	server.handleRetroServeRom(w, r)
}

// handleFederationBios — GET /api/v1/federation/bios/{consoleId}/{name}.
//
// La bibliothèque, puis les disques internes (chantier 24).
func (server *Server) handleFederationBios(w http.ResponseWriter, r *http.Request) {
	var path string
	var isDir bool
	err := os.ErrNotExist
	for _, roots := range server.libraryRootsInOrder(r.Context()) {
		path, isDir, err = retro_files.ResolveBiosFile(roots.Bios, chi.URLParam(r, "consoleId"), chi.URLParam(r, "name"))
		if !errors.Is(err, os.ErrNotExist) {
			break
		}
	}
	if errors.Is(err, os.ErrNotExist) {
		// Les ressources externes, derrière la bibliothèque et les disques (`#808`).
		if server.serveFromResources(w, r, listing.Bios, chi.URLParam(r, "consoleId"), chi.URLParam(r, "name"), resources.LocatorPath) {
			return
		}
		writeErrorCode(w, http.StatusNotFound, "not_found", "bios not found")
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid bios reference: "+err.Error())
		return
	}

	// Un BIOS peut être un DOSSIER (un dump plus ses fichiers compagnons —
	// .bin + .NVM + .MEC). Le client a besoin des trois, donc il part zippé,
	// exactement comme un jeu multi-fichiers.
	if isDir {
		serveDirectoryAsZip(w, r, path, chi.URLParam(r, "name"))
		return
	}
	http.ServeFile(w, r, path)
}

// federationHostname — le nom SOUS LEQUEL ce serveur s'annonce aux autres.
//
// Surtout pas os.Hostname() : dans un conteneur il rend l'identifiant de
// l'image ("bd056dc1fa11"), qui ne veut rien dire pour la personne qui lira
// « Super Mario Bros — bd056dc1fa11 » sous un jeu. On préfère un nom choisi
// (Réglages › Configuration du serveur, config.CurrentLive), et à défaut l'adresse par laquelle on est déjà
// joignable, qui est au moins reconnaissable.
func (server *Server) federationHostname() string {
	if name := config.CurrentLive().ServerName; name != "" {
		return name
	}
	if server.config.PublicHost != "" {
		return server.config.PublicHost
	}
	return "gameflex"
}

// tokenLabelOf — sous quel nom ce porteur est connu. Vide est impossible en
// pratique (le middleware refuse avant), mais un handler ne doit pas en
// dépendre pour être correct.
func tokenLabelOf(r *http.Request) string {
	label, _ := r.Context().Value(tokenLabelKey{}).(string)
	return label
}

// scopesOf — ce que le jeton du porteur lui ouvre ici, une portée par entrée.
// consolesFor — ce que l'accès du porteur laisse lancer ici, et les consoles coupées pour tout le serveur (chantier
// 66) : l'ami grise son bouton Jouer d'après elles (« fédération désactivée », « console désactivée »). Jamais nuls :
// une liste vide dit « rien ».
func (server *Server) consolesFor(r *http.Request) (consoles, disabled []string) {
	consoles, _ = r.Context().Value(tokenConsolesKey{}).([]string)
	if consoles == nil {
		consoles = []string{}
	}
	disabled = []string{}
	if server.accounts != nil {
		disabled = server.accounts.DisabledConsoles()
	}

	return consoles, disabled
}

func scopesOf(r *http.Request) []string {
	granted, _ := r.Context().Value(tokenScopesKey{}).(string)
	scopes := []string{}
	for _, one := range strings.Split(granted, ",") {
		if one = strings.TrimSpace(one); one != "" {
			scopes = append(scopes, one)
		}
	}

	return scopes
}

// requireScope — une route ne s'ouvre qu'à un porteur qui a la portée
// correspondante. Les portées voyagent en clair séparées par des virgules ;
// on compare des segments entiers, pas des sous-chaînes, sinon "catalogue"
// contiendrait "catalog".
func requireScope(scope string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		granted, _ := r.Context().Value(tokenScopesKey{}).(string)
		for _, one := range strings.Split(granted, ",") {
			if strings.TrimSpace(one) == scope {
				next(w, r)
				return
			}
		}
		writeErrorCode(w, http.StatusForbidden, "token_refused", "this token does not grant "+scope)
	}
}

// grants — le jeton du porteur lui ouvre-t-il cette portée ? Pour une route qui en sert plus à qui l'a (la recherche des
// fiches et `metadata-providers`), là où requireScope ferme la route entière.
func grants(r *http.Request, scope string) bool {
	return slices.Contains(scopesOf(r), scope)
}

// federationRouter — la liste complète de ce qu'un jeton ouvre : elle tient
// en quelques lignes, et c'est le but.
func (server *Server) federationRouter() http.Handler {
	router := chi.NewRouter()
	router.Use(federationCORS)

	// LE JETON D'UN COMPTE, À PART (chantier 20) : il ne passe pas par le
	// jeton de catalogue, et le jeton de catalogue ne passe pas par lui. Un
	// appel de serveur à serveur, pas d'un navigateur.
	router.Post("/session", server.handleFederationSession)
	router.Post("/session/revoke", server.handleRevokeFederationSession)
	// UNE INVITATION, À PART AUSSI (chantier 33) : son code tient lieu de
	// jeton, une seule fois (federation_invitations.go).
	router.Post("/redeem", server.handleFederationRedeem)

	router.Group(func(router chi.Router) {
		router.Use(server.federationAuth)
		server.catalogRoutes(router)
	})

	return router
}

// catalogRoutes — ce qu'un jeton de catalogue ouvre, portée par portée.
func (server *Server) catalogRoutes(router chi.Router) {

	// /identity ne demande aucune portée : elle sert à VÉRIFIER un jeton au
	// moment de l'ajouter, avant même de savoir ce qu'il ouvre. Elle ne
	// révèle que le nom du serveur, le nom du porteur et ce que son jeton
	// lui ouvre — ce que ce dernier sait déjà, puisqu'il le tient en main.
	router.Options("/*", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
	router.Get("/identity", server.handleFederationIdentity)

	// LE LISTING DE CE SERVEUR, et sa date (chantier 15) : de la
	// bibliothèque, pas de la machine — la portée du catalogue.
	router.Get("/listing", requireScope(scopeCatalog, server.handleFederationListing))
	router.Get("/listing/updated", requireScope(scopeCatalog, server.handleFederationListingUpdated))
	// SON EN-TÊTE SEUL (chantier 100, S7) : pour le client de la fédération, qui n'a pas de copie à tenir.
	router.Get("/listing/header", requireScope(scopeCatalog, server.handleFederationListingHeader))
	// LES JEUX D'UNE CONSOLE, DÉJÀ MIS EN FORME (chantier 100, S3) : pour le client de la fédération.
	router.Get("/games/{consoleId}", requireScope(scopeCatalog, server.handleFederationGames))
	router.Get("/roms/{consoleId}/{ref}", requireScope(scopeCatalog, server.handleFederationRom))
	router.Head("/roms/{consoleId}/{ref}", requireScope(scopeCatalog, server.handleFederationRom))
	router.Get("/bios/{consoleId}/{name}", requireScope(scopeCatalog, server.handleFederationBios))
	router.Head("/bios/{consoleId}/{name}", requireScope(scopeCatalog, server.handleFederationBios))

	// Et le FICHIER d'un cœur, pas seulement sa ligne dans le listing : les
	// BIOS et les ROMs avaient déjà le leur ; les cœurs n'en avaient pas
	// (#154).
	router.Get("/cores/{consoleId}/{name}", requireScope(scopeCatalog, server.handleFederationCore))
	router.Head("/cores/{consoleId}/{name}", requireScope(scopeCatalog, server.handleFederationCore))
	router.Get("/bundles/{consoleId}/{file}", requireScope(scopeCatalog, server.handleFederationBundle))
	router.Head("/bundles/{consoleId}/{file}", requireScope(scopeCatalog, server.handleFederationBundle))

	// Ce que ses paramètres prêtent, et ses correctifs (chantier 15) : de la
	// bibliothèque, comme le reste.
	router.Get("/params/{consoleId}/{emulator}", requireScope(scopeCatalog, server.handleFederationParams))
	router.Get("/params/{consoleId}/{emulator}/presets/{preset}", requireScope(scopeCatalog, server.handleFederationParams))
	router.Get("/patches/{consoleId}/{name}", requireScope(scopeCatalog, server.handleFederationPatch))
	router.Head("/patches/{consoleId}/{name}", requireScope(scopeCatalog, server.handleFederationPatch))

	// LES FICHES DE SES JEUX, en lecture (chantier 57, federation_metadata.go) :
	// partager ses jeux, c'est partager leurs fiches — la portée du catalogue.
	router.Get("/metadata/{consoleId}/{ref}", requireScope(scopeCatalog, server.handleFederationGameMetadata))
	router.Get("/metadata/{consoleId}/{ref}/images/{kind}", requireScope(scopeCatalog, server.handleFederationGameImage))
	// L'archive de la fiche d'un de ses jeux, que l'ami relaie à son navigateur (metadata_archive.go ; le Catalogue).
	router.Get("/metadata/{consoleId}/{ref}/archive", requireScope(scopeCatalog, server.handleFederationGameMetadataArchive))
	// Sa recherche dans ses fiches, source de celles de l'ami (chantier 57, P3) ; le jeu d'un de ses fournisseurs,
	// seulement si le jeton les partage (`#719`). Un segment statique l'emporte sur `{ref}` chez chi, et une référence
	// de listing est un UUID.
	router.Get("/metadata/{consoleId}/search", requireScope(scopeCatalog, server.handleFederationMetadataSearch))
	router.Get("/metadata/{consoleId}/providers/{service}/{externalId}",
		requireScope(scopeCatalog, requireScope(scopeMetadataProviders, server.handleFederationProviderGame)))
	// Le fond d'une console (`#740`, console_images.go) : l'ami dont une console n'a aucune image montre celles-ci —
	// les miennes seulement, sans `?server=`. Le segment `backgrounds` l'emporte sur `{ref}`, comme `search`.
	router.Get("/metadata/{consoleId}/backgrounds", requireScope(scopeCatalog, server.handleFederationConsoleBackgrounds))
	router.Get("/metadata/{consoleId}/backgrounds/{name}", requireScope(scopeCatalog, server.serveConsoleBackground))

	// LES CODES DE TRICHE D'UN JEU, par son `gameId` (`#884`, `#902`, game_cheats_api.go) : partager ses jeux, c'est
	// partager leurs codes — la portée du catalogue, comme les fiches.
	router.Get("/cheats/{consoleId}/{gameId}", requireScope(scopeCatalog, server.handleFederationCheats))

	// SES PARTIES EN COURS, à regarder (`#747`, federation_sessions.go) : poussées en WebSocket à l'ami qui a son lien,
	// de quoi dessiner une carte et regarder — la portée du catalogue ; jouer reste au compte de chez lui.
	router.Get("/sessions", requireScope(scopeCatalog, server.handleFederationSessions))

	// La LISTE des consoles à distance, et rien d'autre (chantier 9, C9-P2).
	// Sa portée est distincte : un jeton de catalogue ne la voit pas.
	router.Get("/remoteplay/devices", requireScope(scopeCatalog, server.handleFederationDevices))
	// LE RELAIS (chantier 83, federation_relay.go) : le catalogue d'un serveur qu'on relaie au porteur.
	router.Get("/relay/{id}/*", requireScope(scopeCatalog, server.handleFederationRelay))
	router.Head("/relay/{id}/*", requireScope(scopeCatalog, server.handleFederationRelay))

	// TOUJOURS PAS DE LANCEMENT, ni streamex ni remoteplay, et ce n'est pas
	// un oubli. Lancer une session démarre un conteneur sur CETTE machine ;
	// remoteplay va jusqu'à une console physique dans CE salon. Prêter sa
	// bibliothèque n'est pas prêter sa machine — voir le chantier 6, C6-P9.
	//
	// Ce que le chantier 9 ajoute est la LISTE, pas le droit d'y toucher :
	// pour jouer sur la console de quelqu'un, on se connecte chez lui avec
	// un compte — depuis le chantier 20, le jeton de ce compte, échangé par
	// /session —, et c'est son service qui décide.
}
