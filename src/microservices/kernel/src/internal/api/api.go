// Package api exposes the sessions service REST/WS contract (/api/v1/*,
// see docs/GAMEFLEX.md). The response envelope mirrors the monolith:
// {success, data} / {success:false, errorMessage}.
package api

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"gameflex/resources"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"gameflex/consoles"
	"gameflex/emuparams"
	"gameflex/facade"
	"gameflex/kernel/internal/accounts"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
	"gameflex/kernel/internal/manager"
	"gameflex/kernel/internal/registry"
	"gameflex/kernel/internal/retro_files"
	"gameflex/metadata"
	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

type Server struct {
	// statusMemory — les statuts des jeux d'un serveur sans service des comptes (les tests) : statusStore.
	statusOnce   sync.Once
	statusMemory *gamestatus.Memory
	manager      *manager.Manager
	catalog      *catalog.Catalog
	config       config.Config
	pool         *registry.Pool
	// windDownAsks compte les sollicitations d'arrêt restées sans réponse,
	// par session. Le kernel ne conclut jamais du premier coup : voir
	// askChildToWindDown, qui explique pourquoi ce compteur existe.
	windDownAsks sync.Map
	// storageRoot — le dossier de ce serveur (config.StorageDir) ; un test
	// le remplace par un dossier à lui.
	storageRoot string
	// Les ressources externes (`#808`, resources_api.go) : ouvertes au premier besoin.
	resourcesOnce   sync.Once
	resourceStore   *resources.Store
	resourceCatalog *resources.Catalog
	resourcesErr    error
	// internalDisks — les disques internes (chantier 23), quand un test les
	// donne ; nil, le manager les découvre.
	internalDisks func(context.Context) []docker.InternalDisk
	// emulatorsRequired — les fichiers d'émulateur qu'attendent les images
	// (chantier 29), quand un test les donne ; nil, le manager lit les images.
	emulatorsRequired func(context.Context) []docker.RequiredEmulator
	// streamexIndex — l'index des paquets streamex que ce serveur suit (chantier 63) ; vide : GAMEFLEX_STREAMEX_INDEX, ou
	// celui du projet (streamexIndexURL). Un test y met le sien.
	streamexIndex string
	// L'index lu par la page d'un jeu, gardé dix minutes (cachedStreamexIndex).
	streamexIndexMu    sync.Mutex
	streamexIndexAt    time.Time
	streamexIndexValue streamexIndex
	// mirrors holds what child-managed sessions report about themselves
	// (chantier-4). The kernel SHOWS these and never decides from them.
	mirrors *registry.Mirrors
	// peerCopies — les copies des listings des serveurs enregistrés
	// (chantier 15), dans le cache des listings : voir copies().
	peerCopies remote.Copies
	copiesOnce sync.Once
	// peerCopiesRefreshed — la relecture des copies des amis, une fois, au premier relevé du registre.
	peerCopiesRefreshed sync.Once
	// launches — la progression des lancements en cours (#191), avant qu'une
	// session existe. Zéro-valeur utilisable :
	// rien à initialiser dans NewServer, donc rien à y oublier.
	launches launchProgress
	// downloads — les téléchargements en tâche de fond, leur progression et la
	// file des jeux (gameflex/facade, downloads.go ; chantier 53, puis le
	// 2026-11-16). Zéro-valeur utilisable.
	downloads facade.Downloads
	// requiredCache — les fichiers d'émulateur qu'attendent les images, lus
	// quelques secondes plus tôt (required_emulators.go). Zéro-valeur utilisable.
	requiredCache requiredEmulatorsCache
	// reports — les signalements de chaque compte dans l'heure (#601).
	// Zéro-valeur utilisable.
	reports reportBudget
	// spawns — les places réservées par les lancements en cours (#601).
	spawns spawnReservations
	// launching — les comptes dont un lancement est en cours : un seul à la
	// fois par compte (voir facadeLaunch). Zéro-valeur utilisable.
	launching sync.Map
	// serverRegistry — la liste des serveurs que le service d'identité tient, mémorisée dix secondes (#190). Elle était
	// redemandée à CHAQUE affichage de jeux, avant même de lire le moindre cache : un aller-retour HTTP pour une donnée
	// qui ne bouge que lorsqu'on ajoute un serveur.
	serverRegistry listCache[registeredServer]
	// accounts — la copie des comptes que le service d'identité pousse
	// (chantier 20) : qui existe encore, son rang, ses consoles, son jeton.
	// Voir accounts_cut.go.
	accounts *accounts.Store
	// peerSessions — les sessions ouvertes chez nos amis, par membre d'ici,
	// avec le jeton de son compte là-bas (chantier 20). Zéro-valeur
	// utilisable. Voir federation_client.go.
	peerSessions remote.Sessions
	// savesDeletions — les suppressions de sauvegardes en cours. Effacer le
	// dossier d'un joueur prend des MINUTES (29 Go, 76 000 fichiers ici) :
	// la route répond aussitôt et le travail continue en fond, son état se
	// lisant ici. Zéro-valeur utilisable, comme les caches au-dessus.
	savesDeletions savesDeletionTracker
	// freshness — la date du listing servi à un ami, tenue en mémoire par ce
	// qui le change (listing_freshness.go, journal 629). Zéro-valeur
	// utilisable.
	freshness listing.Freshness
	// pairing — la dernière trame `pairing` du service des comptes : les modes
	// découverte et les codes d'appairage (chantier 60, pairing.go).
	// Zéro-valeur utilisable.
	pairing facade.Pairing
	// lanAnnounced — l'échéance du mode serveur que la passerelle annonce
	// (lan_discovery.go) ; vide, rien n'est annoncé.
	lanAnnounced string
	lanMu        sync.Mutex
	// discovery — la recherche des serveurs du réseau local, ouverte tant
	// qu'une page est abonnée au sujet `discovery` (lan_discovery.go).
	discovery facade.Discovery
}

func NewServer(sessionManager *manager.Manager, gameCatalog *catalog.Catalog, cfg config.Config, pool *registry.Pool) *Server {
	// The façade pool must include the manager's SPAWNED sessions
	// (streamex platform) alongside the registered ones — without this
	// bridge, /streaming can never resolve a freshly launched streamex
	// session ("This session no longer exists" while the container runs),
	// because both /facade/sessions and /facade/ws only read the pool.
	// Double-subscription by design: every manager change (launch, stop,
	// adoption) re-syncs the streamex entries, so a session stopped by the
	// idle watchdog is removed from the pool too — nothing leaks (see the
	// old note about registering spawned sessions naively).
	go bridgeManagerToPool(sessionManager, pool)

	server := &Server{
		mirrors:     registry.NewMirrors(),
		manager:     sessionManager,
		catalog:     gameCatalog,
		config:      cfg,
		pool:        pool,
		storageRoot: config.StorageDir,
	}

	// La recherche du réseau local, par la passerelle (chantier 60).
	server.discovery.Search = server.searchLAN

	// Les comptes, leur porte et leur coupure (chantier 20).
	server.followAccounts()

	// The unified 5-min idle shutdown (étape 3) — replaces the manager's
	// per-platform TTL/grace rules.
	go server.idleWatchdog()
	// Le listing de ce serveur (chantier 15) : construit s'il manque.
	server.startSelfListing()
	// Les jeux Steam, relus à la fin de chaque partie Steam (chantier 98, S3).
	go server.followInstallSessions()

	return server
}

