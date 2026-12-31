// Package manager is the live-session engine — the raison d'être of the
// sessions service. One game session per player, TTL watchdog, Docker labels
// as the source of truth, and WS push with snapshot semantics (subscribers
// re-fetch a fresh snapshot instead of receiving queued payloads).
package manager

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"gameflex/consoles"
	"gameflex/emuparams"
	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/docker"
	"gameflex/sessionstatus"
	"gameflex/storage"
	"gameflex/storage/installs"
	"gameflex/storage/saves"
)

var (
	ErrInvalidUsername    = errors.New("invalid username")
	ErrUnsupportedConsole = errors.New("unsupported console")
	ErrGameNotFound       = errors.New("game not found")
	// ErrNothingToLaunch — le jeu est là, et rien de ce qu'il range ne se lance : un paquet PS5 (#431), une archive, une ISO de PC sans programme.
	ErrNothingToLaunch = errors.New("nothing in this game can be launched")
	// ErrCopyRefused — aucun port n'accepte cette copie du jeu, ou pas celui qu'on demande (chantier 91).
	ErrCopyRefused = errors.New("this port does not accept this copy of the game")
	// ErrChoicesRefused — un choix du préréglage que celui du jeu n'offre pas (chantier 95, docker.CheckLaunchChoices).
	ErrChoicesRefused      = errors.New("launch choices refused")
	ErrConsoleLimitReached = errors.New("console session limit reached")
	// ErrInstallAdminOnly — une installation de jeu PC demandée par qui n'est pas administrateur (chantier 99 ; le
	// porteur, 2026-12-06 : « C'est l'admin qui doit décider ou pas de l'installer »).
	ErrInstallAdminOnly = errors.New("only an administrator installs this game, from Settings › PC")
	// ErrNotInstalled — un jeu PC qui n'est installé nulle part : il ne se joue pas avant (Réglages › PC).
	ErrNotInstalled = errors.New("this game is not installed: an administrator installs it from Settings › PC")
	// ErrUpdateNeedsInstall — une mise à jour de jeu PC (chantier 99, correctif A) demandée là où il n'est pas installé
	// par son installateur : elle s'exécute dans son installation, il en faut une.
	ErrUpdateNeedsInstall = errors.New("this game is not installed here by its installer: its update has nothing to update")
	// ErrUpdateNotFound — une mise à jour qui n'est pas dans le dossier updates de sa source.
	ErrUpdateNotFound = errors.New("this update is not in the game's updates folder")
	// ErrStepNotFound — une étape d'installation (`#1103`) qui n'est pas un programme de la source du jeu.
	ErrStepNotFound = errors.New("this installation step is not a program of the game's folder")
)

var usernamePattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,32}$`)

// Session is one spawned streamex session container.
type Session struct {
	BaseSession
	Game    string `json:"game"`
	Console string `json:"console"`
	// Reference — la référence du jeu dans la bibliothèque (storage.RomID),
	// celle que la page a lancée : elle reconnaît ainsi la fiche du jeu en cours
	// (« Reprendre » au lieu de « Jouer » grisé). Vide : inconnue
	// (launchReference), un client de boutique ouvert sans jeu.
	Reference string `json:"reference,omitempty"`
	// Pad — la console dont le jeu lit la manette (consoles.PadOf) : celle du jeu, qui n'est pas celle de la partie quand un port le
	// lance (Astro Bot : la DualSense). La page dessine celle-là, sauf pour un jeu PC ou Steam, où chaque joueur choisit la sienne.
	Pad string `json:"pad,omitempty"`
	// Private — LA PARTIE QUE SEUL SON PROPRIÉTAIRE VOIT (`#838`) : ce qu'un administrateur ouvre depuis les Réglages
	// pour y travailler, pas pour jouer — le client d'une boutique sans jeu (Steam, Réglages › PC › Steam : sa
	// connexion, sa carte bancaire, ses achats), l'installation d'un jeu PC ou d'une mise à jour (Réglages › PC).
	// Jamais dans « En direct », ni chez les amis de la fédération (registry.Session.Private).
	Private bool `json:"-"`
	// GameConsole — la console du jeu (docker.SpawnSpec.GameConsole) : une autre pour un jeu de « PC (Ports) » (Uses).
	GameConsole string `json:"-"`
}

// Uses — cette partie se sert-elle des fichiers de cette console, ses sauvegardes et son cache ? La sienne, et celle du jeu qu'un port lance.
func (s *Session) Uses(console string) bool { return s.Console == console || s.GameConsole == console }

// gamePatchID — l'identifiant sous lequel un jeu a son correctif (emuparams) : celui qu'il porte (storage.GameTitleID),
// ou, pour un jeu PC qui n'en a pas, sa référence dans la bibliothèque.
func gamePatchID(console, gamePath, reference string) string {
	if console == "pc" {
		return reference
	}

	return storage.GameTitleID(gamePath)
}

// GamePatchID — gamePatchID, pour la fiche qui montre le préréglage d'un jeu.
func GamePatchID(console, gamePath, reference string) string {
	return gamePatchID(console, gamePath, reference)
}

// launchReference — la référence de bibliothèque d'un lancement : l'identifiant
// demandé quand il en a la forme ; sinon celle du jeu que le catalogue a trouvé
// — la page lance une console récente par le TITRE du jeu —, dérivée comme la
// bibliothèque la dérive (storage.RomID de « console/entrée », l'entrée étant
// le nom sur le disque sous le dossier de la console : un fichier, ou le
// dossier d'un jeu-dossier).
func launchReference(console, gameIdentifier string, game catalog.Game) string {
	if identifier := strings.TrimSpace(gameIdentifier); storage.IsRomID(identifier) {
		return identifier
	}
	entry := strings.SplitN(filepath.ToSlash(game.RelPath), "/", 2)[0]
	if entry == "" {
		return ""
	}

	return storage.RomID(console, entry)
}

// sessionTitle — le nom d'une partie : celui que le catalogue donne au jeu, sauf sur PC, où il le nomme par ce qu'il
// lance (`#928`) — « SETUP » pour un installateur, le même pour presque tous —, et le menu de la partie, son conteneur
// et le journal du kernel portaient ce nom. Un jeu PC s'appelle comme son dossier (installs.PCGame), le nom de son
// installation et de ses sauvegardes. Le catalogue garde le sien, qui sert à résoudre le jeu.
func sessionTitle(console string, game catalog.Game) string {
	if console != "pc" || game.RelPath == "" {
		return game.Title
	}

	return installs.PCGame(game.RelPath)
}

func (s *Session) base() *BaseSession { return &s.BaseSession }

// RetroSession is one spawned retrogaming session container — the
// one-container-per-session model, mirroring the external consoles. The
// container runs the retrogaming binary in standalone child mode (see
// docker.RetroSpawnSpec); the frontend reaches it through this service's
// own WS relay, never through play/watch URLs.
type RetroSession struct {
	BaseSession
	ConsoleID string `json:"console_id"`
	Reference string `json:"reference"`
	Title     string `json:"title"`
	Core      string `json:"core"`
	Bios      string `json:"bios"`
	// MaxPlayers is this console's real controller-port count (shared
	// consoles registry), fixed at launch.
	MaxPlayers int `json:"-"`
}

