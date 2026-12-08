CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    currency TEXT NOT NULL DEFAULT 'RUB' CHECK (length(currency) = 3),
    current_minor INTEGER NOT NULL DEFAULT 0 CHECK (current_minor >= 0),
    goal_minor INTEGER NOT NULL DEFAULT 0 CHECK (goal_minor >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO app_settings (id, currency, current_minor, goal_minor)
VALUES (1, 'RUB', 0, 0);

CREATE TABLE IF NOT EXISTS oauth_credentials (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    streamer_user_id TEXT NOT NULL UNIQUE,
    streamer_name TEXT NOT NULL,
    access_token_enc TEXT NOT NULL,
    refresh_token_enc TEXT NOT NULL,
    token_expires_at INTEGER NOT NULL,
    scopes TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS oauth_states (
    state_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_states_expires
    ON oauth_states (expires_at);

CREATE TABLE IF NOT EXISTS processed_donations (
    donation_id TEXT PRIMARY KEY,
    amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
    currency TEXT NOT NULL CHECK (length(currency) = 3),
    accepted INTEGER NOT NULL CHECK (accepted IN (0, 1)),
    donor_name TEXT NOT NULL DEFAULT '',
    source_created_at TEXT,
    received_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_processed_donations_received
    ON processed_donations (received_at);

CREATE TABLE IF NOT EXISTS integration_status (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    connection_state TEXT NOT NULL DEFAULT 'not_connected',
    connected_at INTEGER,
    last_message_at INTEGER,
    last_donation_at INTEGER,
    last_error TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO integration_status (id, connection_state)
VALUES (1, 'not_connected');

-- Proven multi-streamer DonationAlerts schema, isolated to this Sumerki database.
CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  da_user_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  payload_enc TEXT,
  token_expires_at INTEGER NOT NULL DEFAULT 0,
  current_amount REAL NOT NULL DEFAULT 0,
  goal_amount REAL NOT NULL DEFAULT 10000,
  currency TEXT NOT NULL DEFAULT 'RUB',
  widget_key_hash TEXT NOT NULL UNIQUE,
  widget_key_enc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_state (
  state TEXT PRIMARY KEY,
  current_amount REAL NOT NULL,
  goal_amount REAL NOT NULL,
  currency TEXT NOT NULL,
  client_nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions(account_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS donations (
  account_id TEXT NOT NULL,
  donation_id TEXT NOT NULL,
  username TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  counted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, donation_id),
  FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS donations_account_created_idx ON donations(account_id, created_at);