// bridgeManagerToPool mirrors the manager's spawned (streamex) sessions
// into the cross-platform pool on every manager change. Re-syncing from
// scratch each time (rather than patching deltas) keeps the pool exact
// even if a notification is missed or two changes coalesce.
func bridgeManagerToPool(manager *manager.Manager, pool *registry.Pool) {
	// Manager-owned retro session IDs, persisted across syncs: the unregister
	// sweep must only remove entries THIS bridge registered — during the
	// migration the old retrogaming service still registers its own
	// platform:"retrogaming" sessions and they must pass through untouched.
	ownedRetro := make(map[string]bool)
	ownedRemoteplay := make(map[string]bool)

	sync := func() {
		current := make(map[string]bool)
		currentRetro := make(map[string]bool)
		currentRemoteplay := make(map[string]bool)

		for _, spawned := range manager.ListRetro() {
			currentRetro[spawned.SessionID] = true

			// Who plays comes from the child's mirror (applyMirror), never
			// from a count the kernel would read back from the container.
			if ownedRetro[spawned.SessionID] {
				continue
			}

			pool.Register(registry.Session{
				ID:         spawned.SessionID,
				Platform:   "retrogaming",
				ConsoleID:  spawned.ConsoleID,
				Reference:  spawned.Reference,
				Title:      spawned.Title,
				Console:    spawned.ConsoleID,
				Game:       spawned.Title,
				Initiator:  spawned.Owner,
				StartedAt:  spawned.StartedAt,
				MaxPlayers: spawned.MaxPlayers,
				Players:    []string{spawned.Owner},
			})
			ownedRetro[spawned.SessionID] = true
		}
		for sessionID := range ownedRetro {
			if !currentRetro[sessionID] {
				pool.Unregister(sessionID)
				delete(ownedRetro, sessionID)
			}
		}

		for _, spawnedRemoteplay := range manager.ListRemoteplay() {
			currentRemoteplay[spawnedRemoteplay.SessionID] = true

			// Remoteplay sessions — same mirror as the retro kind.
			// MaxPlayers is 1: one controller slot per session (the
			// capacity per DEVICE is the manager's data).
			if ownedRemoteplay[spawnedRemoteplay.SessionID] {
				continue
			}
			pool.Register(registry.Session{
				ID:         spawnedRemoteplay.SessionID,
				Platform:   "remoteplay",
				ConsoleID:  spawnedRemoteplay.HostType,
				Reference:  spawnedRemoteplay.HostID,
				Title:      spawnedRemoteplay.HostName,
				Initiator:  spawnedRemoteplay.Owner,
				StartedAt:  spawnedRemoteplay.StartedAt,
				MaxPlayers: 1,
				Players:    []string{spawnedRemoteplay.Owner},
				// The owner holds pad 1 from the start — the kernel is the
				// control authority (B2), so the initial holder must be
				// known here, not only in the child.
				PadUsers: map[int]string{1: spawnedRemoteplay.Owner},
			})
			ownedRemoteplay[spawnedRemoteplay.SessionID] = true
		}
		for sessionID := range ownedRemoteplay {
			if !currentRemoteplay[sessionID] {
				pool.Unregister(sessionID)
				delete(ownedRemoteplay, sessionID)
			}
		}

		for _, spawned := range manager.List() {
			current[spawned.SessionID] = true

			// Streamex sessions feed the pool THEMSELVES: the child reports
			// real player names, pads and heartbeats through the internal
			// routes, so an existing entry is NEVER re-registered — a
			// wholesale Register would reset Players/PadUsers/IdleSince and
			// resurrect an owner who already left (seen in real: the owner's
			// graceful leave was undone on the next watchdog tick).
			if _, ok := pool.Lookup(spawned.SessionID); ok {
				continue
			}
			pool.Register(registry.Session{
				ID:        spawned.SessionID,
				Platform:  "streamex",
				ConsoleID: spawned.Console,
				Pad:       padUnlessConsole(spawned.Pad, spawned.Console),
				// La référence de bibliothèque : la page y reconnaît la fiche du
				// jeu en cours. L'identifiant du catalogue pour une partie
				// lancée sans elle.
				Reference:  streamexReference(spawned),
				Title:      spawned.Game,
				Console:    spawned.Console,
				Game:       spawned.Game,
				Initiator:  spawned.Owner,
				Private:    spawned.Private,
				StartedAt:  spawned.StartedAt,
				MaxPlayers: manager.Seats(spawned.Console),
				Players:    []string{spawned.Owner},
			})
		}
		for _, registered := range pool.List() {
			if registered.Platform == "streamex" && !current[registered.ID] {
				pool.Unregister(registered.ID)
			}
		}
	}

	sync()
	for range manager.Subscribe() {
		sync()
	}
}