func (s *RetroSession) base() *BaseSession { return &s.BaseSession }

type Manager struct {
	config        config.Config
	dockerHandler *docker.Client
	catalogs      map[string]*catalog.Catalog

	// diskCatalogs — les catalogues streamex des disques internes (chantier
	// 23), un par disque et par console, créés à la première demande :
	// « <disque>/<console> » → catalogue.
	diskCatalogsMu sync.Mutex
	diskCatalogs   map[string]*catalog.Catalog

	sessions    *sessionStore[Session, *Session]
	retro       *sessionStore[RetroSession, *RetroSession]
	remoteplay  *sessionStore[RemoteplaySession, *RemoteplaySession]
	subMu       sync.Mutex
	subscribers map[chan struct{}]bool

	// baselines — la première mesure de chaque partie, pour les écarts du
	// panneau de performances (sessionstatus.Baselines).
	baselines sessionstatus.Baselines

	// boots — la boîte de chaque lancement en cours, où son child pousse son
	// démarrage (exits.go, ReportBoot).
	bootMu sync.Mutex
	boots  map[string]chan docker.BootReport
}

func New(dockerHandler *docker.Client, catalogs map[string]*catalog.Catalog, cfg config.Config) *Manager {
	manager := &Manager{
		config:        cfg,
		dockerHandler: dockerHandler,
		catalogs:      catalogs,
		diskCatalogs:  map[string]*catalog.Catalog{},
		sessions:      newSessionStore[Session, *Session](),
		retro:         newSessionStore[RetroSession, *RetroSession](),
		remoteplay:    newSessionStore[RemoteplaySession, *RemoteplaySession](),
		subscribers:   map[chan struct{}]bool{},
		boots:         map[string]chan docker.BootReport{},
	}

	manager.adoptExisting()
	go manager.watchExits()

	return manager
}

// adoptExisting rebuilds every platform's records from live Docker
// containers at startup — a kernel restart (air hot-reload) must not strand
// sessions the daemon still has running. Each platform's adoption is
// independent: an error on one (e.g. AdoptExistingRetro) must not skip the
// others — a bug found while writing this generic version (the old code
// had a bare `return` on error that silently skipped remoteplay adoption
// whenever retro's adoption failed).
func (manager *Manager) adoptExisting() {
	adopted, err := manager.dockerHandler.AdoptExisting(context.Background())
	if err != nil {
		slog.Warn("adopting existing sessions failed", "error", err)
	}
	for _, adoptedSession := range adopted {
		session := manager.sessionFromAdopted(adoptedSession)
		manager.sessions.register(session)
		slog.Info("adopted session", "session_id", session.SessionID, "container", session.Container)
	}

	// Retro containers too — a service restart must not strand live
	// emulation (or worse, let the streamex TTL reap it as a foreign
	// record; the docker-side adoption now separates retro from streamex).
	adoptedRetro, err := manager.dockerHandler.AdoptExistingRetro(context.Background())
	if err != nil {
		slog.Warn("adopting existing retro sessions failed", "error", err)
	}
	for _, adoptedSession := range adoptedRetro {
		record := &RetroSession{
			BaseSession: BaseSession{
				SessionID: adoptedSession.SessionID,
				Container: adoptedSession.Container,
				Owner:     adoptedSession.Owner,
				Port:      adoptedSession.Port,
				StartedAt: startedAtOf(adoptedSession.StartedAt),
				State:     "running",
			},
			ConsoleID:  adoptedSession.ConsoleID,
			Reference:  adoptedSession.Reference,
			Title:      adoptedSession.Title,
			Core:       adoptedSession.Core,
			Bios:       adoptedSession.Bios,
			MaxPlayers: manager.Seats(adoptedSession.ConsoleID),
		}
		manager.retro.register(record)
		slog.Info("adopted retro session", "session_id", record.SessionID, "container", record.Container)
	}

	// Remoteplay containers too — a kernel restart (air hot-reload) must
	// not strand a live PS5 session: an unadopted container is invisible
	// to the manager, so the next Connect would spawn a SECOND Takion for
	// the same console (handshake 403, or a degraded stream whose feedback
	// keys never arrive — frozen video and dead input, seen live).
	adoptedRemoteplay, err := manager.dockerHandler.AdoptExistingRemoteplay(context.Background())
	if err != nil {
		slog.Warn("adopting existing remoteplay sessions failed", "error", err)
	}
	for _, adoptedSession := range adoptedRemoteplay {
		record := &RemoteplaySession{
			BaseSession: BaseSession{
				SessionID: adoptedSession.SessionID,
				Container: adoptedSession.Container,
				Owner:     adoptedSession.Owner,
				Port:      adoptedSession.Port,
				StartedAt: startedAtOf(adoptedSession.StartedAt),
				State:     "running",
			},
			HostID:   adoptedSession.HostID,
			HostName: adoptedSession.HostName,
			HostType: adoptedSession.HostType,
		}
		manager.remoteplay.register(record)
		slog.Info("adopted remoteplay session", "session_id", record.SessionID, "container", record.Container, "port", record.Port)
	}
}

// startedAtOf — l'heure de lancement d'une partie retrouvée : la création de
// son conteneur, ou maintenant si Docker ne l'a pas dite.
func startedAtOf(created time.Time) time.Time {
	if created.IsZero() || created.Unix() <= 0 {
		return time.Now()
	}

	return created
}

func (manager *Manager) sessionFromAdopted(adopted docker.AdoptedSession) *Session {
	return &Session{
		BaseSession: BaseSession{
			SessionID: adopted.SessionID,
			Container: adopted.Container,
			Owner:     adopted.Owner,
			Port:      adopted.Port,
			StartedAt: startedAtOf(adopted.StartedAt),
			State:     "running",
		},
		Game:      adopted.Game,
		Console:   adopted.Console,
		Reference: adopted.Reference,
		Pad:       consoles.PadOf(adopted.GameConsole),
		Private:   adopted.Private,

		GameConsole: adopted.GameConsole,
	}
}

