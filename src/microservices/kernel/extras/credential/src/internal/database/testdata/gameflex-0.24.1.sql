-- LE SCHÉMA D'UNE VRAIE BASE DE LA 0.24.1 (la pile de release, relevé le 2026-12-25), sans aucune ligne : ce que
-- la mise à jour vers la 1.0.0 trouve chez qui l'a installée. Seules les tables du service des comptes.

CREATE TABLE account_token_connections (
    token_id      INTEGER NOT NULL REFERENCES account_tokens(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    address       TEXT NOT NULL,
    first_used_at DATETIME NOT NULL,
    last_used_at  DATETIME NOT NULL,
    use_count     INTEGER NOT NULL DEFAULT 1,
    member        TEXT NOT NULL DEFAULT '',
    kind          TEXT NOT NULL DEFAULT '', member_name TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (token_id, name, address)
);

CREATE TABLE "account_tokens" (
			id           INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			label        VARCHAR(100) NOT NULL,
			token        VARCHAR(64) NOT NULL UNIQUE,
			expires_at   DATETIME,
			created_at   DATETIME,
			use_count    INTEGER NOT NULL DEFAULT 0,
			last_used_at DATETIME
		);

CREATE TABLE controller_mappings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    console_id VARCHAR(100) NOT NULL,
    keyboard   JSON,
    gamepad    JSON,
    updated_at DATETIME
);

CREATE TABLE disabled_consoles (
		console_id     VARCHAR(40) PRIMARY KEY,
		disabled_at    DATETIME,
		disabled_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL
	);

CREATE TABLE favorites (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    console_id VARCHAR(100) NOT NULL,
    reference  VARCHAR(255) NOT NULL,
    server_id  INTEGER REFERENCES federation_servers(id) ON DELETE CASCADE,
    title      VARCHAR(255),
    created_at DATETIME,
    UNIQUE (user_id, console_id, reference)
);

CREATE TABLE federated_accounts (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    server_id  INTEGER NOT NULL REFERENCES federation_servers(id) ON DELETE CASCADE,
    token      VARCHAR(255) NOT NULL,
    created_at DATETIME, last_used_at DATETIME,
    PRIMARY KEY (user_id, server_id)
);

CREATE TABLE federation_servers (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    link          VARCHAR(255) NOT NULL UNIQUE,
    token         VARCHAR(255) NOT NULL,
    hostname      VARCHAR(100) NOT NULL,
    identity      VARCHAR(100),
    created_at    DATETIME,
    created_by_id INTEGER REFERENCES users(id)
);

CREATE TABLE federation_tokens (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    label         VARCHAR(100) NOT NULL,
    scopes        VARCHAR(255) NOT NULL DEFAULT 'catalog',
    token_hash    VARCHAR(64) NOT NULL UNIQUE,
    prefix        VARCHAR(12) NOT NULL,
    created_at    DATETIME,
    created_by_id INTEGER REFERENCES users(id),
    last_used_at  DATETIME
, consoles VARCHAR(500) NOT NULL DEFAULT '*', remote_admin INTEGER NOT NULL DEFAULT 0, relay_allowed INTEGER NOT NULL DEFAULT 0, relayed_servers VARCHAR(500) NOT NULL DEFAULT '', kind VARCHAR(8) NOT NULL DEFAULT '');

CREATE TABLE game_status_consoles (
    console_id VARCHAR(100) PRIMARY KEY,
    status     VARCHAR(20) NOT NULL,
    set_by     VARCHAR(255),
    set_at     DATETIME
);

CREATE TABLE game_status_reports (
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

CREATE TABLE hidden_disks (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    disk       VARCHAR(255) NOT NULL,
    created_at DATETIME,
    PRIMARY KEY (user_id, disk)
);

CREATE TABLE hidden_relayed_servers (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    via_id     INTEGER NOT NULL REFERENCES federation_servers(id) ON DELETE CASCADE,
    relayed_id INTEGER NOT NULL,
    created_at DATETIME,
    PRIMARY KEY (user_id, via_id, relayed_id)
);

CREATE TABLE hidden_servers (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    server_id  INTEGER NOT NULL REFERENCES federation_servers(id) ON DELETE CASCADE,
    created_at DATETIME,
    PRIMARY KEY (user_id, server_id)
);

CREATE TABLE invitations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    kind          VARCHAR(20) NOT NULL,
    code_hash     VARCHAR(64) NOT NULL UNIQUE,
    label         VARCHAR(100) NOT NULL,
    scopes        VARCHAR(255) NOT NULL DEFAULT '',
    user_id       INTEGER REFERENCES users(id) ON DELETE CASCADE,
    expires_at    TEXT NOT NULL,
    created_at    DATETIME,
    created_by_id INTEGER REFERENCES users(id) ON DELETE CASCADE
, pairing INTEGER NOT NULL DEFAULT 0, remote_admin INTEGER NOT NULL DEFAULT 0, relay_allowed INTEGER NOT NULL DEFAULT 0, duration VARCHAR(4) NOT NULL DEFAULT '');