func (server *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	// TOUTE ROUTE PUBLIQUE EST SOUS /api/v1/<domaine>, et un domaine
	// appartient à un seul service : le proxy du webapp aiguille sur ce seul
	// segment, sans règle d'ordre (webpack.config.js). Lister et relire une
	// partie rétro passent par le routeur rétro, monté plus bas. Le service à
	// service reste sous /internal, hors de cette surface.
	//
	// LANCER, ARRÊTER, DEMANDER LA MANETTE ne sont plus des routes : ce sont
	// des commandes du centre de messages (`/api/v1/facade/ws`, voir
	// facade_ws.go), qui les rejoue sur les mêmes gestionnaires.
	mux.HandleFunc("GET /api/v1/health", server.handleHealth)
	// Ce que cette installation sait faire — lu par la page AVANT la connexion,
	// donc sans jeton (voir capabilities.go, #105).
	mux.HandleFunc("GET /api/v1/capabilities", server.handleCapabilities)
	// Retro API surface — same paths the old retrogaming service exposed,
	// served through a chi subrouter: the stdlib ServeMux rejects the
	// overlapping wildcard patterns (e.g. /{consoleId}/roms/{ref} vs
	// /sessions/{id}/status — /sessions/roms/status matches both), which
	// chi resolves by static segments exactly like the old service did.
	// /api/v1/consoles is the STATIC registry (name/cores/maxPlayers — the
	// frontend menu and game-detail panels need it); the disk scan lives
	// on /api/v1/retrogaming/consoles below.
	mux.HandleFunc("GET /api/v1/consoles", server.handleConsolesRegistry)
	mux.Handle("/api/v1/retrogaming/", http.StripPrefix("/api/v1/retrogaming", server.retroRouter()))
	// Surface fédérée (chantier 6) — un jeton de catalogue, pas un compte ;
	// et, à part, l'échange du jeton d'un de nos comptes contre une session
	// (chantier 20). Son propre préfixe : ce qui est ouvert à quelqu'un qui
	// n'a pas de compte ici doit se lire d'un coup d'oeil, pas se déduire
	// d'une liste de middlewares.
	mux.Handle("/api/v1/federation/", http.StripPrefix("/api/v1/federation", server.federationRouter()))
	mux.Handle("/api/v1/remoteplay/", http.StripPrefix("/api/v1/remoteplay", server.remoteplayRouter()))
	mux.Handle("/api/v1/streamex/", http.StripPrefix("/api/v1/streamex", server.streamexRouter()))
	// Les sauvegardes par source (chantier 38, saves_api.go) : un principal,
	// et des copies — les backups, et une par serveur fédéré.
	mux.Handle("/api/v1/saves/", http.StripPrefix("/api/v1/saves", server.savesRouter()))
	// Sonder un serveur distant avant de l'enregistrer (chantier 6). Le
	// registre lui-même vit dans le service d'identité ; ici on ne fait que
	// répondre « ça répond, et voilà comment il s'appelle ». À
	// L'ADMINISTRATEUR, comme l'enregistrement qu'elle précède (la page
	// Fédérations est la seule à l'appeler) : ouverte à tout compte, elle
	// faisait sonder au kernel n'importe quelle adresse — le réseau Docker, le
	// réseau local — et sa réponse servait d'oracle (revue de sécurité,
	// 2026-10-28).
	mux.HandleFunc("POST /api/v1/servers/check", auth.Middleware(server.config.JWTSecret, adminOnly(server.handleFederationCheck)))
	// Ou ÉCHANGER UNE INVITATION (chantier 33) : le jeton du lien naît chez lui
	// et arrive ici, sans passer par une messagerie. Ajouter un serveur est à
	// l'administrateur.
	mux.HandleFunc("POST /api/v1/servers/redeem", auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRedeemServerInvitation)))
	// LE COMPTE STEAM DU SERVEUR (chantier 98) : son nom public, pour Réglages › PC › Steam. À l'administrateur.
	mux.HandleFunc("GET /api/v1/steam", auth.Middleware(server.config.JWTSecret, adminOnly(server.handleSteam)))
	mux.HandleFunc("GET /api/v1/steam/place", auth.Middleware(server.config.JWTSecret, adminOnly(server.handleGetSteamPlace)))
	mux.HandleFunc("PUT /api/v1/steam/place", auth.Middleware(server.config.JWTSecret, adminOnly(server.handlePutSteamPlace)))
	mux.HandleFunc("POST /api/v1/steam/sign-out", auth.Middleware(server.config.JWTSecret, adminOnly(server.handleSteamSignOut)))
	// LE QR D'UNE INVITATION : le dessiner, et le relire dans une image déposée.
	mux.HandleFunc("POST /api/v1/qr", auth.Middleware(server.config.JWTSecret, localOnly(server.handleInvitationQR)))
	mux.HandleFunc("POST /api/v1/qr/read", auth.Middleware(server.config.JWTSecret, localOnly(server.handleReadInvitationQR)))
	mux.HandleFunc("GET /api/v1/games", auth.Middleware(server.config.JWTSecret, server.handleGames))
	mux.HandleFunc("GET /api/v1/sessions", auth.Middleware(server.config.JWTSecret, server.handleListSessions))
	// `POST /api/v1/sessions` EST PARTI SUR LA PORTE UNIQUE (#195) — c'était
	// précisément la route dont le commentaire, quelques lignes plus bas,
	// disait qu'elle n'avait de générique que l'apparence. `handleLaunch` vit
	// toujours : l'aiguillage l'appelle. Le GET juste au-dessus reste, et c'est
	// pour ça que la ligne à retirer devait être lue avec ses voisines.
	// Les consoles à distance des serveurs fédérés (chantier 9, C9-P2). Sous
	// /api/v1/servers et non /api/v1/federation : ces deux préfixes ne se lisent pas
	// dans le même sens — l'un est ce qu'on SERT aux autres, l'autre ce
	// qu'on leur DEMANDE, et c'est notre propre compte qui l'ouvre.
	mux.HandleFunc("GET /api/v1/servers/remoteplay/devices",
		auth.Middleware(server.config.JWTSecret, localOnly(server.handleRemoteDevices)))
	// Ce qu'un pair a comme cores et comme BIOS (#148). Réservé aux
	// administrateurs, comme les mêmes listes pour cette machine : c'est une
	// question de machine, pas de joueur. Seul un serveur fédéré peut en
	// fournir — un montage Samba/WebDAV/kDrive ne porte que des ROMs.
	mux.HandleFunc("GET /api/v1/servers/{id}/storage/cores",
		auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRemoteStorageCores)))
	mux.HandleFunc("GET /api/v1/servers/{id}/storage/bios",
		auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRemoteStorageBios)))
	mux.HandleFunc("GET /api/v1/servers/{id}/storage/roms",
		auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRemoteStorageRoms)))
	// Ce qu'un pair prête de ses paramètres, et ses correctifs (chantier 15).
	mux.HandleFunc("GET /api/v1/servers/{id}/storage/params",
		auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRemoteStorageParams)))
	mux.HandleFunc("GET /api/v1/servers/{id}/storage/patches",
		auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRemoteStoragePatches)))
	// L'échange DANS NOTRE SENS (#154) — prendre chez un pair ce que les routes
	// ci-dessus annoncent — n'est plus une route : c'est la commande `download`
	// du centre de messages (facadeDownload, route `server`), qui rejoue
	// handleRemoteStorageImport en comptant les octets. Le POST d'avant est
	// parti (chantier 53 ; le porteur, 2026-11-14 : « On peut déjà le faire »).
	// Remettre en cache ce qu'un pair annonce.
	mux.HandleFunc("POST /api/v1/servers/{id}/rescan",
		auth.Middleware(server.config.JWTSecret, adminOnly(server.handleRemoteRescan)))
	// Où joindre un serveur enregistré (C9-P4). Sans jeton dans la réponse :
	// l'adresse n'est pas un secret, celui qui l'ouvre en est un.
	mux.HandleFunc("GET /api/v1/servers",
		auth.Middleware(server.config.JWTSecret, localOnly(server.handleKnownServers)))
	// CE serveur, vérifié chez lui à l'instant (chantier 15) : ce que notre
	// jeton nous y ouvre, et s'il répond — la fiche d'un de ses jeux décide de
	// Play là-dessus.
	mux.HandleFunc("GET /api/v1/servers/{id}",
		auth.Middleware(server.config.JWTSecret, localOnly(server.handleKnownServer)))
	// MON COMPTE CHEZ CE SERVEUR (chantier 20) : le jeton que j'y ai reçu, collé
	// une fois et gardé avec mon compte d'ici, puis la session qu'il ouvre à
	// mon nom là-bas — la page y joue avec elle. Le jeton, lui, ne ressort pas.
	mux.HandleFunc("PUT /api/v1/servers/{id}/account",
		auth.Middleware(server.config.JWTSecret, localOnly(server.handleSetServerAccount)))
	mux.HandleFunc("DELETE /api/v1/servers/{id}/account",
		auth.Middleware(server.config.JWTSecret, localOnly(server.handleForgetServerAccount)))
	mux.HandleFunc("GET /api/v1/servers/{id}/session",
		auth.Middleware(server.config.JWTSecret, localOnly(server.handleServerSession)))
	// LE RELAIS D'UN SERVEUR FÉDÉRÉ DU RÉSEAU LOCAL (chantier 92, federation_via.go) : la page lui parle par ici quand
	// son adresse est privée. Le ticket du chemin est la clé — une WebSocket ne porte pas d'en-tête.
	mux.HandleFunc("/api/v1/servers/{id}/via/{ticket}/{rest...}", server.handleServerVia)

	// LE CENTRE DE MESSAGES (facade_ws.go) — un seul canal par onglet : la
	// liste des sessions, l'état d'une partie et la progression d'un
	// lancement y sont des abonnements ; lancer, arrêter et porter une
	// intention au child y sont des commandes.
	mux.HandleFunc("GET /api/v1/facade/ws", server.handleFacadeWebSocket)

	// Public single-session lookup — the watch route is protected only by the
	// session id itself (the same bearer model the retro-gaming spectate WS
	// already uses), while every launch/control route above stays behind the
	// user JWT.
	// chantier-4: the browser reaches a session's own container through
	// here — one origin, and the port stays the kernel's business. The
	// CHILD authenticates: this only forwards.
	mux.HandleFunc("/api/v1/sessions/{id}/child/", server.handleChildProxy)
	mux.HandleFunc("GET /api/v1/sessions/{id}", server.handlePublicSession)

	// Internal service-to-service API — guarded by GAMEFLEX_INTERNAL_SECRET, not
	// a user JWT: platform owners (retro-gaming, then remoteplay) mirror
	// their session state here. /internal/sessions/register was REMOVED in
	// étape 6 (no caller left: the manager bridge registers everything).
	// chantier-4: a child-managed session describes itself here. Internal
	// secret only — a snapshot never comes from a browser. EACH ROUTE NAMES
	// ITS SESSION, and that session's own secret opens it (sessionSecret,
	// chantier 34, P10): a session container no longer holds the
	// installation's secret, and its own opens nothing but its routes.
	mux.HandleFunc("POST /internal/sessions/{id}/mirror", server.sessionSecret(server.handleSessionMirror))
	// LE DÉMARRAGE D'UN CHILD, POUSSÉ PAR LUI (#751) : « booting » et l'avancée d'un déballage, puis « ready ».
	mux.HandleFunc("POST /internal/sessions/{id}/boot", server.sessionSecret(server.handleSessionBoot))
	mux.HandleFunc("GET /internal/remoteplay/sessions/{id}", server.sessionSecret(server.handleInternalRemoteplayLookup))
	mux.HandleFunc("POST /internal/sessions/{id}/unregister", server.sessionSecret(server.handleInternalUnregister))
	mux.HandleFunc("GET /internal/sessions/{id}", server.sessionSecret(server.handleInternalLookup))
	mux.HandleFunc("POST /internal/sessions/{id}/players", server.sessionSecret(server.handleInternalPlayers))
	mux.HandleFunc("POST /internal/sessions/{id}/spectators", server.sessionSecret(server.handleInternalSpectators))
	// The pad report (which username holds which controller slot), POSTed by
	// the session children so padSlots reflect reality without the browser's
	// façade WS being open on that page.
	mux.HandleFunc("POST /internal/sessions/{id}/pad", server.sessionSecret(server.handleInternalPad))
	// « Joue-t-il ailleurs ? » — sous la partie qui pose la question : c'était
	// `/internal/players/{username}`, la seule route qu'une partie appelait
	// hors de la sienne.
	mux.HandleFunc("GET /internal/sessions/{id}/elsewhere/{username}", server.sessionSecret(server.handleInternalIsAlreadyPlaying))
	// « Peut-il la regarder ? » — la passerelle, avant de donner l'image d'une partie (`#838`, handleInternalWatch).
	mux.HandleFunc("GET /internal/sessions/{id}/watch", server.sessionSecret(server.handleInternalWatch))

	return withCORS(mux)
}