// LaunchSettings — le flux qu'un lancement demande, choisi dans CE navigateur
// (l'engrenage d'un jeu, edge : GameSettings.jsx), et la langue de la page.
// Tout est revalidé ci-dessous ; une définition absente prend le défaut de la
// console (la sienne au rétro, 720p ailleurs : `consoles.DefaultResolutionOf`),
// une cadence absente 60.
type LaunchSettings struct {
	Resolution string // une taille de l'échelle que la console propose (« console » au rétro), ramenée à elles sinon
	FPS        int    // 15-120, otherwise → 60
	Bitrate    int    // kbps, 500-40000 (« Auto » : mesuré par la page), otherwise 0 = le repli de l'encodeur
	Language   string // the page's language, "fr" | "en" (chantier 21), otherwise ignored
	// Core — l'émulateur choisi sur la fiche, au nom du registre ; vide, le
	// premier de la console (#438 : Eden, puis Citron, pour la Switch).
	Core string
	// EmulatorFile — le fichier de cores/<console>/ que l'image déballera :
	// la version en service (chantier 53), sinon le dernier déposé. Vide :
	// l'image prend le dernier déposé d'elle-même.
	EmulatorFile string
	// Choices — ce que le préréglage de la fiche change pour ce lancement (chantier 95) : revalidé avant tout
	// (docker.CheckLaunchChoices), puis posé par-dessus la fiche du jeu.
	Choices emuparams.Choices
	// Disk — LE DISQUE DE LA COPIE QUE LA PAGE MONTRAIT (`#1067`), et pour un jeu PC celui où il est installé : elle se joue, quand
	// le jeu est aussi ailleurs. Vide, ou parti : la bibliothèque, puis les disques dans l'ordre de leur nom.
	Disk string
	// MayInstall — qui lance est administrateur : il peut lancer l'installateur d'un jeu PC (chantier 99), depuis
	// Réglages › PC.
	MayInstall bool
	// Install — ce lancement installe le jeu PC (son installateur, dans une partie) à l'emplacement InstallOn : vide,
	// le dossier de ce serveur ; sinon un disque interne présent (Réglages › PC, la pré-installation).
	Install   bool
	InstallOn string
	// InstallUpdate — ce lancement installe cette mise à jour du jeu PC (chantier 99, correctif A ; son nom dans le
	// dossier updates de sa source, storage.PCUpdates) dans son installation à InstallOn, au lieu de son installateur.
	InstallUpdate string
	// InstallSteps — L'INSTALLATION EN PLUSIEURS ÉTAPES (`#1103`), choisie avant de la lancer : les programmes de la source du jeu (storage.PCPrograms) à lancer
	// l'un après l'autre. Vide : son installateur seul.
	InstallSteps []string
}

// normalizeLaunchSettings revalidates what the form sent, with the table and
// the bounds the phone uses too (`consoles.OfferedResolution`, `StreamFPS`,
// `StreamBitrate`): the resolution becomes the container's RESOLUTION env
// format (streamex contract, docs/GAMEFLEX.md).
//
// LA TAILLE EST L'UNE DE CELLES QUE LA CONSOLE PROPOSE ICI (chantier 108,
// config.Live.StreamSizesOf) : une taille éteinte par l'administrateur ne part
// pas, même demandée par une page d'avant. Sans choix, celle de la console au
// rétro, 720p ailleurs, à 60 images. « Résolution de la console » ne pose
// aucune taille (vide) : le canevas du rétro suit le jeu, et son cœur garde sa
// résolution interne.
func normalizeLaunchSettings(console string, settings LaunchSettings) LaunchSettings {
	resolution := consoles.OfferedResolution(console, settings.Resolution, config.CurrentLive().StreamSizesOf(console))
	settings.Resolution = ""
	if width, height, ok := consoles.StreamSize(resolution); ok {
		settings.Resolution = fmt.Sprintf("%dx%d", width, height)
	}
	settings.FPS = consoles.StreamFPS(settings.FPS)
	settings.Bitrate = consoles.StreamBitrate(settings.Bitrate)
	settings.Language = consoles.Language(settings.Language)
	return settings
}