CREATE TABLE key_mappings (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id              INTEGER NOT NULL REFERENCES users(id),
    physical_device_id   VARCHAR(255) NOT NULL,
    physical_device_type VARCHAR(20) NOT NULL,
    controller_name      VARCHAR(50) NOT NULL,
    mapping              JSON NOT NULL,
    updated_at           DATETIME
);

CREATE TABLE key_positionings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id),
    controller_name VARCHAR(50) NOT NULL,
    slot_index      INTEGER NOT NULL,
    is_default      BOOLEAN NOT NULL DEFAULT 0,
    layout          JSON,
    opacity         REAL NOT NULL DEFAULT 1.0,
    updated_at      DATETIME
);

CREATE TABLE metadata_services (
    service       VARCHAR(40) PRIMARY KEY,
    fields        TEXT NOT NULL,
    updated_at    DATETIME,
    updated_by_id INTEGER REFERENCES users(id)
);

CREATE TABLE notification_preferences (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id           INTEGER NOT NULL REFERENCES users(id),
    notification_type VARCHAR(30) NOT NULL,
    enabled           BOOLEAN NOT NULL DEFAULT 1,
    updated_at        DATETIME
);

CREATE TABLE play_history (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id),
    console_id    VARCHAR(100) NOT NULL,
    reference     VARCHAR(255) NOT NULL,
    title         VARCHAR(255),
    go_session_id VARCHAR(64),
    started_at    DATETIME,
    ended_at      DATETIME
);

CREATE TABLE push_subscriptions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    endpoint   VARCHAR(1024) NOT NULL UNIQUE,
    p256dh     VARCHAR(255) NOT NULL,
    auth       VARCHAR(255) NOT NULL,
    created_at DATETIME
);

CREATE TABLE settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);

CREATE TABLE user_mfa (
		user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		secret     TEXT NOT NULL,
		enabled_at DATETIME,
		last_step  INTEGER NOT NULL DEFAULT 0,
		recovery   TEXT NOT NULL DEFAULT '[]'
	);

CREATE TABLE users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    username        VARCHAR(100) NOT NULL UNIQUE,
    hashed_password VARCHAR(255) NOT NULL,
    display_name    VARCHAR(100) NOT NULL,
    role_level      INTEGER NOT NULL DEFAULT 2,
    created_at      DATETIME,
    created_by_id   INTEGER REFERENCES users(id),
    last_login      DATETIME
, consoles VARCHAR(500) NOT NULL DEFAULT '*', password_set_at DATETIME, session_generation INTEGER NOT NULL DEFAULT 0, games_generation INTEGER NOT NULL DEFAULT 0, mfa_required INTEGER NOT NULL DEFAULT 0, code_only_failures INTEGER NOT NULL DEFAULT 0, suspended_at DATETIME, deactivated_at DATETIME);

CREATE TABLE vpn_client_tunnels (
		server_id   INTEGER PRIMARY KEY REFERENCES federation_servers(id) ON DELETE CASCADE,
		server_key  TEXT NOT NULL,
		endpoint    TEXT NOT NULL,
		address     TEXT NOT NULL,
		allowed_ips TEXT NOT NULL,
		keepalive   INTEGER NOT NULL DEFAULT 25
	);

CREATE TABLE vpn_peers (
		id            INTEGER PRIMARY KEY AUTOINCREMENT,
		label         TEXT NOT NULL,
		public_key    TEXT NOT NULL UNIQUE,
		address       TEXT NOT NULL UNIQUE,
		created_at    DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now', 'localtime')),
		created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL
	, federation_token_id INTEGER REFERENCES federation_tokens(id) ON DELETE CASCADE, account_token_id INTEGER REFERENCES account_tokens(id) ON DELETE CASCADE);

CREATE INDEX account_tokens_user ON account_tokens (user_id);

CREATE INDEX game_status_reports_game ON game_status_reports (console_id, game_id, id);

CREATE INDEX idx_controller_mappings_user ON controller_mappings(user_id);

CREATE INDEX idx_federation_tokens_hash ON federation_tokens(token_hash);

CREATE INDEX idx_key_mappings_device ON key_mappings(physical_device_id);

CREATE INDEX idx_key_mappings_user ON key_mappings(user_id);

CREATE INDEX idx_key_positionings_user ON key_positionings(user_id);

CREATE INDEX idx_notification_preferences_user ON notification_preferences(user_id);

CREATE INDEX idx_play_history_user ON play_history(user_id);

CREATE INDEX idx_push_subscriptions_endpoint ON push_subscriptions(endpoint);

CREATE INDEX idx_push_subscriptions_user ON push_subscriptions(user_id);

CREATE INDEX idx_users_username ON users(username);