func (server *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (server *Server) handleGames(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"games": server.catalog.List()})
}

func (server *Server) handleListSessions(w http.ResponseWriter, r *http.Request) {
	// Les parties privées (`#838`) : à leur propriétaire et aux administrateurs de ce serveur, comme partout.
	username, admin := auth.Username(r.Context()), auth.IsAdmin(r.Context()) && !auth.Federated(r.Context())
	sessions := []manager.Session{}
	for _, session := range server.manager.List() {
		if !session.Private || session.Owner == username || admin {
			sessions = append(sessions, session)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
}

// handleRetroLaunch — first migration-step launch route for the retro
// sessions (the whole old /api/v1/retrogaming/* surface moves here in a later
// step). Same envelope as handleLaunch.
// imageNotInstalledMessage — ce que le joueur lit quand l'image de sa console
// manque et que cette installation ne sait pas la construire (#136).
const imageNotInstalledMessage = "the game image for this console is not installed on this server — pull or build it, then try again"

func (server *Server) handleRetroLaunch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ConsoleID string `json:"console_id"`
		ConsoleId string `json:"consoleId"`
		Reference string `json:"reference"`
		Core      string `json:"core"`
		Bios      string `json:"bios"`
		Username  string `json:"username"`
		// Resolution — « 540p » … « 1080p », choisie avant le lancement
		// (#150). Même vocabulaire que streamex et remote-play : c'est
		// `normalizeLaunchSettings` qui la traduit en pixels, une seule fois
		// pour les trois plateformes. Vide = la géométrie d'époque de la
		// console, qui reste le défaut.
		Resolution string `json:"resolution"`
		// FPS et Bitrate — la cadence et le débit du même panneau (#332) : le
		// rétro les suit comme les autres plateformes, parce que jouer en ligne
		// dépend de la connexion de chacun. Zéro = le défaut de la console.
		FPS     int `json:"fps"`
		Bitrate int `json:"bitrate"`
		// Language — la langue de la page qui lance (chantier 21) : la console
		// démarre dans la langue de l'application. Vide ou inconnue, elle
		// garde la sienne.
		Language string `json:"language"`
		// LaunchID — l'identifiant que le NAVIGATEUR a fabriqué avant d'appeler
		// (#191), et sur lequel il écoute déjà. Il n'y a pas encore de
		// `sessionId` — c'est ce que cette route va rendre — donc les étapes
		// qui suivent n'ont pas d'autre adresse que celle-là. Vide : personne
		// n'écoute, et tout se passe exactement comme avant.
		LaunchID string `json:"launchId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid request body")
		return
	}

	consoleID := body.ConsoleID
	if consoleID == "" {
		consoleID = body.ConsoleId
	}
	username := auth.Username(r.Context())
	if username == "" {
		username = body.Username
	}
	if username == "" {
		username = "anonymous"
	}

	// LES ÉTAPES PARTENT VERS L'IDENTIFIANT DE LANCEMENT (#191). Rien ici ne
	// dépend de ce canal : sans écouteur, `publish` ne coûte qu'un verrou.
	launchID := body.LaunchID
	server.launches.publish(launchID, "session.requested", consoleID)

	// Same guard as the old CreateSession: one PLAYING session per user
	// across platforms (the pool holds every platform's Players).
	if otherID, already := server.alreadyPlaying(username); already {
		server.launches.fail(launchID, "session.requested", "playing_elsewhere", "already playing another session")
		server.writeAlreadyPlaying(w, otherID)
		return
	}
	if owned, players, goesOn := server.ownedGameGoesOn(username); goesOn {
		server.launches.fail(launchID, "session.requested", "game_goes_on", "your game goes on without you")
		server.writeOwnedGameGoesOn(w, owned, players)
		return
	}

	// Temporary per-platform cap (étape 4).
	release, reserved := server.reserveSpawn(w, "retrogaming")
	if !reserved {
		server.launches.fail(launchID, "session.requested", "too_many_sessions", "too many sessions running")
		return
	}
	defer release()

	// UN JEU QUI N'EST PAS DANS LA BIBLIOTHÈQUE NE SE LANCE PAS ICI (chantier
	// 14, 2026-10-12). Celui d'un partage monté ou d'un serveur fédéré se
	// copiait d'abord dans un cache — le mode « hybride » —, et ce cache était
	// une seconde bibliothèque : « mettre en cache dans gameflex/cache/roms
	// c'est exactement comme mettre dans gameflex/roms, ça n'a juste pas de
	// sens » (le porteur). Un jeu d'ailleurs entre dans la bibliothèque par
	// Réglages › Jeux ; celui d'un serveur fédéré se joue aussi CHEZ lui.
	//
	// 404 et non 502 : rien n'a échoué, le jeu n'est simplement pas ici — et
	// le message dit où l'ajouter.
	//
	// LES DISQUES INTERNES EN SONT (chantier 23) : la bibliothèque d'abord,
	// puis chaque disque interne dans l'ordre de son nom. Le jeu se joue
	// depuis le premier qui l'a, avec la console de la bibliothèque.
	gamePath, _, disk, err := server.findRom(r.Context(), consoleID, body.Reference)
	if err != nil {
		server.launches.fail(launchID, "session.requested", "not_in_library", "this game is not in the library")
		writeErrorCode(w, http.StatusNotFound, "not_in_library", "this game is not in the library: add it from Settings › Games, or play it on its own server")

		return
	}

	// LE CŒUR AVANT LE CONTENEUR — il doit être là, il ne s'installe plus ici.
	//
	// 412 et non 502 : rien n'a échoué côté réseau, c'est une condition
	// préalable qui manque, et le message dit où la remplir. Descendre un
	// binaire jamais éprouvé au moment où quelqu'un appuie sur Jouer est
	// précisément ce qui a rendu deux consoles injouables (#143).
	//
	// LE CŒUR ET LE BIOS DE LA FICHE, SINON CEUX DE LA CONSOLE (chantier 53,
	// console_defaults.go) : la fiche choisit pour ce lancement ; sans choix,
	// l'émulateur et le BIOS par défaut que l'administrateur a enregistrés.
	core := server.retroCoreFor(consoleID, body.Core)
	bios := server.retroBiosFor(consoleID, body.Bios)
	if err := server.requireRetroCore(consoleID, core); err != nil {
		server.launches.fail(launchID, "core.required", "emulator_missing", err.Error())
		writeErrorCode(w, http.StatusPreconditionFailed, "emulator_missing", err.Error())

		return
	}

	server.launches.publish(launchID, "core.required", core)

	if err := server.requireBios(consoleID); err != nil {
		server.launches.fail(launchID, "bios.required", "bios_missing", err.Error())
		writeErrorCode(w, http.StatusPreconditionFailed, "bios_missing", err.Error())

		return
	}

	// LE TITRE DU CATALOGUE, pas celui de la requête (#601) : celui de la
	// bibliothèque ou du disque où le jeu vient d'être trouvé.
	romsRoot := server.retroRomsRoot()
	if disk != nil {
		romsRoot = disk.RomsDir()
	}
	title, known := retro_files.CatalogTitle(romsRoot, consoleID, body.Reference)
	if !known {
		title = body.Reference
	}

	// LE <gameid> DU JEU (metadata.GameKey) : le dossier de ses codes de
	// triche, `cheats/<console>/<gameid>/` (chantier 102), que la partie
	// reçoit seul de `cheats/`.
	record, err := server.manager.LaunchRetro(
		r.Context(), consoleID, body.Reference, metadata.GameKey(gamePath, body.Reference), title, core, bios, username, disk,
		manager.LaunchSettings{Resolution: body.Resolution, FPS: body.FPS, Bitrate: body.Bitrate, Language: body.Language},
		// Les deux étapes que seul le manager connaît — conteneur créé, puis
		// conteneur qui répond. Elles remontent par le même canal que les
		// autres, sans que le manager sache qu'un canal existe.
		func(step, detail string) { server.launches.publish(launchID, step, detail) },
	)
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, manager.ErrInvalidUsername):
			status = http.StatusBadRequest
		case errors.Is(err, manager.ErrUnsupportedConsole):
			status = http.StatusNotFound
		case errors.Is(err, manager.ErrConsoleLimitReached):
			status = http.StatusConflict
		case errors.Is(err, docker.ErrImageMissing):
			// 503, not 500: nothing is broken, something has not been built.
			// The raw daemon error ("No such image: gameflex-retrogaming:
			// latest") reached the player as-is before — true, and useless.
			status = http.StatusServiceUnavailable
			writeErrorCode(w, status, "image_rebuilding", "the game image for this console is being rebuilt — try again in a few minutes")
			return
		case errors.Is(err, docker.ErrImageNotInstalled):
			// Rien ne la reconstruira ici : une installation sans sources la
			// tire ou la construit elle-même (#136).
			writeErrorCode(w, http.StatusServiceUnavailable, "image_missing", imageNotInstalledMessage)
			return
		}
		server.launches.fail(launchID, "container.creating", "session_failed", err.Error())
		writeErrorCode(w, status, "session_failed", err.Error())
		return
	}

	// LA DERNIÈRE ÉTAPE PORTE LA SESSION. C'est elle qui dit à l'écran d'aller
	// écouter le reste ailleurs : les jalons suivants (cœur, ROM, BIOS, jeu,
	// géométrie) viennent du conteneur, par le WebSocket de la session.
	server.launches.done(launchID, record.SessionID)
	writeJSON(w, http.StatusOK, map[string]any{"sessionId": record.SessionID})
}

// handleRetroList — point-in-time snapshot of the spawned retro sessions.
func (server *Server) handleRetroList(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"sessions": server.manager.ListRetro()})
}

// handleRetroStop — kills the session container and drops the record.
// Owner-only: this is the one place a session can be stopped WITHOUT being
// the connected WebSocket client (see Dashboard.jsx's MySession, the
// trash-icon force-stop) — unlike every in-session exit path, there's no
// live connection here to already prove who's asking, so the check has to
// happen here instead.
// mayEndSession — who is allowed to stop this session, asked of the RIGHT
// copy. The manager's record names whoever SPAWNED the container and is never
// rewritten; a chantier-4 handover moves ownership inside the child, which
// reports it into the pool. Checking the manager's copy left the new owner
// with a permanent 403 on their own session ("Could not end the session",
// reported live 2026-08-25) while the previous one could still kill it.
//
// The pool is preferred only when a mirror exists — that is exactly the set of
// sessions whose owner can move.
//
// UN ADMINISTRATEUR ARRÊTE AUSSI LA PARTIE D'UN AUTRE (le porteur, 2026-10-25 :
// « en tant qu'admin on puisse terminer une session des autres », depuis Live
// now). Le kernel le sait par le jeton (auth.IsAdmin) ; la partie l'apprend par
// endThroughChild, qui le lui dit.
func (server *Server) mayEndSession(sessionID, spawnOwner, asking string, admin bool) bool {
	if asking == "" {
		return false
	}
	if admin {
		return true
	}
	if _, mirrored := server.mirrors.Get(sessionID); mirrored {
		if session, ok := server.pool.Lookup(sessionID); ok && session.Owner != "" {
			return session.Owner == asking
		}
	}

	return spawnOwner == asking
}

func (server *Server) handleRetroStop(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("id")
	record, ok := server.manager.LookupRetro(sessionID)
	if !ok {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}
	// LE CHILD JUGE (P2) — voir child_end.go.
	if handled, status := server.endThroughChild(r.Context(), sessionID, record.Container, record.Port, auth.Username(r.Context()), auth.IsAdmin(r.Context())); handled {
		if status == http.StatusForbidden {
			writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
			return
		}
		server.manager.StopRetro(r.Context(), sessionID)
		writeJSON(w, http.StatusOK, map[string]any{"sessionId": sessionID})
		return
	}
	if !server.mayEndSession(sessionID, record.Owner, auth.Username(r.Context()), auth.IsAdmin(r.Context())) {
		writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
		return
	}
	if !server.manager.StopRetro(r.Context(), sessionID) {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessionId": sessionID})
}

// handleRemoteplayStop — POST /api/v1/remoteplay/sessions/{id}/stop. Same
// owner-check shape as handleRetroStop; see its own doc on the route
// registration for why this was missing.
func (server *Server) handleRemoteplayStop(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("id")
	record, ok := server.manager.LookupRemoteplay(sessionID)
	if !ok {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}
	if handled, status := server.endThroughChild(r.Context(), sessionID, record.Container, record.Port, auth.Username(r.Context()), auth.IsAdmin(r.Context())); handled {
		if status == http.StatusForbidden {
			writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
			return
		}
		server.manager.StopRemoteplay(r.Context(), sessionID)
		writeJSON(w, http.StatusOK, map[string]any{"sessionId": sessionID})
		return
	}
	if !server.mayEndSession(sessionID, record.Owner, auth.Username(r.Context()), auth.IsAdmin(r.Context())) {
		writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
		return
	}
	if !server.manager.StopRemoteplay(r.Context(), sessionID) {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessionId": sessionID})
}

// handleRemoteplayStandby — la console de cette partie en veille, la partie continue (facadeStandby) : elle se
// termine quand la console s'éteint (chantier 69).
func (server *Server) handleRemoteplayStandby(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("id")
	record, ok := server.manager.LookupRemoteplay(sessionID)
	if !ok {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}
	if !server.mayEndSession(sessionID, record.Owner, auth.Username(r.Context()), auth.IsAdmin(r.Context())) {
		writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
		return
	}
	if status := server.askConsoleStandby(r.Context(), sessionID, record.Port); status != http.StatusOK {
		writeErrorCode(w, http.StatusBadGateway, "standby_failed", "the console did not take the standby")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessionId": sessionID, "standby": true})
}

// launchInstall — une installation de jeu PC demandée au lancement (chantier 99) : son emplacement, `disk` vide pour le
// dossier de ce serveur.
type launchInstall struct {
	Disk string `json:"disk"`
	// Update — une mise à jour du jeu à installer dans son installation à `disk` (chantier 99, correctif A) : son nom
	// dans le dossier updates de sa source. Vide : son installateur.
	Update string `json:"update"`
}

// installUpdate — la mise à jour demandée au lancement (correctif A) ; vide : l'installateur, ou pas d'installation.
func installUpdate(install *launchInstall) string {
	if install == nil {
		return ""
	}

	return strings.TrimSpace(install.Update)
}

// installOn — l'emplacement d'une installation demandée au lancement ; vide : le dossier de ce serveur.
func installOn(install *launchInstall) string {
	if install == nil {
		return ""
	}

	return strings.TrimSpace(install.Disk)
}

func (server *Server) handleLaunch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Game       string `json:"game"`
		GameID     string `json:"game_id"`
		ConsoleID  string `json:"console_id"`
		Username   string `json:"username"`
		Resolution string `json:"resolution"`
		FPS        int    `json:"fps"`
		Bitrate    int    `json:"bitrate"`
		// LaunchID — le même contrat que le lancement rétro : le navigateur
		// fabrique l'identifiant AVANT d'appeler et écoute déjà dessus. Vide :
		// personne n'écoute, et `publish` ne coûte qu'un verrou.
		LaunchID string `json:"launchId"`
		// Core — l'émulateur choisi dans la fiche ; vide, celui de l'image.
		Core string `json:"core"`
		// Language — la langue de la page qui lance (chantier 21), comme pour
		// le rétro.
		Language string `json:"language"`
		// Choices — le préréglage du jeu changé dans sa fiche pour ce lancement (chantier 95, game_preset_api.go).
		Choices emuparams.Choices `json:"choices"`
		// Install — ce lancement installe le jeu PC à cet emplacement (chantier 99, Réglages › PC) : `disk`
		// vide, le dossier de ce serveur. Administrateur seul (manager.ErrInstallAdminOnly).
		Install *launchInstall `json:"install"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid request body")
		return
	}

	// UN ÉMULATEUR QU'AUCUNE IMAGE NE PORTE SE REFUSE, au lieu de lancer un
	// autre à sa place (docker.StreamexCores). La fiche d'ici le grise déjà ;
	// ce refus vaut pour un pair, dont la fiche ne juge pas nos émulateurs.
	core := strings.TrimSpace(body.Core)
	if cores := docker.StreamexCores(body.ConsoleID); core != "" && len(cores) > 0 && !slices.Contains(cores, core) {
		writeErrorCode(w, http.StatusUnprocessableEntity, "emulator_not_here", fmt.Sprintf("%s does not run on this server: its %s images run %s", core, body.ConsoleID, strings.Join(cores, ", ")))
		return
	}

	// The JWT is authoritative — the body username is only a fallback for
	// callers that still send it.
	username := auth.Username(r.Context())
	if username == "" {
		username = body.Username
	}

	gameIdentifier := body.Game
	if gameIdentifier == "" {
		gameIdentifier = body.GameID
	}

	// LA PARTIE SANS JEU D'UNE BOUTIQUE (chantier 98) : Steam en Big Picture, sur le compte Steam du serveur — sa
	// connexion, sa bibliothèque, son magasin et ses achats. Réservée à l'administrateur. Une console sans jeu n'a rien
	// à lancer.
	if strings.TrimSpace(gameIdentifier) == "" {
		if !consoles.IsStore(body.ConsoleID) {
			writeErrorCode(w, http.StatusBadRequest, "bad_request", "a game is required")
			return
		}
		if !auth.IsAdmin(r.Context()) {
			writeErrorCode(w, http.StatusForbidden, "admin_only", "only an administrator opens "+consoles.NameOf(body.ConsoleID)+" without a game")
			return
		}
	}

	// One playing session per user across platforms (étape 4 — the same
	// guard as retro/remoteplay).
	// LES ÉTAPES PARTENT VERS L'IDENTIFIANT DE LANCEMENT, ici comme pour le
	// rétro : « session demandée » n'est pas une notion d'émulation, et les
	// deux gardes ci-dessous sont littéralement le même code.
	launchID := body.LaunchID
	server.launches.publish(launchID, "session.requested", body.ConsoleID)

	if otherID, already := server.alreadyPlaying(username); already {
		server.launches.fail(launchID, "session.requested", "playing_elsewhere", "already playing another session")
		server.writeAlreadyPlaying(w, otherID)
		return
	}
	if owned, players, goesOn := server.ownedGameGoesOn(username); goesOn {
		server.launches.fail(launchID, "session.requested", "game_goes_on", "your game goes on without you")
		server.writeOwnedGameGoesOn(w, owned, players)
		return
	}

	// LE FIRMWARE REQUIS, comme pour une partie rétro (#393) : la PS3 sans son
	// PS3UPDAT.PUP, la Switch sans ses prod.keys démarraient quand même, et
	// l'émulateur échouait à sa façon.
	if err := server.requireBios(body.ConsoleID); err != nil {
		server.launches.fail(launchID, "bios.required", "bios_missing", err.Error())
		writeErrorCode(w, http.StatusPreconditionFailed, "bios_missing", err.Error())

		return
	}

	// L'ÉMULATEUR DE LA FICHE, SINON CELUI DE LA CONSOLE (chantier 53,
	// console_defaults.go) : la fiche choisit pour ce lancement ; sans choix,
	// celui de la version en service.
	core = server.streamexCoreFor(body.ConsoleID, core)

	// L'ÉMULATEUR DE L'IMAGE (chantier 29) : elle le déballe au lancement
	// depuis cores/<console>/. Absent, le conteneur s'arrêterait au démarrage ;
	// on le dit avant, en nommant le fichier.
	if err := server.requireEmulator(r.Context(), body.ConsoleID, core); err != nil {
		server.launches.fail(launchID, "emulator.required", "emulator_missing", err.Error())
		writeErrorCode(w, http.StatusPreconditionFailed, "emulator_missing", err.Error())

		return
	}
	// LE FICHIER QU'IL DÉBALLERA, nommé au conteneur : la version en service,
	// sinon le dernier déposé — celui que l'écran de la console montre.
	emulatorFile := ""
	if need, ok := server.requiredEmulatorFor(r.Context(), body.ConsoleID, core); ok {
		emulatorFile, _, _ = server.emulatorInUse(need)
	}

	// Temporary per-platform cap (étape 4).
	release, reserved := server.reserveSpawn(w, "streamex")
	if !reserved {
		server.launches.fail(launchID, "session.requested", "too_many_sessions", "too many sessions running")
		return
	}
	defer release()

	// Un paramètre réservé à l'administrateur (l'internet d'un jeu PC, #933) ne se change que par lui : le compte le dit,
	// jamais la requête.
	body.Choices.ByAdmin = auth.IsAdmin(r.Context())
	session, err := server.manager.Launch(r.Context(), body.ConsoleID, username, gameIdentifier, manager.LaunchSettings{
		Resolution:    body.Resolution,
		FPS:           body.FPS,
		Bitrate:       body.Bitrate,
		Language:      body.Language,
		Core:          core,
		EmulatorFile:  emulatorFile,
		Choices:       body.Choices,
		MayInstall:    auth.IsAdmin(r.Context()),
		Install:       body.Install != nil,
		InstallOn:     installOn(body.Install),
		InstallUpdate: installUpdate(body.Install),
	},
		// Les deux étapes que seul le manager connaît — conteneur créé, puis
		// conteneur qui répond.
		func(step, detail string) { server.launches.publish(launchID, step, detail) },
	)
	if err != nil {
		// ANNONCÉ AVANT LE TRI DES CAUSES, à la différence du chemin rétro qui
		// rend la main sur une image manquante SANS rien dire au canal : l'écran
		// resterait alors sur sa dernière étape, à tourner, pour un échec déjà
		// connu. Une cause d'échec se raconte, quelle qu'elle soit.
		server.launches.fail(launchID, "container.creating", "session_failed", err.Error())
		switch {
		case errors.Is(err, manager.ErrInvalidUsername):
			writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid username")
		case errors.Is(err, manager.ErrGameNotFound):
			writeErrorCode(w, http.StatusNotFound, "session_failed", err.Error())
		case errors.Is(err, manager.ErrChoicesRefused):
			writeErrorCode(w, http.StatusUnprocessableEntity, "choices_refused", err.Error())
		case errors.Is(err, manager.ErrInstallAdminOnly):
			writeErrorCode(w, http.StatusForbidden, "install_admin_only", err.Error())
		case errors.Is(err, manager.ErrNotInstalled):
			writeErrorCode(w, http.StatusConflict, "not_installed", err.Error())
		case errors.Is(err, manager.ErrUpdateNeedsInstall):
			writeErrorCode(w, http.StatusConflict, "update_needs_install", err.Error())
		case errors.Is(err, manager.ErrUpdateNotFound):
			writeErrorCode(w, http.StatusNotFound, "update_not_found", err.Error())
		case errors.Is(err, docker.ErrInstallsDiskAbsent):
			writeErrorCode(w, http.StatusConflict, "installs_disk_absent", err.Error())
		case errors.Is(err, manager.ErrConsoleLimitReached):
			// Le plafond de la console, comme pour le rétro : une partie Steam tourne déjà (chantier 98), ou le
			// nombre de parties réglé pour cette console est atteint.
			writeErrorCode(w, http.StatusConflict, "session_failed", err.Error())
		case errors.Is(err, docker.ErrImageMissing):
			// Same as the retro path: not broken, just not built. The generic
			// "session could not be started" below hid the one cause the
			// operator can actually do something about.
			slog.Error("launch failed: image missing", "error", err, "console", body.ConsoleID)
			writeErrorCode(w, http.StatusServiceUnavailable, "image_rebuilding", "the game image for this console is being rebuilt — try again in a few minutes")
		case errors.Is(err, docker.ErrImageNotInstalled):
			slog.Error("launch failed: image not installed", "error", err, "console", body.ConsoleID)
			writeErrorCode(w, http.StatusServiceUnavailable, "image_missing", imageNotInstalledMessage)
		default:
			slog.Error("launch failed", "error", err, "username", username, "game", gameIdentifier)
			writeErrorCode(w, http.StatusInternalServerError, "session_failed", "session could not be started")
		}
		return
	}

	// LA DERNIÈRE ÉTAPE PORTE LA SESSION, comme pour le rétro : c'est elle qui
	// dit à l'écran où aller écouter la suite. Sans elle le salon resterait
	// ouvert jusqu'à son TTL, et la page n'apprendrait jamais l'identifiant par
	// le canal qu'elle écoute.
	server.launches.done(launchID, session.SessionID)
	server.rememberLaunched(r.Context(), username, body.ConsoleID, session.Reference)
	writeJSON(w, http.StatusOK, session)
	// L'INSTALLATION D'UN JEU PC A ÉCRIT SON CORRECTIF (l'émulateur et les réglages de l'installation, que chaque
	// lancement reprend) : Réglages › Correctifs le montre sans attendre un nouveau parcours.
	if body.ConsoleID == "pc" && body.Install != nil && installUpdate(body.Install) == "" {
		server.refreshSelf(listing.Patches)
	}
}