func (manager *Manager) Launch(
	ctx context.Context, console, username, gameIdentifier string,
	settings LaunchSettings, progress func(step, detail string),
) (*Session, error) {
	// LA MÊME COUTURE QUE `LaunchRetro`, et volontairement à l'identique : un
	// conteneur qu'on crée puis qu'on attend, c'est la même chose ici et là, et
	// c'est la plus longue attente du parcours. Le manager ignore qu'un canal
	// existe — il annonce, quelqu'un écoute ou personne.
	announce := func(step, detail string) {
		if progress != nil {
			progress(step, detail)
		}
	}

	if !usernamePattern.MatchString(username) {
		return nil, ErrInvalidUsername
	}

	// Revalidate everything the form can send — an empty/invalid resolution
	// or frame rate becomes 720p at 60; an empty bitrate stays 0, the
	// console's fallback downstream (docker.go).
	settings = normalizeLaunchSettings(console, settings)

	gameCatalog := manager.catalogs[console]
	if gameCatalog == nil && console != consoles.PortsID {
		return nil, ErrUnsupportedConsole
	}

	// LA COPIE QUE LA PAGE MONTRAIT, SINON LA BIBLIOTHÈQUE PRINCIPALE, PUIS LES
	// DISQUES INTERNES dans l'ordre de leur nom (chantier 23, `#1067`) : un jeu a
	// la même référence partout (resolveGame).
	//
	// SANS JEU, UNE BOUTIQUE SEULE (chantier 98) : Steam en Big Picture, où l'on se connecte et installe ses jeux. Une
	// console sans jeu n'a rien à lancer.
	var (
		game          catalog.Game
		gamePath      string
		gamesHostDir  string
		withoutSource bool
		installsOn    string
		err           error
	)
	// LA CONSOLE DU JEU : la sienne, sauf pour « PC (Ports) » (`#1102`), dont chaque jeu est à une autre.
	gameConsole := console
	storeClient := strings.TrimSpace(gameIdentifier) == "" && consoles.IsStore(console)
	if console == consoles.PortsID {
		found, err := manager.resolvePorted(ctx, gameIdentifier, settings.Disk, settings.Core)
		if err != nil {
			return nil, err
		}
		game, gamesHostDir, gamePath, gameConsole, settings.Core = found.game, found.hostDir, found.path, found.console, found.core
	} else if storeClient {
		game.Title = consoles.NameOf(console)
	} else if game, gamesHostDir, gamePath, err = manager.resolveGame(ctx, gameCatalog, console, gameIdentifier, settings.Disk); err != nil {
		// UN JEU PC INSTALLÉ, SA SOURCE PARTIE (chantier 99 ; le porteur : un jeu installé reste jouable sans elle) :
		// il se lance depuis son installation — sauf un jeu sans installateur, qui se lance depuis sa source.
		if console == "pc" && !settings.Install {
			if installed, installation, ok := docker.InstalledPCGame(docker.PCPlaceFirst(manager.pcPlaces(ctx), settings.Disk), gameIdentifier); ok {
				if installation.Portable {
					return nil, fmt.Errorf("%w: %s starts from its source, which is gone", ErrGameNotFound, installation.Name)
				}
				game, withoutSource, err = installed, true, nil
				installsOn = installation.Place.Disk
			}
		}
		if err != nil {
			// LE JEU EST LÀ, mais rien dedans ne se lance : le dire, au lieu
			// d'un « game not found » qui ment (#431, un paquet PS5).
			if manager.holds(ctx, console, gameCatalog, gameIdentifier) {
				return nil, fmt.Errorf("%w: %s, an extracted game or one of %s is needed", ErrNothingToLaunch, gameIdentifier, catalog.Formats(console))
			}
			return nil, ErrGameNotFound
		}
	}

	// UN JEU PC SE JOUE INSTALLÉ (chantier 99) : depuis l'emplacement que la page montrait, sinon le premier qui a son
	// installation, ou, pour l'installer, à celui que l'administrateur a choisi. Ce que lance sa source (storage.PCProgramOf : où est le
	// programme dans une ISO) est lu ici et suivi par run-pc.sh : l'installateur pour une installation, ou un jeu
	// installé par lui (qui lance alors ce qu'il a laissé) ; le programme même pour un jeu sans installateur. Une ISO
	// sans ISO 9660, ou sans rien à lancer, le dit avant toute partie.
	var pc pcLaunch
	if console == "pc" && !withoutSource {
		if pc, err = manager.pcProgram(ctx, game, gamePath, settings); err != nil {
			return nil, err
		}
		installsOn = pc.disk
	}
	// UN JEU QUI CHANGE DE DISQUE ATTEND D'Y ÊTRE (`#1065`) : une partie écrirait dans un dossier qui va partir.
	if console == "pc" && docker.PCMoving(installs.InstalledDir(docker.InstallsRootOn(config.StorageDir, installsOn), console, installs.PCGame(game.RelPath))) {
		return nil, docker.ErrPCMoving
	}
	game.Title = sessionTitle(console, game)

	reference := launchReference(gameConsole, gameIdentifier, game)
	engine, gameID := gameEngine(gameConsole, gamePath, game.RelPath), gamePatchID(gameConsole, gamePath, reference)

	// UN JEU PC INSTALLÉ SE JOUE AVEC L'ÉMULATEUR DE SON INSTALLATION, que son correctif désigne (le porteur, 2026-12-09,
	// « Verrouillé ») : une mise à jour aussi, qui s'exécute dans l'installation. Seule une installation choisit le sien.
	pcInstalling := console == "pc" && settings.Install && pc.update == ""
	if console == "pc" && !pcInstalling {
		if core, ok := manager.dockerHandler.PCInstalledCore(ctx, gameID); ok && core != settings.Core {
			slog.Info("jeu PC lancé avec l'émulateur de son installation", "jeu", game.Title, "demandé", settings.Core, "émulateur", core)
			settings.Core = core
		}
	}

	// LES CHOIX DU PRÉRÉGLAGE, REVALIDÉS AVANT DE RIEN ARRÊTER (chantier 95) : un choix que le préréglage du jeu
	// n'offre pas refuse le lancement, la partie précédente du joueur intacte.
	if err := manager.dockerHandler.CheckLaunchChoices(ctx, gameConsole, settings.Core, engine, gameID, settings.Choices); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrChoicesRefused, err)
	}

	// L'INSTALLATION D'UN JEU PC ÉCRIT SON CORRECTIF (le porteur, 2026-12-09) : l'émulateur et le préréglage qu'elle
	// lance, que suivront tous ses lancements, et ses étapes, pour la prochaine. Avant la partie, qui le lit : elle part avec exactement ces valeurs.
	if pcInstalling {
		if err := docker.WritePCInstallPatch(settings.Core, engine, gameID, game.Title, settings.Choices, settings.InstallSteps); err != nil {
			return nil, fmt.Errorf("write the game's patch: %w", err)
		}
	}

	// Stop the player's previous session BEFORE spawning the new one so the
	// GPU and the port are free and the "1 session per player" rule holds.
	manager.stopOwnedSessions(ctx, username)

	// Per-console container budget (Settings › Server configuration, config.CurrentLive) — the emulators'
	// GPU/CPU footprint differs wildly, so each console gets its own cap.
	// The user's OWN previous session was just stopped above, so a relaunch
	// never trips its own console's limit.
	if maximum, limited := config.CurrentLive().Limits()[console]; limited && manager.runningCount(console) >= maximum {
		return nil, ErrConsoleLimitReached
	}
	// UNE BOUTIQUE, UNE PARTIE À LA FOIS (chantier 98) : deux clients Steam dans le même dossier se l'abîmeraient, et
	// un compte Steam ne joue qu'à un jeu à la fois.
	if consoles.IsStore(console) && manager.runningCount(console) > 0 {
		return nil, ErrConsoleLimitReached
	}

	if err := manager.dockerHandler.EnsureSaveDir(username, gameConsole); err != nil {
		return nil, fmt.Errorf("create save dir: %w", err)
	}

	// Container names read "streamex-<console>-<nnn>" — `docker ps` alone
	// tells which emulator is running and how many of it. The initiator is
	// traced through the gameflex.owner label (spec.Username), never the
	// name: an owner change must not require a rename.
	spec := docker.SpawnSpec{
		SessionID:      newSessionID(),
		GameRelPath:    game.RelPath,
		GameTitle:      game.Title,
		Console:        console,
		GameConsole:    gameConsole,
		Username:       username,
		Seats:          manager.Seats(console),
		ContainerBase:  "streamex-" + console,
		ContainerIndex: manager.runningCount(console) + 1,
		Resolution:     settings.Resolution,
		FPS:            settings.FPS,
		Bitrate:        settings.Bitrate,
		Language:       settings.Language,
		Core:           settings.Core,
		EmulatorFile:   settings.EmulatorFile,
		GamesHostDir:   gamesHostDir,
		Engine:         engine,
		GameID:         gameID,
		Choices:        settings.Choices,
		Reference:      reference,
		PC:             pc.program,
		PCInstall:      console == "pc" && settings.Install,
		PCUpdate:       pc.update,
		PCSteps:        pc.steps,
		WithoutSource:  withoutSource,
		InstallsOn:     installsOn,
	}
	spec.Private = privateLaunch(storeClient, spec)

	announce("container.creating", spec.ContainerBase)

	reports := manager.expectBoot(spec.SessionID)
	defer manager.forgetBoot(spec.SessionID)
	port, containerName, err := manager.dockerHandler.CreateAndStart(ctx, spec)
	if err != nil {
		return nil, fmt.Errorf("spawn container: %w", err)
	}

	announce("container.created", containerName)

	// QUATRE-VINGT-DIX SECONDES POSSIBLES, et aucun nom à l'écran jusqu'ici :
	// sans cette annonce, l'attente la plus longue passait pour un trou.
	announce("container.waiting", containerName)

	// LE DÉBALLAGE D'UN JEU PS4 SE MONTRE (2026-10-22) : le pourcentage et
	// ce qui est déjà écrit, sur une seule ligne de la page. Le pourcentage
	// compare l'écrit à la taille du .pkg, qui est compressé (FF7 Remake :
	// 85 Go de .pkg, 145 Go déballés) : il plafonne à 99, et seule la taille
	// avance encore ensuite (chantier 22). Une étape par dizaine de
	// pourcents ou par gigaoctet écrit.
	lastTenth, lastGiB := int64(-1), int64(-1)
	onUnpacking := func(done, total int64) {
		if total <= 0 {
			return
		}
		percent := min(99, done*100/total)
		if percent/10 == lastTenth && done>>30 == lastGiB {
			return
		}
		lastTenth, lastGiB = percent/10, done>>30
		// Le pourcentage et les octets, tels quels : la page les écrit dans sa langue (« 42 % • 1,2 Go »).
		announce("game.unpacking", fmt.Sprintf("%d %d", percent, done))
	}
	if err := manager.dockerHandler.WaitBoot(ctx, containerName, reports, 90*time.Second, onUnpacking); err != nil {
		_ = manager.dockerHandler.Stop(context.Background(), containerName)
		return nil, fmt.Errorf("spawn container: %w", err)
	}

	announce("container.ready", containerName)

	session := &Session{
		BaseSession: BaseSession{
			SessionID: spec.SessionID,
			Container: containerName,
			Owner:     username,
			Port:      port,
			StartedAt: time.Now(),
			State:     "running",
		},
		Game:      game.Title,
		Console:   console,
		Reference: spec.Reference,
		Pad:       consoles.PadOf(gameConsole),
		Private:   spec.Private,

		GameConsole: gameConsole,
	}

	manager.sessions.register(session)
	manager.notify()

	slog.Info("session launched", "session_id", session.SessionID, "container", session.Container, "game", session.Game, "owner", username, "port", port)
	return session, nil
}

