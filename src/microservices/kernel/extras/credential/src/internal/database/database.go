// Package database owns the SQLite file: schema creation (idempotent,
// mirrors the Python service's create_all + title-column patches). The
// whole platform shares one database at a fixed container path
// (/data/gameflex.db, see config.DBPath) — the per-service copies and the
// one-shot migration from gameflex-access.db are gone (2026-08-19). The usage
// data live next to it, in usage.db (usage.go).
package database

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"

	"gameflex/credential/internal/config"
)

const schema = `
CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    username        VARCHAR(100) NOT NULL UNIQUE,
    hashed_password VARCHAR(255) NOT NULL,
    display_name    VARCHAR(100) NOT NULL,
    role_level      INTEGER NOT NULL DEFAULT 2,
    created_at      DATETIME,
    created_by_id   INTEGER REFERENCES users(id),
    last_login      DATETIME
);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

CREATE TABLE IF NOT EXISTS controller_mappings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    console_id VARCHAR(100) NOT NULL,
    keyboard   JSON,
    gamepad    JSON,
    updated_at DATETIME
);
CREATE INDEX IF NOT EXISTS idx_controller_mappings_user ON controller_mappings(user_id);

CREATE TABLE IF NOT EXISTS key_mappings (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id              INTEGER NOT NULL REFERENCES users(id),
    physical_device_id   VARCHAR(255) NOT NULL,
    physical_device_type VARCHAR(20) NOT NULL,
    controller_name      VARCHAR(50) NOT NULL,
    mapping              JSON NOT NULL,
    updated_at           DATETIME
);
CREATE INDEX IF NOT EXISTS idx_key_mappings_user ON key_mappings(user_id);
CREATE INDEX IF NOT EXISTS idx_key_mappings_device ON key_mappings(physical_device_id);

CREATE TABLE IF NOT EXISTS key_positionings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id),
    controller_name VARCHAR(50) NOT NULL,
    slot_index      INTEGER NOT NULL,
    is_default      BOOLEAN NOT NULL DEFAULT 0,
    layout          JSON,
    opacity         REAL NOT NULL DEFAULT 1.0,
    updated_at      DATETIME
);
CREATE INDEX IF NOT EXISTS idx_key_positionings_user ON key_positionings(user_id);

CREATE TABLE IF NOT EXISTS notification_preferences (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id           INTEGER NOT NULL REFERENCES users(id),
    notification_type VARCHAR(30) NOT NULL,
    enabled           BOOLEAN NOT NULL DEFAULT 1,
    updated_at        DATETIME
);
CREATE INDEX IF NOT EXISTS idx_notification_preferences_user ON notification_preferences(user_id);

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    endpoint   VARCHAR(1024) NOT NULL UNIQUE,
    p256dh     VARCHAR(255) NOT NULL,
    auth       VARCHAR(255) NOT NULL,
    created_at DATETIME
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_endpoint ON push_subscriptions(endpoint);

-- Jetons de catalogue (chantier 6) — LE LIEN entre deux serveurs. Un jeton
-- donne à un autre serveur (ou à un téléphone) le droit de lire le catalogue
-- et de télécharger un jeu, un BIOS, un cœur. Rien d'autre : ni session, ni
-- sauvegarde, ni administration. Jouer ici depuis là-bas passe par le jeton
-- d'un COMPTE (account_tokens, plus bas).
--
-- Le chantier 20 l'avait retiré au profit du jeton d'un compte ; le porteur
-- l'a rétabli le soir même (« le lien entre 2 serveurs reste comme avant »).
--
-- Le secret n'est pas stocké — seulement son SHA-256. Un jeton est 32
-- octets d'aléa, pas un mot de passe : il n'y a rien à deviner par force
-- brute, donc pas de bcrypt à payer sur chaque requête de téléchargement.
-- Le prefix (les 8 premiers caractères) n'existe que pour que la liste
-- puisse montrer DE QUEL jeton on parle sans jamais le ré-afficher.
--
-- label est obligatoire, et c'est le coeur de la décision : un jeton
-- anonyme ne se révoque qu'en bloc et ne dit jamais qui consomme.
-- scopes dit CE QUE le jeton ouvre : « catalog » (lire le catalogue,
-- télécharger, voir les consoles à distance d'ici), « metadata-providers » (la recherche des fiches interroge aussi nos comptes
-- IGDB et SteamGridDB pour son porteur, chantier 57).
--
-- Lancer une session n'est PAS de la lecture : ça démarre un conteneur avec
-- sa limite mémoire, son bloc de ports ICE et son port alloué — du calcul
-- sur la machine de celui qui prête. Et remoteplay va plus loin encore : il
-- touche une console physique chez lui. D'où un COMPTE pour jouer, jamais ce
-- bout de papier.
CREATE TABLE IF NOT EXISTS federation_tokens (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    label         VARCHAR(100) NOT NULL,
    scopes        VARCHAR(255) NOT NULL DEFAULT 'catalog',
    token_hash    VARCHAR(64) NOT NULL UNIQUE,
    prefix        VARCHAR(12) NOT NULL,
    created_at    DATETIME,
    created_by_id INTEGER REFERENCES users(id),
    last_used_at  DATETIME
);
CREATE INDEX IF NOT EXISTS idx_federation_tokens_hash ON federation_tokens(token_hash);

-- LES CONNEXIONS VERS UN COMPTE (chantier 90, le porteur, 2026-11-30 : « un jeton par connexion ») — pour JOUER ici
-- depuis un autre serveur ou un appareil. Chacune naît de « Fédérer mon compte » (le code à 6 chiffres), avec le nom
-- de qui a tapé le code. Elle vaut jusqu'à ce qu'on la révoque — son propriétaire, ou l'appareil qui se déconnecte —,
-- seule : les autres connexions du compte n'en savent rien (le porteur, 2026-12-23 : plus de durée). Ce qu'elle ouvre
-- n'est pas ici : ce sont les consoles du compte (users.consoles) — « le compte gère les accès et le token ne fait que
-- suivre ».
--
-- Elle remplace le jeton unique du chantier 20, créé avec chaque compte (son déclencheur est parti, ses lignes aussi).
-- Stocké tel quel : il ne ressort jamais vers une page (chantier 107), seulement vers qui a échangé le code.
--
-- use_count compte les sessions ouvertes avec lui ; last_used_at, la dernière d'entre elles.
--
-- LE CODE PIN DE FÉDÉRATION (le porteur, 2026-12-23 : « Exiger mon code PIN pour lancer les jeux ») : pin_required, une
-- partie lancée avec cette connexion demande le code (users.pin) ; pin_failures, les codes faux de suite ;
-- pin_blocked_until, la fin de l'attente qui suit le cinquième (api/pin.go).
--
-- « CE SERVEUR PEUT M'ADMINISTRER » (le porteur, 2026-12-25) : remote_admin, depuis le serveur ou l'appareil de cette
-- connexion, le compte administre ce serveur-ci, à son nom (api/remote_admin.go). Coupé par défaut ; il ne vaut que
-- pour un compte administrateur.
CREATE TABLE IF NOT EXISTS account_tokens (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label             VARCHAR(100) NOT NULL,
    token             VARCHAR(64) NOT NULL UNIQUE,
    created_at        DATETIME,
    use_count         INTEGER NOT NULL DEFAULT 0,
    last_used_at      DATETIME,
    pin_required      INTEGER NOT NULL DEFAULT 0,
    pin_failures      INTEGER NOT NULL DEFAULT 0,
    pin_blocked_until DATETIME,
    remote_admin      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS account_tokens_user ON account_tokens (user_id);
-- QUI SE SERT D'UNE CONNEXION (#781, le porteur, 2026-11-18 : « on peut voir l'état d'un token mais on ne sait pas sur
-- quel lien/appareils c'est utilisé ») : une ligne par serveur ou appareil qui a échangé son jeton contre une session —
-- le nom qu'il se donne (from, déclaré par lui) et l'adresse d'où il est venu (celle que le proxy a vue) —, la première
-- et la dernière fois, et combien. Régénérer le jeton les efface : elles parlaient de l'ancien.
CREATE TABLE IF NOT EXISTS account_token_connections (
    token_id      INTEGER NOT NULL REFERENCES account_tokens(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    address       TEXT NOT NULL,
    first_used_at DATETIME NOT NULL,
    last_used_at  DATETIME NOT NULL,
    use_count     INTEGER NOT NULL DEFAULT 1,
    member        TEXT NOT NULL DEFAULT '',
    kind          TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (token_id, name, address)
);

-- L'AUTRE sens de la fédération : les serveurs auxquels NOUS avons accès.
--
-- Ici le jeton est stocké tel quel, pas haché — c'est une clé qu'on doit
-- pouvoir REPRÉSENTER à l'autre serveur à chaque appel, pas un mot de passe
-- qu'on vérifie. Un hachage la rendrait inutilisable.
--
-- Elle n'est pas chiffrée au repos, et c'est un choix : ce que ce jeton
-- ouvre est la lecture du catalogue de quelqu'un d'autre, et lui peut le
-- révoquer d'un clic.

-- LES COMPTES DES SERVICES DE MÉTADONNÉES (chantier 49, décision du porteur
-- du 2026-11-11 : « dans la base de données on peut mettre les comptes ») —
-- IGDB et SteamGridDB. Une ligne par service ; fields est le
-- JSON de ses champs, scellé comme un mot de passe de partage : il entre par
-- la page d'administration, sert au kernel, et ne ressort jamais par l'API.
CREATE TABLE IF NOT EXISTS metadata_services (
    service       VARCHAR(40) PRIMARY KEY,
    fields        TEXT NOT NULL,
    updated_at    DATETIME,
    updated_by_id INTEGER REFERENCES users(id)
);

-- LES INVITATIONS (chantier 33, le porteur, 2026-10-26) — ce qui voyage par
-- une messagerie À LA PLACE d'un jeton : un code de 128 bits, à usage unique,
-- valable 12 heures. Le serveur d'en face l'échange auprès de nous, de serveur
-- à serveur, contre le vrai jeton : un jeton de catalogue (kind federation,
-- créé à l'échange avec label et scopes) ou le jeton du compte user_id (kind
-- account). La ligne part à l'échange ; un code inconnu, servi ou échu ne
-- vaut rien.
--
-- Seule l'empreinte du code est gardée, comme pour les jetons de catalogue.
-- expires_at en RFC 3339 UTC, comme l'échéance d'un jeton de compte.
--
-- DEUX SORTES DE PLUS, QU'UNE PERSONNE OUVRE ELLE-MÊME (chantier 55) : join (un
-- nouveau membre choisit son mot de passe) et reset (un administrateur l'a
-- réinitialisé) — le lien <launcher>/join/<code>, 24 heures, une fois, un seul
-- vivant par membre (user_id), label étant son nom affiché. La fédération ne les
-- voit pas (member_links.go).
CREATE TABLE IF NOT EXISTS invitations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    kind          VARCHAR(20) NOT NULL,
    code_hash     VARCHAR(64) NOT NULL UNIQUE,
    label         VARCHAR(100) NOT NULL,
    scopes        VARCHAR(255) NOT NULL DEFAULT '',
    user_id       INTEGER REFERENCES users(id) ON DELETE CASCADE,
    expires_at    TEXT NOT NULL,
    created_at    DATETIME,
    created_by_id INTEGER REFERENCES users(id) ON DELETE CASCADE
);

-- LES SERVEURS CONNUS (chantier 107) : ceux de la liste FE d'au moins un compte (federated_accounts), et ceux avec qui
-- ce serveur est jumelé (GameFlex EX) — token, le jeton qu'il nous a délivré, vide sans jumelage. Une ligne sans
-- jumelage et sans compte FE se supprime.
--
-- UNE LIGNE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23 : « un seul serveur peut servir plusieurs comptes en FE ») :
-- account, le compte de là-bas qu'elle fait jouer — vide pour un jumelage. Deux comptes du même serveur sont deux
-- lignes, chacune son code, son catalogue et ses parties. account_name : le nom affiché de ce compte là-bas, celui que
-- l'entrée montre (le porteur, 2026-12-23 : « c'est le display name qu'il faut afficher, pas le username »), repris à
-- chaque connexion.
CREATE TABLE IF NOT EXISTS federation_servers (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    link          VARCHAR(255) NOT NULL,
    account       VARCHAR(100) NOT NULL DEFAULT '',
    account_name  VARCHAR(100) NOT NULL DEFAULT '',
    token         VARCHAR(255) NOT NULL,
    hostname      VARCHAR(100) NOT NULL,
    identity      VARCHAR(100),
    created_at    DATETIME,
    created_by_id INTEGER REFERENCES users(id),
    UNIQUE (link, account)
);

-- LA LISTE FE D'UN COMPTE (chantier 107 ; avant, chantier 20 : mon compte chez un serveur du registre) : les comptes
-- fédérés que ce compte a ajoutés lui-même — une ligne du registre chacun (federation_servers.account) —, avec le
-- jeton de la connexion que le compte de là-bas a créée et son nom là-bas (account). Sans échéance : la connexion vaut
-- jusqu'à ce qu'on la révoque, d'un côté ou de l'autre (le porteur, 2026-12-23). C'est la liste de « Changer de
-- serveur ». Le kernel lit le catalogue avec ce jeton et l'échange
-- contre une session quand le compte joue là-bas ; il ne repasse jamais par la page.
--
-- Stocké tel quel : il se représente au serveur à chaque échange. Il part avec le membre, et avec le serveur.
CREATE TABLE IF NOT EXISTS federated_accounts (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    server_id  INTEGER NOT NULL REFERENCES federation_servers(id) ON DELETE CASCADE,
    token      VARCHAR(255) NOT NULL,
    created_at DATETIME,
    -- La dernière fois que le kernel l'a demandé pour ouvrir une session chez ce serveur (chantier 90) : « Connecté •
    -- dernière utilisation » dans Réglages › Profil › Fédération.
    last_used_at DATETIME,
    PRIMARY KEY (user_id, server_id)
);

-- LES FAVORIS D'UN COMPTE (le porteur, 2026-11-16 : « remplace le bouton
-- download this rom par add to my favorite ») : un jeu par sa console et sa
-- référence, celle que la liste des jeux donne — l'UUID d'un jeu d'ici, le
-- même sur la bibliothèque et sur un disque (storage.RomID), et
-- srv<id>:<référence> pour un jeu d'un serveur fédéré, qui garde AUSSI son
-- serveur : retiré du registre, il emporte ses favoris, comme les comptes
-- qu'on y avait juste au-dessus. Le titre, pour qu'une liste des favoris se
-- lise sans relire chaque source. Ils étaient partis le 2026-10-29 (journal
-- 344, leur table effacée à chaque démarrage) ; le porteur les redemande.
CREATE TABLE IF NOT EXISTS favorites (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    console_id VARCHAR(100) NOT NULL,
    reference  VARCHAR(255) NOT NULL,
    server_id  INTEGER REFERENCES federation_servers(id) ON DELETE CASCADE,
    title      VARCHAR(255),
    created_at DATETIME,
    UNIQUE (user_id, console_id, reference)
);

-- LES DISQUES INTERNES DONT UN COMPTE NE VEUT PAS VOIR LES JEUX (chantier 88 ; le porteur, 2026-11-28 : « cacher les
-- jeux de Gamebox et afficher que les jeux de la fédération ») : seulement les cachés, par le nom
-- du disque (le kernel ou le téléphone les déclare ; ils ne sont pas dans cette base). Le compte supprimé, elles partent.
CREATE TABLE IF NOT EXISTS hidden_disks (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    disk       VARCHAR(255) NOT NULL,
    created_at DATETIME,
    PRIMARY KEY (user_id, disk)
);

-- LE STATUT DES CONSOLES ET DES JEUX (chantier 30 ; le porteur, 2026-11-17 : « je vois que les statuts des jeux et
-- consoles sont pas dans la base de données mais dans un fichier json. Il faut que ça soit dans la base de données »).
-- Ils vivaient dans status/<console>.json (un fichier par console), abandonnés : on part de zéro. Le statut d'une console réglée d'un geste (vide : son défaut,
-- gamestatus.Default) ; les SIGNALEMENTS d'un jeu, du plus ancien au plus récent — le statut d'un jeu se calcule
-- (gamestatus.Resolve), il n'est écrit nulle part. Lus et écrits par le kernel seul (/internal/game-status, et
-- credential/embed au téléphone) : les gardes de l'administrateur sont les siennes.
CREATE TABLE IF NOT EXISTS game_status_consoles (
    console_id VARCHAR(100) PRIMARY KEY,
    status     VARCHAR(20) NOT NULL,
    set_by     VARCHAR(255),
    set_at     DATETIME
);
CREATE TABLE IF NOT EXISTS game_status_reports (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    console_id VARCHAR(100) NOT NULL,
    game_id    VARCHAR(255) NOT NULL,
    status     VARCHAR(20) NOT NULL,
    emulators  TEXT,
    versions   TEXT,
    note       TEXT,
    reported_by VARCHAR(255),
    reported_at DATETIME
);
CREATE INDEX IF NOT EXISTS game_status_reports_game ON game_status_reports (console_id, game_id, id);
`