// handleStreamexStop — see handleRetroStop's own doc for why the ownership
// check lives here rather than relying on an already-open connection.
// Named explicitly (not the bare "handleStop" it used to be, registered
// under an unprefixed route) to match handleRetroStop/handleRemoteplayStop
// — the generic name/route read as "works for any platform" when it only
// ever covered streamex, confusing next to its siblings (flagged live
// 2026-08-21 debugging the PS5 stop button).
func (server *Server) handleStreamexStop(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("id")

	session, ok := server.manager.LookupStreamex(sessionID)
	if !ok {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}
	if handled, status := server.endThroughChild(r.Context(), sessionID, session.Container, session.Port, auth.Username(r.Context()), auth.IsAdmin(r.Context())); handled {
		if status == http.StatusForbidden {
			writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
			return
		}
		server.manager.StopStreamex(r.Context(), sessionID)
		writeJSON(w, http.StatusOK, map[string]any{"session_id": sessionID, "state": "stopped"})
		return
	}
	if !server.mayEndSession(sessionID, session.Owner, auth.Username(r.Context()), auth.IsAdmin(r.Context())) {
		writeErrorCode(w, http.StatusForbidden, "not_your_session", "not your session")
		return
	}

	if !server.manager.StopStreamex(r.Context(), sessionID) {
		writeErrorCode(w, http.StatusNotFound, "session_not_found", "session not found")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"session_id": sessionID, "state": "stopped"})
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": data})
}