// privateLaunch — un lancement des Réglages, pour y travailler (Session.Private, `#838`) : le client d'une boutique
// ouvert sans jeu, l'installation d'un jeu PC ou d'une de ses mises à jour. Un jeu qu'on joue, de la boutique ou du
// PC, reste visible de tous.
func privateLaunch(storeClient bool, spec docker.SpawnSpec) bool {
	return storeClient || spec.PCInstall || spec.PCUpdate != ""
}

// runningCount counts live streamex sessions of one console — the source of
// both the spawn numbering and the per-console limit check.
// RequiredEmulators — les fichiers d'émulateur qu'attendent les images de
// console installées ici (chantier 29).
func (manager *Manager) RequiredEmulators(ctx context.Context) []docker.RequiredEmulator {
	return manager.dockerHandler.RequiredEmulators(ctx)
}

// ImageReady — l'image des parties d'une console récente, avant de la lancer (docker.ImageReady).
func (manager *Manager) ImageReady(ctx context.Context, consoleID, core string) error {
	return manager.dockerHandler.ImageReady(ctx, consoleID, core)
}

// NotInstalled — les consoles récentes à installer sur cette machine (docker.NotInstalled).
func (manager *Manager) NotInstalled(ctx context.Context) []string {
	return manager.dockerHandler.NotInstalled(ctx)
}

// PortsInstalled — un port tourne-t-il sur cette machine (docker.PortsInstalled) ?
func (manager *Manager) PortsInstalled(ctx context.Context) bool {
	return manager.dockerHandler.PortsInstalled(ctx)
}

// InternalDisks — les disques internes de cette machine (chantier 23).
func (manager *Manager) InternalDisks(ctx context.Context) []docker.InternalDisk {
	return manager.dockerHandler.InternalDisks(ctx)
}

// pcPlaces — les emplacements des jeux PC : ce serveur, puis ses disques internes présents (docker.PCPlaces).
func (manager *Manager) pcPlaces(ctx context.Context) []docker.PCPlace {
	return docker.PCPlaces(config.StorageDir, manager.dockerHandler.InternalDisks(ctx))
}

// pcLaunch — ce que lance la partie d'un jeu PC.
type pcLaunch struct {
	program storage.PCProgram
	// disk — l'emplacement de son installation (docker.PCPlace.Disk).
	disk string
	// update — la mise à jour qu'elle installe (settings.InstallUpdate, correctif A), depuis le dossier des jeux de la partie (`<dossier de la source>/updates/<nom>`) :
	// elle s'exécute dans l'installation, à la place de l'installateur.
	update string
	// steps — les programmes de l'installation, l'un après l'autre (pcSteps), tels que la partie les voit ; aucun : l'installateur seul.
	steps []string
}

// pcProgram — ce que lance la source `gamePath` d'un jeu PC, et l'emplacement de son installation (Launch).
func (manager *Manager) pcProgram(ctx context.Context, game catalog.Game, gamePath string, settings LaunchSettings) (pcLaunch, error) {
	program, err := storage.PCProgramOf(gamePath)
	if err != nil {
		return pcLaunch{}, fmt.Errorf("%w: %s: %v", ErrNothingToLaunch, game.Title, err)
	}
	places := manager.pcPlaces(ctx)
	if settings.Install {
		if !settings.MayInstall {
			return pcLaunch{}, ErrInstallAdminOnly
		}
		place, ok := docker.PCPlaceNamed(places, settings.InstallOn)
		if !ok {
			return pcLaunch{}, fmt.Errorf("%w: %s", docker.ErrInstallsDiskAbsent, settings.InstallOn)
		}
		if name := strings.TrimSpace(settings.InstallUpdate); name != "" {
			update, err := pcUpdate(game, gamePath, place, name)
			if err != nil {
				return pcLaunch{}, err
			}
			program.Installer = true

			return pcLaunch{program: program, disk: place.Disk, update: update}, nil
		}
		steps, err := pcSteps(game, gamePath, settings.InstallSteps)
		if err != nil {
			return pcLaunch{}, err
		}
		// DÉJÀ INSTALLÉ À CET EMPLACEMENT : l'installateur repasse dans la même installation (le porteur, 2026-12-06 :
		// « quand on veut réinstaller un jeu sur le même emplacement, ça demande une confirmation avant d'ouvrir le
		// streamex installation » ; la confirmation est dans la page). Le registre et ce qu'il y a déjà restent ; un
		// installateur qui ne refait pas de raccourci laisse le jeu installé tel qu'il était (run-pc.sh).
		// Choisi pour être installé : son programme est l'installateur, quoi qu'en dise son nom.
		program.Installer = true

		return pcLaunch{program: program, disk: place.Disk, steps: steps}, nil
	}
	installation, found := docker.FindPCInstallation(docker.PCPlaceFirst(places, settings.Disk), game.RelPath)
	if !found {
		return pcLaunch{}, ErrNotInstalled
	}
	program.Installer = !installation.Portable

	return pcLaunch{program: program, disk: installation.Place.Disk}, nil
}

// pcUpdate — la mise à jour `name` du jeu PC `game` (sa source en `gamePath`) pour son installation à `place` : son
// chemin relatif au dossier des jeux. Il faut le jeu installé là par son installateur (un jeu sans installateur se
// lance depuis sa source), et la mise à jour dans le dossier updates de sa source (storage.PCUpdates : son nom seul,
// jamais un chemin).
func pcUpdate(game catalog.Game, gamePath string, place docker.PCPlace, name string) (string, error) {
	if installation, ok := docker.PCInstallationOf(place, game.RelPath); !ok || !installation.Installed || installation.Portable {
		return "", ErrUpdateNeedsInstall
	}
	dir, _ := storage.PCSource(gamePath, game.RelPath)
	for _, update := range storage.PCUpdates(dir) {
		if update == name {
			return filepath.Base(dir) + "/" + storage.PCUpdatesDir + "/" + update, nil
		}
	}

	return "", ErrUpdateNotFound
}