// Open opens (or creates) the service database and ensures the schema is
// complete. When the database does not exist yet and the Python service's
// file does, the Python file is copied first so users, bcrypt hashes and
// mappings migrate untouched.
func Open() (*sql.DB, error) {
	path := config.DBPath

	// modernc sqlite needs the directory to exist and the file to be
	// created before opening; database/sql would fail with "out of memory"
	// on a missing directory otherwise.
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, fmt.Errorf("create database directory: %w", err)
	}

	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	// WAL keeps the three services (credential/storage/remoteplay) coexisting
	// on the shared file; busy_timeout covers transient write overlap — and it
	// comes FIRST: switching to WAL takes a lock, and without a timeout that
	// switch failed outright on a neighbour's lock whenever the stack was
	// recreated (release-storage, "database is locked", 2026-10-02).
	db.SetMaxOpenConns(1)
	if _, err := db.Exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;"); err != nil {
		db.Close()
		return nil, fmt.Errorf("set pragmas: %w", err)
	}

	// LE JETON UNIQUE D'UN COMPTE EST PARTI (chantier 90) : une ligne par connexion le remplace. L'ancienne table (sans
	// `label`), ses connexions et son déclencheur sont supprimés avant que le schéma pose les nouvelles — les appareils
	// qui jouaient ici avec l'ancien jeton refont une connexion.
	if err := dropSingleAccountTokens(db); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("create schema: %w", err)
	}
	if err := openUsage(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensureColumn(db, "federated_accounts", "last_used_at", "DATETIME"); err != nil {
		db.Close()
		return nil, err
	}
	// LA LISTE FE D'UN COMPTE (chantier 107) : son nom là-bas. L'échéance de sa connexion est partie (le porteur,
	// 2026-12-23 : plus de durée).
	if err := ensureColumn(db, "federated_accounts", "account", "VARCHAR(100) NOT NULL DEFAULT ''"); err != nil {
		db.Close()
		return nil, err
	}
	if err := dropColumn(db, "federated_accounts", "expires_at"); err != nil {
		db.Close()
		return nil, err
	}
	// LES SERVEURS CACHÉS SONT PARTIS (chantier 107) : chaque compte a sa liste FE, et un serveur dont on ne veut plus
	// se retire de sa liste.
	for _, table := range []string{"hidden_servers", "hidden_relayed_servers"} {
		if _, err := db.Exec(`DROP TABLE IF EXISTS ` + table); err != nil {
			db.Close()
			return nil, fmt.Errorf("drop %s: %w", table, err)
		}
	}
	// PLUS DE DURÉE SUR UNE CONNEXION (le porteur, 2026-12-23 : « Genre pourquoi ne pas avoir le plus simple possible ») :
	// elle vaut jusqu'à ce qu'on la révoque. Le CODE PIN prend sa place, ses essais comptés ; une connexion d'avant ne
	// l'exige pas (elle est née sans le choix). Son administration à distance, retirée le 2026-12-23, revient le
	// 2026-12-25 (plus bas) : cette boucle la retirait à chaque démarrage.
	for _, table := range []string{"account_tokens", "invitations"} {
		for _, column := range []string{"expires_at", "duration"} {
			if table == "invitations" && column == "expires_at" {
				continue
			}
			if err := dropColumn(db, table, column); err != nil {
				db.Close()
				return nil, err
			}
		}
	}
	for _, column := range [][2]string{
		{"account_tokens", "pin_required INTEGER NOT NULL DEFAULT 0"},
		{"account_tokens", "pin_failures INTEGER NOT NULL DEFAULT 0"},
		{"account_tokens", "pin_blocked_until DATETIME"},
		{"invitations", "pin_required INTEGER NOT NULL DEFAULT 0"},
		{"users", "pin VARCHAR(4) NOT NULL DEFAULT ''"},
		// « CE SERVEUR PEUT M'ADMINISTRER » SUR LA CONNEXION (le porteur, 2026-12-25 : « Je pense que c'est mieux de mettre
		// "Ce serveur peut m'admistrer" dans fédérer mon compte […] là au moins on saura qui fait des modifications sur le
		// serveur ») : choisi avec le code, gardé par la connexion qui en naît. Coupé pour celles d'avant.
		{"account_tokens", "remote_admin INTEGER NOT NULL DEFAULT 0"},
		{"invitations", "remote_admin INTEGER NOT NULL DEFAULT 0"},
	} {
		name, definition, _ := strings.Cut(column[1], " ")
		if err := ensureColumn(db, column[0], name, definition); err != nil {
			db.Close()
			return nil, err
		}
	}

	// Les consoles d'un compte (chantier 20) : « * », tout, par défaut —
	// c'est l'administrateur qui restreint. Voir gameflex/consoles, grants.go.
	if err := ensureColumn(db, "users", "consoles", "VARCHAR(500) NOT NULL DEFAULT '*'"); err != nil {
		db.Close()
		return nil, err
	}
	// LES CONSOLES D'UN ACCÈS DÉLIVRÉ (chantier 66) SONT PARTIES (chantier 107) : prêter des consoles est GameFlex FE, et
	// ce sont les consoles du compte qui décident ; un accès délivré au serveur (EX) ne fait plus lancer.
	if err := dropColumn(db, "federation_tokens", "consoles"); err != nil {
		db.Close()
		return nil, err
	}
	// LE CODE D'UN SERVEUR FÉDÉRÉ (chantier 107, server_code.go) : l'adresse de ses pages, `/<code>/…` ; ceux d'avant
	// la colonne reçoivent le leur ici, et deux serveurs ne partagent jamais le même.
	if err := ensureColumn(db, "federation_servers", "code", "VARCHAR(12) NOT NULL DEFAULT ''"); err != nil {
		db.Close()
		return nil, err
	}
	if err := backfillServerCodes(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("federation server codes: %w", err)
	}
	if _, err := db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS federation_servers_code ON federation_servers(code) WHERE code <> ''`); err != nil {
		db.Close()
		return nil, fmt.Errorf("federation server codes: %w", err)
	}
	// UNE LIGNE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23), après les codes : chaque ligne nouvelle a le sien.
	if err := oneEntryPerAccount(db); err != nil {
		db.Close()
		return nil, err
	}
	// LE NOM AFFICHÉ DU COMPTE D'UNE ENTRÉE (chantier 107), après la table refaite : elle ne l'a pas.
	if err := ensureColumn(db, "federation_servers", "account_name", "VARCHAR(100) NOT NULL DEFAULT ''"); err != nil {
		db.Close()
		return nil, err
	}
	for _, table := range []string{"federation_tokens", "invitations"} {
		if _, err := db.Exec(`UPDATE ` + table + ` SET scopes = trim(replace(replace(replace(',' || scopes || ',', ',devices,', ','), ',,', ','), ',,', ','), ',')
			WHERE ',' || scopes || ',' LIKE '%,devices,%'`); err != nil {
			db.Close()
			return nil, fmt.Errorf("drop the devices scope from %s: %w", table, err)
		}
	}
	// LES CONSOLES COUPÉES POUR TOUT LE SERVEUR (chantier 66) : une ligne par console coupée — personne ne la lance,
	// ni un membre d'ici, administrateur compris, ni un joueur venu par la fédération.
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS disabled_consoles (
		console_id     VARCHAR(40) PRIMARY KEY,
		disabled_at    DATETIME,
		disabled_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL
	)`); err != nil {
		db.Close()
		return nil, fmt.Errorf("create disabled_consoles: %w", err)
	}
	// LES PARTAGES MONTÉS PAR APPAREIL SONT PARTIS (chantier 61, P6) : gameflex-federation les a remplacés — un appareil
	// le rejoint comme un serveur fédéré. La table et ses identifiants partent avec eux, sans rien garder.
	if _, err := db.Exec(`DROP TABLE IF EXISTS remote_mounts`); err != nil {
		db.Close()
		return nil, fmt.Errorf("drop remote_mounts: %w", err)
	}
	// L'ADMINISTRATION À DISTANCE QUITTE LE JUMELAGE (le porteur, 2026-12-25) : elle vit sur la connexion d'un compte
	// (plus haut), et l'interrupteur d'un jumelage part avec qui l'avait allumé. Une fois : absentes, rien ne se passe.
	for _, column := range []string{"remote_admin", "remote_admin_by_id"} {
		if err := dropColumn(db, "federation_tokens", column); err != nil {
			db.Close()
			return nil, err
		}
	}
	// « Peut me relayer » voyage avec le code d'appairage jusqu'à l'accès délivré à un serveur (chantier 83 ; le
	// porteur, 2026-11-26 : « Quand je crée une nouvelle connexion dans Fédération ça ne me propose pas le relais »).
	if err := ensureColumn(db, "invitations", "relay_allowed", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	// LE RELAIS DE LA FÉDÉRATION (chantier 83 ; le porteur, 2026-11-26) : « Peut me relayer à ses appareils », coupé par
	// défaut — le serveur qui a cet accès peut repasser nos jeux aux appareils à qui il en donne un ; et, sur l'accès
	// qu'on délivre, les serveurs fédérés qu'on relaie à son porteur, un par un (leurs identifiants, séparés par des
	// virgules).
	if err := ensureColumn(db, "federation_tokens", "relay_allowed", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensureColumn(db, "federation_tokens", "relayed_servers", "VARCHAR(500) NOT NULL DEFAULT ''"); err != nil {
		db.Close()
		return nil, err
	}
	// QUI A ÉCHANGÉ L'ACCÈS (chantier 100, S2) : un serveur, un téléphone, ou un client de la fédération (une TV, un
	// navigateur). Il le dit en échangeant son code (`X-GameFlex-Kind`) ; un jeton collé à la main, ou un accès d'avant,
	// reste sans sorte.
	if err := ensureColumn(db, "federation_tokens", "kind", "VARCHAR(8) NOT NULL DEFAULT ''"); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec(`DROP TABLE IF EXISTS remote_administration`); err != nil {
		db.Close()
		return nil, fmt.Errorf("drop remote_administration: %w", err)
	}
	// Invite list sorting — existing databases predate the column.
	if err := ensureColumn(db, "users", "last_login", "DATETIME"); err != nil {
		db.Close()
		return nil, err
	}
	// LE MOT DE PASSE QU'UN MEMBRE CHOISIT, ET SES SESSIONS (chantier 55).
	//
	// password_set_at — quand le membre a choisi son mot de passe, par le lien
	// d'un compte ou dans « Mon mot de passe » ; vide, il attend son lien (son
	// `hashed_password` est vide aussi, et la connexion le refuse). Les comptes
	// qui ont un mot de passe sans cette date — ceux d'avant la colonne, ceux
	// qu'un chemin n'a pas datés — reçoivent leur date de création : ils ont
	// rejoint. Rejoué à chaque démarrage, sans effet une fois fait.
	//
	// session_generation — la génération des sessions du compte, que chaque
	// jeton porte (claim `gen`, auth.Claims) : la faire avancer coupe toutes les
	// sessions d'avant, sur tous les appareils.
	if err := ensureColumn(db, "users", "password_set_at", "DATETIME"); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensureColumn(db, "users", "session_generation", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	// games_generation — la génération de ses PARTIES : quand elle avance, ses
	// parties en cours finissent, au kernel qui la lit dans la liste des comptes.
	// Elle avance avec celle des sessions quand toutes ses sessions tombent — une
	// réinitialisation, « Déconnecter tous les appareils » —, et non quand
	// celui-ci reste connecté (« Mon mot de passe », « Déconnecter les autres
	// appareils ») : rien ne dit de quel appareil une partie vient.
	if err := ensureColumn(db, "users", "games_generation", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	// LES CODES D'APPAIRAGE (chantier 60, api/pairing.go) : six chiffres, deux
	// minutes, dans la table des invitations. Leurs modes ne vivent qu'en
	// mémoire : un démarrage les a tous fermés, et les codes restants partent.
	// QUI A COLLÉ LE JETON, ET SUR QUOI (#787) : le compte de l'appelant et son genre (serveur ou application) ; et le
	// nom affiché de la personne (chantier 100, S5).
	for _, column := range []string{"member", "kind", "member_name"} {
		if err := ensureColumn(db, "account_token_connections", column, "TEXT NOT NULL DEFAULT ''"); err != nil {
			db.Close()
			return nil, err
		}
	}
	if err := ensureColumn(db, "invitations", "pairing", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec(`DELETE FROM invitations WHERE pairing = 1`); err != nil {
		db.Close()
		return nil, fmt.Errorf("purge the pairing codes: %w", err)
	}
	// LES INVITATIONS EN LIEN ET EN QR CODE SONT PARTIES (chantier 107 ; le porteur, 2026-12-17 : « Seul par code
	// appairage ou par otp sera proposé ») : celles d'un compte, ou d'un serveur, qui attendaient encore ne s'échangent
	// plus. Restent les liens d'un compte (`join`, `reset`, member_links.go).
	if _, err := db.Exec(`DELETE FROM invitations WHERE kind IN ('account', 'federation') AND pairing = 0`); err != nil {
		db.Close()
		return nil, fmt.Errorf("drop the link invitations: %w", err)
	}
	// LA DOUBLE AUTHENTIFICATION (chantier 80, api/mfa.go) : `mfa_required`, l'administrateur l'impose à ce compte ;
	// `user_mfa`, le secret scellé avec la clé de `keys/` (internal/mfa), son activation, le dernier pas de code
	// employé (un code ne sert qu'une fois) et les empreintes des codes de secours (JSON). Une ligne sans `enabled_at`
	// est une activation commencée, pas encore prouvée par un premier code. La règle « imposée à tout le serveur » est
	// dans `settings` (`mfa_required_all`).
	if err := ensureColumn(db, "users", "mfa_required", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	// LA CONNEXION PAR CODE SEUL (`#914`, api/code_login.go) : ses codes faux, gardés en base ; au 20e, elle se ferme
	// pour ce compte jusqu'à la prochaine connexion avec le mot de passe.
	if err := ensureColumn(db, "users", "code_only_failures", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, err
	}
	// L'APPARENCE DE L'INTERFACE (`#1073`, issue #221, api/users_handlers.go › appearanceOf) : un objet JSON, celui que la
	// page a écrit ; NULL, celle d'un compte neuf. Les comptes d'avant prennent celle-là.
	if err := ensureColumn(db, "users", "appearance", "TEXT"); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS user_mfa (
		user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		secret     TEXT NOT NULL,
		enabled_at DATETIME,
		last_step  INTEGER NOT NULL DEFAULT 0,
		recovery   TEXT NOT NULL DEFAULT '[]'
	)`); err != nil {
		db.Close()
		return nil, fmt.Errorf("create user_mfa: %w", err)
	}
	// UN COMPTE SUSPENDU OU DÉSACTIVÉ (`#852`, `#853` ; le porteur, 2026-12-08 : « compte suspendu quand c'est l'admin
	// qui le fait et compte désactivé quand c'est le joueur lui-même ») : `suspended_at`, quand un administrateur l'a
	// suspendu ; `deactivated_at`, quand le membre l'a désactivé lui-même ; NULL, non. Les deux peuvent valoir ensemble
	// (api/account_state.go). Rien d'autre ne change : ses sauvegardes, ses connexions et ses accès restent, refusés tant
	// qu'il l'est. Ils remplacent `disabled_by` et `disabled_at` (journal 1056), qui ne disaient pas qui l'avait fait.
	for _, column := range []string{"suspended_at", "deactivated_at"} {
		if err := ensureColumn(db, "users", column, "DATETIME"); err != nil {
			db.Close()
			return nil, err
		}
	}
	for _, column := range []string{"disabled_by", "disabled_at"} {
		if err := dropColumn(db, "users", column); err != nil {
			db.Close()
			return nil, err
		}
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`); err != nil {
		db.Close()
		return nil, fmt.Errorf("create settings: %w", err)
	}
	// LES APPAREILS DU VPN INTÉGRÉ (chantier 101, api/vpn.go) : la clé publique de chacun et son adresse dans le
	// tunnel. La clé privée n'est jamais ici : l'appareil la garde. Ce qu'on en voit dans Réglages › Serveur › VPN.
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS vpn_peers (
		id            INTEGER PRIMARY KEY AUTOINCREMENT,
		label         TEXT NOT NULL,
		public_key    TEXT NOT NULL UNIQUE,
		address       TEXT NOT NULL UNIQUE,
		created_at    DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now', 'localtime')),
		created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL
	)`); err != nil {
		db.Close()
		return nil, fmt.Errorf("create vpn_peers: %w", err)
	}
	// LE TUNNEL D'UN ACCÈS (chantier 101, V3) : un appareil qui a reçu son tunnel à l'échange d'un code ou d'une
	// invitation est attaché à l'accès né là — un jeton de catalogue, ou une connexion à un compte. Retirer l'accès
	// retire le tunnel ; un appareil ajouté à la main dans Réglages › VPN n'a ni l'un ni l'autre.
	if err := ensureColumn(db, "vpn_peers", "federation_token_id", "INTEGER REFERENCES federation_tokens(id) ON DELETE CASCADE"); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensureColumn(db, "vpn_peers", "account_token_id", "INTEGER REFERENCES account_tokens(id) ON DELETE CASCADE"); err != nil {
		db.Close()
		return nil, err
	}
	// LES TUNNELS QUE CET APPAREIL A REÇUS COMME CLIENT (chantier 101, V4 : GameFlex OS, l'AppImage, l'application) : un
	// par serveur rejoint, retiré avec lui. Sa clé privée est dans keys/vpn-client.key, jamais ici. `allowed_ips` : les
	// adresses du serveur qui passent par le tunnel, séparées par des virgules.
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS vpn_client_tunnels (
		server_id   INTEGER PRIMARY KEY REFERENCES federation_servers(id) ON DELETE CASCADE,
		server_key  TEXT NOT NULL,
		endpoint    TEXT NOT NULL,
		address     TEXT NOT NULL,
		allowed_ips TEXT NOT NULL,
		keepalive   INTEGER NOT NULL DEFAULT 25
	)`); err != nil {
		db.Close()
		return nil, fmt.Errorf("create vpn_client_tunnels: %w", err)
	}
	// L'ANCIEN INTERRUPTEUR DU VPN (chantier 101, V2) : remplacé par ses trois modes (`vpn_mode`), il ne reste rien de lui.
	if _, err := db.Exec(`DELETE FROM settings WHERE key = 'vpn_enabled'`); err != nil {
		db.Close()
		return nil, fmt.Errorf("drop the old vpn switch: %w", err)
	}
	// « MON PROPRE VPN » (`own`) PARTI (`#898`) : le mode enregistré redevient `off`, le défaut — sa ligne s'efface.
	if _, err := db.Exec(`DELETE FROM settings WHERE key = 'vpn_mode' AND value = 'own'`); err != nil {
		db.Close()
		return nil, fmt.Errorf("drop the own vpn mode: %w", err)
	}
	// Après la colonne `pairing` des invitations, que la suppression des invitations de serveur lit.
	if err := twinBothWays(db); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec(`UPDATE users SET password_set_at = COALESCE(created_at, strftime('%Y-%m-%d %H:%M:%f', 'now', 'localtime'))
		WHERE password_set_at IS NULL AND hashed_password != ''`); err != nil {
		db.Close()
		return nil, fmt.Errorf("date the chosen passwords: %w", err)
	}

	return db, nil
}

// twinBothWays — LE JUMELAGE VAUT DANS LES DEUX SENS (chantier 107, GameFlex EX ; le porteur, 2026-12-16 : « On fait le
// jumelage qu'une seule fois et les 2 serveurs se partagent les contenus ») : l'accès délivré à un serveur est la moitié
// d'un jumelage, rattachée au serveur jumelé (`federation_tokens.server_id`) ; l'autre moitié est le jeton qu'il nous a
// délivré (`federation_servers.token`). Retirer le jumelage retire les deux.
//
// LA FÉDÉRATION D'AVANT LA 1.0.0 SE SUPPRIME, sans conversion (le porteur, 2026-12-24 : « On va migrer depuis la
// dernière version 0.24.1 et on va supprimer les jumelages ») : une base d'avant n'a pas la colonne, c'est à son ajout
// que partent les accès délivrés à un serveur ou collés à la main, les invitations de serveur (EX n'a que le code), les
// serveurs du registre avec les comptes fédérés qui les visaient (et leurs favoris, leurs tunnels), et les connexions à
// nos comptes avec qui s'en servait : leur autre moitié, la liste d'un appareil ou le compte fédéré d'un autre serveur,
// part aussi de son côté. Le CHANGELOG et le README de la 1.0.0 le disent. Les accès des appareils (`phone`,
// `client`) restent : l'administration les montre toujours.
//
// À chaque démarrage, une moitié délivrée restée sans serveur (un jumelage interrompu entre ses deux étapes) part.
func twinBothWays(db *sql.DB) error {
	var present int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('federation_tokens') WHERE name = 'server_id'`).Scan(&present); err != nil {
		return fmt.Errorf("inspect federation_tokens: %w", err)
	}
	if present == 0 {
		for _, statement := range []string{
			`ALTER TABLE federation_tokens ADD COLUMN server_id INTEGER REFERENCES federation_servers(id) ON DELETE CASCADE`,
			`DELETE FROM federation_tokens WHERE kind NOT IN ('phone', 'client')`,
			`DELETE FROM federated_accounts`,
			`DELETE FROM federation_servers`,
			`DELETE FROM account_tokens`,
			`DELETE FROM invitations WHERE kind = 'federation' AND pairing = 0`,
		} {
			if _, err := db.Exec(statement); err != nil {
				return fmt.Errorf("twin both ways: %w", err)
			}
		}
	}
	if _, err := db.Exec(`DELETE FROM federation_tokens WHERE kind = 'server' AND server_id IS NULL`); err != nil {
		return fmt.Errorf("drop the interrupted twins: %w", err)
	}

	return nil
}

// dropSingleAccountTokens — l'ancien jeton unique d'un compte (chantier 20), s'il est encore là : sa table n'a pas de
// `label`. Elle part avec ses connexions et le déclencheur qui la remplissait.
func dropSingleAccountTokens(db *sql.DB) error {
	var tables, labelled int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'account_tokens'`).Scan(&tables); err != nil {
		return fmt.Errorf("inspect account_tokens: %w", err)
	}
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('account_tokens') WHERE name = 'label'`).Scan(&labelled); err != nil {
		return fmt.Errorf("inspect account_tokens: %w", err)
	}
	if tables == 0 || labelled > 0 {
		_, err := db.Exec(`DROP TRIGGER IF EXISTS users_account_token`)

		return err
	}
	for _, statement := range []string{`DROP TRIGGER IF EXISTS users_account_token`, `DROP TABLE IF EXISTS account_token_connections`, `DROP TABLE IF EXISTS account_tokens`} {
		if _, err := db.Exec(statement); err != nil {
			return fmt.Errorf("drop the single account tokens: %w", err)
		}
	}

	return nil
}

// dropColumn — retire une colonne qui n'a plus d'usage, si elle est encore là.
func dropColumn(db *sql.DB, table, column string) error {
	var present int
	if err := db.QueryRow(fmt.Sprintf("SELECT count(*) FROM pragma_table_info('%s') WHERE name = ?", table), column).Scan(&present); err != nil {
		return fmt.Errorf("inspect %s: %w", table, err)
	}
	if present == 0 {
		return nil
	}
	if _, err := db.Exec(fmt.Sprintf("ALTER TABLE %s DROP COLUMN %s", table, column)); err != nil {
		return fmt.Errorf("drop %s.%s: %w", table, column, err)
	}

	return nil
}

func ensureColumn(db *sql.DB, table, column, definition string) error {
	rows, err := db.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return fmt.Errorf("inspect %s: %w", table, err)
	}
	defer rows.Close()

	for rows.Next() {
		var cid, notNull, pk int
		var name, columnType string
		var defaultValue any
		if err := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &pk); err != nil {
			return fmt.Errorf("read %s columns: %w", table, err)
		}
		if name == column {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate %s columns: %w", table, err)
	}

	if _, err := db.Exec(fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, column, definition)); err != nil {
		return fmt.Errorf("add %s.%s: %w", table, column, err)
	}
	return nil
}