// spawnReservations — les lancements passés par le plafond et pas encore
// finis, par plateforme. Zéro-valeur utilisable.
type spawnReservations struct {
	mu      sync.Mutex
	pending map[string]int
}

// reserveSpawn rejects a spawn when the platform's temporary
// concurrent-session cap (étape 4) is reached — checked before every
// launch, same envelope as writeAlreadyPlaying so the frontend maps it.
//
// UNE RÉSERVATION, PAS UN COMPTE (#601) : les parties déjà là ET les
// lancements en cours. Compter les seules parties laissait passer tous les
// lancements simultanés de comptes différents — chacun voyait la place libre,
// aucun n'existait encore. La place se rend à la fin du lancement (`release`,
// à différer) : réussi, la partie compte désormais dans le registre.
func (server *Server) reserveSpawn(w http.ResponseWriter, platform string) (release func(), ok bool) {
	maximum, capped := registry.SpawnCap(platform)
	if !capped {
		return func() {}, true
	}

	server.spawns.mu.Lock()
	defer server.spawns.mu.Unlock()
	if server.pool.ActiveCount(platform)+server.spawns.pending[platform] >= maximum {
		writeErrorCode(w, http.StatusConflict, "too_many_sessions", fmt.Sprintf("too many concurrent %s sessions (limit %d)", platform, maximum))

		return nil, false
	}
	if server.spawns.pending == nil {
		server.spawns.pending = map[string]int{}
	}
	server.spawns.pending[platform]++

	return func() {
		server.spawns.mu.Lock()
		defer server.spawns.mu.Unlock()
		server.spawns.pending[platform]--
	}, true
}