// pcSteps — les étapes `asked` de l'installation du jeu PC `game` (`#1103`, sa source en `gamePath`), telles que la partie les voit (docker.PCStepPath) : chacune est
// un programme de sa source (storage.PCPrograms), jamais un chemin d'ailleurs.
func pcSteps(game catalog.Game, gamePath string, asked []string) ([]string, error) {
	if len(asked) == 0 {
		return nil, nil
	}
	dir, program := storage.PCSource(gamePath, game.RelPath)
	programs, steps := storage.PCPrograms(dir, program), make([]string, 0, len(asked))
	for _, step := range asked {
		if !slices.Contains(programs, step) {
			return nil, fmt.Errorf("%w: %s", ErrStepNotFound, step)
		}
		steps = append(steps, docker.PCStepPath(filepath.Base(dir), program, step))
	}

	return steps, nil
}

// resolveGame — un jeu streamex : sur le disque `disk` s'il y est, sinon dans la bibliothèque `library`, puis sur les disques
// internes présents, dans l'ordre de leur nom. Rend le jeu, le dossier de la console sur l'hôte à monter sur /opt/game (vide :
// celui de la bibliothèque), et le jeu tel que le kernel le voit.
func (manager *Manager) resolveGame(ctx context.Context, library *catalog.Catalog, console, identifier, disk string) (catalog.Game, string, string, error) {
	disks := docker.DiskFirst(manager.dockerHandler.InternalDisks(ctx), disk)
	if disk != "" && len(disks) > 0 && disks[0].Name == disk {
		if game, hostDir, path, err := manager.resolveOnDisks(disks[:1], console, identifier); err == nil {
			return game, hostDir, path, nil
		}
	}
	if game, err := library.Resolve(identifier); err == nil {
		return game, "", library.Path(game), nil
	}

	return manager.resolveOnDisks(disks, console, identifier)
}

// portedGame — un jeu qu'un port lance : ce que resolveGame en rend, sa console, et le port.
type portedGame struct {
	game                         catalog.Game
	hostDir, path, console, core string
}

// resolvePorted — UN JEU DE « PC (Ports) » (`#1102`), cherché chez chaque console dont des ports lisent les jeux. Un port ne joue que les jeux
// qu'il reconnaît, à leur identifiant et à leur version (storage.PortOf) : une autre copie se dit, plutôt que de lancer un port qui ne la lira
// pas. `core` : le port demandé ; vide, celui qui l'accepte.
func (manager *Manager) resolvePorted(ctx context.Context, identifier, disk, core string) (portedGame, error) {
	missing := ErrGameNotFound
	for _, source := range consoles.PortSources() {
		game, hostDir, path, err := manager.resolveGame(ctx, manager.catalogs[source], source, identifier, disk)
		if err != nil {
			continue
		}
		if port, ok := storage.PortOf(source, path); ok && (core == "" || port.Core == core) {
			return portedGame{game: game, hostDir: hostDir, path: path, console: source, core: port.Core}, nil
		}
		missing = fmt.Errorf("%w: %s", ErrCopyRefused, identifier)
	}

	return portedGame{}, missing
}

// resolveOnDisks — un jeu streamex cherché sur ceux de ces disques qui sont présents, dans cet ordre.
func (manager *Manager) resolveOnDisks(disks []docker.InternalDisk, console, identifier string) (catalog.Game, string, string, error) {
	for _, disk := range disks {
		if !disk.Present {
			continue
		}
		key := disk.Name + "/" + console
		manager.diskCatalogsMu.Lock()
		diskCatalog, ok := manager.diskCatalogs[key]
		if !ok {
			diskCatalog = catalog.For(console, disk.RomsDir())
			manager.diskCatalogs[key] = diskCatalog
		}
		manager.diskCatalogsMu.Unlock()

		if game, err := diskCatalog.Resolve(identifier); err == nil {
			return game, filepath.Join(disk.RomsHostDir(), console), diskCatalog.Path(game), nil
		}
	}

	return catalog.Game{}, "", "", ErrGameNotFound
}

// gameEngine — LE MOTEUR DU JEU, reconnu au lancement à ses fichiers, par la
// règle du scan (storage.GameEngine, chantier 36) : ses réglages passent
// par-dessus les paramètres de l'émulateur. `path` est le jeu tel que le kernel
// le voit. Un jeu rangé à plat dans le dossier de la console (un `.pkg` posé
// là) n'a pas de dossier à lui : pas de moteur — comme un `.pkg` dans son
// dossier, qui n'a pas encore de fichiers à montrer.
// GameEngine — le moteur que le lancement de ce jeu reconnaîtra (gameEngine), pour la fiche qui montre son préréglage
// (chantier 95) ; `relPath` : sa référence dans la bibliothèque.
func GameEngine(console, path, relPath string) string { return gameEngine(console, path, relPath) }

func gameEngine(console, path, relPath string) string {
	dir := path
	if info, err := os.Stat(path); err != nil {
		return ""
	} else if !info.IsDir() {
		if filepath.Dir(relPath) == "." {
			return ""
		}
		dir = filepath.Dir(path)
	}

	return storage.GameEngineAt(console, dir)
}

// holds — ce jeu est-il rangé pour cette console (Catalog.Holds), ici ou sur un
// disque interne présent ?
func (manager *Manager) holds(ctx context.Context, console string, local *catalog.Catalog, identifier string) bool {
	if local.Holds(identifier) {
		return true
	}
	for _, disk := range manager.dockerHandler.InternalDisks(ctx) {
		if disk.Present && catalog.For(console, disk.RomsDir()).Holds(identifier) {
			return true
		}
	}

	return false
}

func (manager *Manager) runningCount(console string) int {
	return manager.sessions.runningCount(func(s Session) bool { return s.Console == console })
}

// Seats — how many people can hold a pad in a game of this console: the
// shared registry's count, or the container's ceiling for what it does not
// know. ONE definition:
// the queue the child runs and the pool the dashboard reads both take it from
// here. A retro console too (`#968`): what the server configuration sets, never
// more than its core's ports (consoles.RetroSeats).
func (manager *Manager) Seats(console string) int {
	count := config.CurrentLive().Players[console]
	if consoles.MethodOf(console) == consoles.MethodRetroGaming {
		return consoles.RetroSeats(console, count)
	}
	if count > 0 {
		return count
	}

	return consoles.SeatsOr(console, config.DefaultSeats)
}

func (manager *Manager) stopOwnedSessions(ctx context.Context, username string) {
	for _, sessionID := range manager.sessions.ownedRunning(username) {
		manager.stop(ctx, sessionID, "relaunch")
	}
}

// LaunchRetro spawns one retrogaming session container. Same rules as
// Launch: one PLAYING session per user (a relaunch auto-stops the previous
// one) and the optional per-console budget from the server configuration (config.CurrentLive).
// `settings` — la résolution choisie avant le lancement (#150). Normalisée
// ICI, par la même fonction que streamex et remote-play : le vocabulaire
// (« 480p ») et sa traduction en pixels ne vivent qu'à un seul endroit.
// `progress` — les deux étapes que SEUL ce niveau connaît (#191) : le conteneur
// créé, puis le conteneur qui répond. Elles durent, et elles étaient invisibles
// — l'attente peut atteindre quatre-vingt-dix secondes derrière un unique
// « En attente de la vidéo… ».
//
// Un paramètre à part et NON un champ de LaunchSettings : celui-ci est un sac
// de RÉGLAGES (résolution, images/seconde, débit) partagé par les trois
// plateformes, et un rappel n'est pas un réglage. Peut être nil — un appelant
// qui ne veut rien annoncer n'a rien à fournir.
func (manager *Manager) LaunchRetro(
	ctx context.Context, consoleID, reference, gameKey, title, gameCopy, core, bios, username string,
	disk *docker.InternalDisk, settings LaunchSettings, progress func(step, detail string),
) (*RetroSession, error) {
	announce := func(step, detail string) {
		if progress != nil {
			progress(step, detail)
		}
	}

	if !usernamePattern.MatchString(username) {
		return nil, ErrInvalidUsername
	}
	if !consoleStreams(consoleID) {
		return nil, ErrUnsupportedConsole
	}

	manager.stopOwnedRetroSessions(ctx, username)

	if maximum, limited := config.CurrentLive().Limits()[consoleID]; limited && manager.runningRetroCount(consoleID) >= maximum {
		return nil, ErrConsoleLimitReached
	}

	settings = normalizeLaunchSettings(consoleID, settings)

	spec := docker.RetroSpawnSpec{
		SessionID:      newSessionID(),
		ConsoleID:      consoleID,
		Reference:      reference,
		GameKey:        gameKey,
		Core:           core,
		Bios:           bios,
		Username:       username,
		GameTitle:      title,
		GameCopy:       gameCopy,
		Seats:          manager.Seats(consoleID),
		Resolution:     settings.Resolution,
		FPS:            settings.FPS,
		Bitrate:        settings.Bitrate,
		Language:       settings.Language,
		ContainerBase:  "retro-" + consoleID,
		ContainerIndex: manager.runningRetroCount(consoleID) + 1,
		Disk:           disk,
	}

	announce("container.creating", spec.ContainerBase)

	reports := manager.expectBoot(spec.SessionID)
	defer manager.forgetBoot(spec.SessionID)
	port, containerName, err := manager.dockerHandler.CreateAndStartRetro(ctx, spec)
	if err != nil {
		return nil, fmt.Errorf("spawn container: %w", err)
	}

	// CRÉÉ N'EST PAS PRÊT, et la distinction vaut la seconde étape : docker rend
	// la main dès que le conteneur démarre, l'émulateur met encore du temps à
	// se dire prêt — jusqu'à quatre-vingt-dix secondes, qu'il annonce lui-même
	// (#751). C'est la plus longue attente du parcours, et elle n'avait
	// aucun nom à l'écran.
	announce("container.created", containerName)

	announce("container.waiting", containerName)

	if err := manager.dockerHandler.WaitBoot(ctx, containerName, reports, 90*time.Second, nil); err != nil {
		_ = manager.dockerHandler.Stop(context.Background(), containerName)
		return nil, fmt.Errorf("spawn container: %w", err)
	}

	// LA PLUS LONGUE ATTENTE DU PARCOURS VIENT DE FINIR, et elle mérite son
	// propre nom : la laisser se terminer en silence, suivie seulement de
	// « session prête », ferait passer quatre-vingt-dix secondes possibles pour
	// un trou. Une étape qui dure est précisément celle qu'il faut annoncer.
	announce("container.ready", containerName)

	record := &RetroSession{
		BaseSession: BaseSession{
			SessionID: spec.SessionID,
			Container: containerName,
			Owner:     username,
			Port:      port,
			StartedAt: time.Now(),
			State:     "running",
		},
		ConsoleID:  consoleID,
		Reference:  reference,
		Title:      title,
		Core:       core,
		Bios:       bios,
		MaxPlayers: spec.Seats,
	}

	manager.retro.register(record)
	manager.notify()

	slog.Info("retro session launched", "session_id", record.SessionID, "container", record.Container, "console", consoleID, "game", title, "owner", username, "port", port)
	return record, nil
}

// consoleStreams reports whether the shared registry knows a RETROGAMING
// console — launch validation (the child re-validates the core at start).
// Streamex consoles (switch/ps3/xbox) are deliberately NOT streamed by the
// retrogaming image and go through Launch instead.
func consoleStreams(consoleID string) bool {
	for _, entry := range consoles.List() {
		if entry.ID == consoleID && entry.Method == consoles.MethodRetroGaming {
			return true
		}
	}
	return false
}

// StopRetro removes the session container and the record. Reports whether
// the session existed.
func (manager *Manager) StopRetro(ctx context.Context, sessionID string) bool {
	record, _ := manager.retro.lookup(sessionID)
	ok := stopSession(manager.retro, manager.dockerHandler, ctx, sessionID, "retro")
	if ok {
		manager.baselines.Forget(sessionID)
		manager.notify()
		nameWritten(record)
	}
	return ok
}

// nameWritten — ce que la partie vient d'écrire elle-même est la sauvegarde de son jeu (saves.NameWritten, `#1012`) : rien, dans un
// dossier de cœur, ne dit de quel jeu d'ici il s'agit.
func nameWritten(record RetroSession) {
	tree, err := saves.Tree(filepath.Join(config.StorageDir, "saves"), record.Owner, "")
	if err != nil {
		return
	}
	if err := saves.NameWritten(tree, record.ConsoleID, record.StartedAt, saves.KnownGame{Title: record.Title, ID: record.Reference}); err != nil {
		slog.Warn("own save not named", "console", record.ConsoleID, "error", err)
	}
}

// RetroStatus returns the session container's live CPU/RAM telemetry
// (self-reported by the child, the old /proc sampling the supervisor did).
func (manager *Manager) RetroStatus(sessionID string) (sessionstatus.Status, bool) {
	record, ok := manager.retro.lookup(sessionID)
	if !ok {
		return sessionstatus.Status{}, false
	}

	status, err := manager.dockerHandler.StatusRetro(context.Background(), record.Container, record.Port)
	if err != nil {
		return sessionstatus.Status{}, false
	}
	// UNE SEULE FORME, POUR LES TROIS PLATEFORMES ET LE TÉLÉPHONE.
	//
	// Cette fonction rendait une carte écrite à la main, en snake_case, avec
	// le GPU imbriqué — et le panneau, lui, lisait `cpuPercent`/`rssBytes`/
	// `vramUsedBytes`. Aucune des clés ne se rencontrait : toutes ces lignes
	// affichaient un tiret alors que la mesure arrivait bel et bien (vu le
	// 2026-09-08, 13 Mo de RSS envoyés, « — » à l'écran). Voir le paquet
	// sessionstatus, qui porte désormais la forme une seule fois.
	//
	// `fps` et le GPU restent facultatifs pour la même raison qu'avant : la
	// cadence n'existe qu'après le premier échantillon de cinq secondes, le
	// GPU seulement si l'hôte expose un sysfs lisible. Absent veut dire « pas
	// mesurable », ce qui n'est pas zéro.
	host := sessionstatus.ServerResources(config.CurrentLive().GPU)
	out := sessionstatus.Status{
		StartedAt:    record.StartedAt,
		Emulator:     status.Emulator,
		Host:         &host,
		Players:      status.Players,
		Spectators:   status.Spectators,
		EmulationFPS: status.FPS,
		CPUPercent:   sessionstatus.Percent(status.CPUPercent),
		RSSBytes:     status.RSSBytes,
	}
	if size, ok := sessionstatus.Size(status.Resolution); ok {
		out.GameResolution = size
	}
	if status.GPU != nil {
		out.GPUBusyPercent = sessionstatus.Percent(float64(status.GPU.BusyPercent))
		out.VRAMUsedBytes = int64(status.GPU.VRAMUsedBytes)
		out.VRAMTotalBytes = int64(status.GPU.VRAMTotalBytes)
	}
	// Ce que Docker compte pour le conteneur ENTIER, en plus du processus —
	// voir ContainerMemory. Best-effort : une session qui vient de mourir
	// rend zéro plutôt que de faire échouer tout le statut.
	out.ContainerRSSBytes, out.ContainerLimitBytes = manager.dockerHandler.ContainerMemory(
		context.Background(), record.Container,
	)
	sessionstatus.ServerPower(&out)
	manager.baselines.Stamp(sessionID, &out)

	return out, true
}