// writeAlreadyPlaying answers the cross-platform one-player rule with the
// other session's id/platform/reference — the frontend turns this 409 into a
// "switch to this screen?" confirm (stop the other session, then relaunch)
// instead of a dead-end error toast (Games.jsx's handleConflict).
func (server *Server) writeAlreadyPlaying(w http.ResponseWriter, otherID string) {
	platform, reference := "", ""
	if other, found := server.pool.Lookup(otherID); found {
		platform, reference = other.Platform, other.Reference
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusConflict)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"success":                false,
		"errorCode":              "playing_elsewhere",
		"errorMessage":           "you already have an active player session elsewhere: " + otherID,
		"activeSessionId":        otherID,
		"activeSessionPlatform":  platform,
		"activeSessionReference": reference,
	})
}

// writeOwnedGameGoesOn — 409 « ta partie continue sans toi » (#276). Même forme
// que writeAlreadyPlaying, plus de quoi dire à qui on la couperait : la page
// propose d'y retourner ou de la terminer pour tout le monde.
//
// LE CORPS NU, comme writeAlreadyPlaying — pas writeJSON, qui l'emballe dans
// `{success: true, data: …}` : la page lit les champs à la racine, et un refus
// emballé lui arrivait sans `activeSessionId` ni message (« Failed to load
// games. » au lieu de la question, vu au premier essai le 2026-10-09).
func (server *Server) writeOwnedGameGoesOn(w http.ResponseWriter, session registry.Session, players []string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusConflict)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"success":                false,
		"errorCode":              "game_goes_on",
		"errorMessage":           "your game goes on without you: " + session.ID,
		"ownedGameGoesOn":        true,
		"activeSessionId":        session.ID,
		"activeSessionPlatform":  session.Platform,
		"activeSessionReference": session.Reference,
		"activeSessionTitle":     session.Title,
		"activeSessionPlayers":   players,
	})
}