// LookupRetro returns a copy of one retro session record.
func (manager *Manager) LookupRetro(sessionID string) (RetroSession, bool) {
	return manager.retro.lookup(sessionID)
}

// LookupStreamex returns a copy of one streamex session record — StopStreamex's
// own sibling, same reasoning as LookupRetro (handleStreamexStop needs the Owner
// before it can decide whether the caller is allowed to stop it). Named
// explicitly (not the bare "Lookup" it used to be) to match LookupRetro/
// LookupRemoteplay — the unprefixed name read as "works for any platform"
// when it only ever covered streamex, confusing next to its siblings.
func (manager *Manager) LookupStreamex(sessionID string) (Session, bool) {
	return manager.sessions.lookup(sessionID)
}

// ListRetro returns retro sessions sorted by start time (oldest first) —
// same deterministic order as List.
func (manager *Manager) ListRetro() []RetroSession {
	return manager.retro.list()
}

func (manager *Manager) runningRetroCount(consoleID string) int {
	return manager.retro.runningCount(func(r RetroSession) bool { return r.ConsoleID == consoleID })
}

func (manager *Manager) stopOwnedRetroSessions(ctx context.Context, username string) {
	for _, sessionID := range manager.retro.ownedRunning(username) {
		manager.StopRetro(ctx, sessionID)
	}
}

// StopStreamex removes the streamex session container and the record.
// Reports whether the session existed. Named explicitly (not the bare
// "Stop" it used to be) to match StopRetro/StopRemoteplay.
func (manager *Manager) StopStreamex(ctx context.Context, sessionID string) bool {
	return manager.stop(ctx, sessionID, "stop")
}

func (manager *Manager) stop(ctx context.Context, sessionID, reason string) bool {
	ok := stopSession(manager.sessions, manager.dockerHandler, ctx, sessionID, "streamex")
	if ok {
		manager.baselines.Forget(sessionID)
		manager.notify()
		slog.Debug("streamex session stop reason", "session_id", sessionID, "reason", reason)
	}
	return ok
}

// List returns sessions sorted by start time (oldest first) — deterministic
// order so WS consumers never see the list reshuffle on every push.
func (manager *Manager) List() []Session {
	return manager.sessions.list()
}

func (manager *Manager) Subscribe() chan struct{} {
	channel := make(chan struct{}, 1)
	manager.subMu.Lock()
	manager.subscribers[channel] = true
	manager.subMu.Unlock()
	return channel
}

func (manager *Manager) notify() {
	manager.subMu.Lock()
	defer manager.subMu.Unlock()

	for channel := range manager.subscribers {
		select {
		case channel <- struct{}{}:
		default:
		}
	}
}

// pruneExitedContainers removes stopped session containers that no
// record owns — they exited while this service was down or mid-restart
// (adoption only ever sees RUNNING containers), so nothing else would ever
// remove them. Called by resync, at each connection to Docker's exit events.
func (manager *Manager) pruneExitedContainers() {
	ctx := context.Background()

	containerToID := make(map[string]string)
	for _, session := range manager.sessions.list() {
		containerToID[session.Container] = session.SessionID
	}
	for _, record := range manager.retro.list() {
		containerToID[record.Container] = record.SessionID
	}

	exited, err := manager.dockerHandler.ListExitedSessionContainers(ctx)
	if err != nil {
		slog.Warn("listing exited session containers failed", "error", err)
		return
	}
	for _, containerName := range exited {
		if _, knownSession := containerToID[containerName]; knownSession {
			continue
		}
		if err := manager.dockerHandler.Stop(ctx, containerName); err != nil {
			slog.Warn("pruning exited session container failed", "container", containerName, "error", err)
			continue
		}
		slog.Info("pruned exited session container", "container", containerName)
	}
}

// newSessionID — 128 BITS, PARCE QUE C'EST UN SECRET (#458).
//
// L'identifiant d'une partie suffit à la regarder : la passerelle vidéo
// l'accepte sans jeton, c'est ce qui sert les liens de partage. Il faisait
// quatre octets — quatre milliards de valeurs, sans aucune limite aux essais
// (relevé le 2026-10-24). Seize octets ne se devinent pas.
func newSessionID() string {
	return randomHex(16)
}

func randomHex(byteCount int) string {
	buffer := make([]byte, byteCount)
	if _, err := rand.Read(buffer); err != nil {
		// crypto/rand only fails catastrophically; keep sessions working.
		slog.Error("crypto/rand failed", "error", err)
		fallback := fmt.Sprintf("%016x", time.Now().UnixNano())
		for len(fallback) < byteCount*2 {
			fallback += fallback
		}

		return fallback[:byteCount*2]
	}

	return hex.EncodeToString(buffer)
}

// StreamexStatus — le pendant de RetroStatus pour les consoles externes, dans
// la MÊME forme (sessionstatus.Status). Les deux champs que l'enfant ne peut
// pas connaître — depuis quand la partie tourne, et ce que Docker compte pour
// son conteneur — sont ajoutés ici, où ils sont su.
func (manager *Manager) StreamexStatus(sessionID string) (sessionstatus.Status, bool) {
	record, ok := manager.sessions.lookup(sessionID)
	if !ok {
		return sessionstatus.Status{}, false
	}

	status, err := manager.dockerHandler.StatusStreamex(manager.config.PublicHost, record.Port)
	if err != nil {
		return sessionstatus.Status{}, false
	}
	status.StartedAt = record.StartedAt
	host := sessionstatus.ServerResources(config.CurrentLive().GPU)
	status.Host = &host
	status.ContainerRSSBytes, status.ContainerLimitBytes = manager.dockerHandler.ContainerMemory(
		context.Background(), record.Container,
	)
	sessionstatus.ServerPower(&status)
	manager.baselines.Stamp(sessionID, &status)

	return status, true
}