// writeErrorCode — LE SEUL ÉCRIVAIN D'UN REFUS (chantier 59, P5 ; le porteur :
// « Un code oui ») : chaque refus porte un code, que la page traduit une fois
// (`kernelErrors.<code>`, sinon `common.errorCodes.<code>`, libs/api.js) ; le
// message, en anglais, ne sert qu'aux journaux et ne s'affiche jamais. Il
// n'existe plus de refus sans code : writeError est parti.
func codeOr(code, fallback string) string {
	if code != "" {
		return code
	}

	return fallback
}

// writeErrorCode — un refus : son statut, son code, son message.
func writeErrorCode(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "errorCode": code, "errorMessage": message})
}

// LA POLITIQUE D'ORIGINE APPARTIENT À LA PORTE D'ENTRÉE, ET À ELLE SEULE.
//
// Ce kernel est un proxy pour trois familles de conteneurs de session, et
// chacun pose ses propres en-têtes CORS. Ils s'AJOUTENT aux nôtres — même
// `Header()`, même réponse — et le navigateur reçoit
// « Access-Control-Allow-Origin: *, * ». Deux valeurs là où une seule est
// permise : il refuse une réponse qui a pourtant abouti, ce qui se lit
// « ERR_FAILED 200 (OK) » et ne ressemble à rien de connu.
//
// Vu deux fois en une journée (2026-09-07), sur deux proxys différents — la
// configuration TURN, puis le profil de manette d'une session streamex. Le
// corriger proxy par proxy garantissait une troisième fois : c'est la SORTIE
// qu'il faut tenir, pas chaque chemin qui y mène.
//
// D'où l'enveloppe : au moment d'écrire l'en-tête, quoi qu'aient ajouté les
// couches du dessous, ces trois-là sont ramenés à une valeur unique — la
// nôtre. `Set` remplace toutes les valeurs, c'est exactement ce qu'il faut.
//
// `Authorization` EN TOUTES LETTRES à côté de `*` (chantier 100) : la norme ne
// le compte pas dans le joker, et le client de la fédération (une page sur
// n'importe quel navigateur) appelle chaque serveur d'une autre origine avec
// son jeton. Chromium tolère encore le joker seul ; on ne bâtit pas dessus.
func normalizeCORS(header http.Header) {
	header.Set("Access-Control-Allow-Origin", "*")
	header.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
	header.Set("Access-Control-Allow-Headers", "Authorization, *")
}

// corsWriter — normalise juste avant l'envoi, et laisse tout le reste passer.
//
// `Hijack` et `Flush` sont RÉIMPLÉMENTÉS et ce n'est pas de la politesse :
// envelopper un ResponseWriter lui fait perdre les interfaces qu'il portait,
// et ce kernel relaie des WebSockets (le canal de session, les entrées). Sans
// Hijack, chaque poignée de main échouerait — la manette encore, par un autre
// chemin.
type corsWriter struct {
	http.ResponseWriter
	normalized bool
}

func (writer *corsWriter) normalize() {
	if !writer.normalized {
		writer.normalized = true
		normalizeCORS(writer.Header())
	}
}

func (writer *corsWriter) WriteHeader(status int) {
	writer.normalize()
	writer.ResponseWriter.WriteHeader(status)
}

func (writer *corsWriter) Write(payload []byte) (int, error) {
	writer.normalize()

	return writer.ResponseWriter.Write(payload)
}

func (writer *corsWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hijacker, ok := writer.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, errors.New("response writer does not support hijacking")
	}

	return hijacker.Hijack()
}

func (writer *corsWriter) Flush() {
	if flusher, ok := writer.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		normalizeCORS(w.Header())
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)

			return
		}

		next.ServeHTTP(&corsWriter{ResponseWriter: w}, r)
	})
}

// streamexReference — la référence qu'une partie Streamex porte dans la file
// des parties : celle du jeu dans la bibliothèque, sinon l'identifiant court de
// son catalogue (une partie lancée par son titre, ou d'avant le 2026-11-15).
func streamexReference(session manager.Session) string {
	if session.Reference != "" {
		return session.Reference
	}

	return session.GameID
}

// padUnlessConsole — la manette d'une partie, quand ce n'est pas celle de sa console (registry.Session.Pad).
func padUnlessConsole(pad, console string) string {
	if pad == console {
		return ""
	}

	return pad
}
