'use strict';

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { decrypt } = require('./crypto');
const { hashPassword } = require('./auth');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'hosts.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL,
    auth_type TEXT NOT NULL DEFAULT 'password',
    secret_enc TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_hosts_name ON hosts(name);

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    totp_secret TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS auth_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    ip TEXT,
    success INTEGER NOT NULL,
    reason TEXT,
    ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_auth_log_ts ON auth_log(ts);

  CREATE TABLE IF NOT EXISTS known_hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    fingerprint TEXT NOT NULL,
    first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(host, port)
  );

  CREATE TABLE IF NOT EXISTS sessions_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    host_id INTEGER,
    host_name TEXT,
    ip TEXT,
    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TEXT,
    status TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions_audit(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions_audit(started_at);
`);

const stmts = {
  hostList: db.prepare('SELECT * FROM hosts ORDER BY name COLLATE NOCASE'),
  hostGet: db.prepare('SELECT * FROM hosts WHERE id = ?'),
  hostInsert: db.prepare(`
    INSERT INTO hosts (name, host, port, username, auth_type, secret_enc)
    VALUES (@name, @host, @port, @username, @auth_type, @secret_enc)
  `),
  hostUpdate: db.prepare(`
    UPDATE hosts SET
      name = @name,
      host = @host,
      port = @port,
      username = @username,
      auth_type = @auth_type,
      secret_enc = @secret_enc
    WHERE id = @id
  `),
  hostDelete: db.prepare('DELETE FROM hosts WHERE id = ?'),

  userByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  userInsert: db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)'),
  userTouch: db.prepare('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?'),
  userCount: db.prepare('SELECT COUNT(*) AS c FROM users'),

  authLogInsert: db.prepare('INSERT INTO auth_log (username, ip, success, reason) VALUES (?, ?, ?, ?)'),

  knownGet: db.prepare('SELECT * FROM known_hosts WHERE host = ? AND port = ?'),
  knownUpsert: db.prepare(`
    INSERT INTO known_hosts (host, port, fingerprint)
    VALUES (?, ?, ?)
    ON CONFLICT(host, port) DO UPDATE SET
      fingerprint = excluded.fingerprint,
      last_seen = CURRENT_TIMESTAMP
  `),
  knownTouch: db.prepare('UPDATE known_hosts SET last_seen = CURRENT_TIMESTAMP WHERE host = ? AND port = ?'),
  knownList: db.prepare('SELECT * FROM known_hosts ORDER BY host, port'),

  auditStart: db.prepare(`
    INSERT INTO sessions_audit (user_id, host_id, host_name, ip)
    VALUES (?, ?, ?, ?)
  `),
  auditEnd: db.prepare('UPDATE sessions_audit SET ended_at = CURRENT_TIMESTAMP, status = ? WHERE id = ?'),
};

function listHosts() {
  return stmts.hostList.all();
}

function getHost(id) {
  return stmts.hostGet.get(id);
}

function createHost(data) {
  const info = stmts.hostInsert.run(data);
  return getHost(info.lastInsertRowid);
}

function updateHost(id, data) {
  stmts.hostUpdate.run({ ...data, id });
  return getHost(id);
}

function deleteHost(id) {
  return stmts.hostDelete.run(id).changes > 0;
}

function resolveCredentials(id) {
  const row = getHost(id);
  if (!row || !row.secret_enc) return null;
  const blob = JSON.parse(decrypt(row.secret_enc));
  return {
    host: row.host,
    port: row.port,
    username: row.username,
    auth_type: row.auth_type,
    password: blob.password,
    privateKey: blob.key,
    passphrase: blob.passphrase,
  };
}

function findUserByUsername(username) {
  return stmts.userByUsername.get(username);
}

function findUserById(id) {
  return stmts.userById.get(id);
}

function touchUserLogin(id) {
  stmts.userTouch.run(id);
}

function recordAuthAttempt(username, ip, success, reason) {
  stmts.authLogInsert.run(username, ip || null, success ? 1 : 0, reason || null);
}

function bootstrapAdmin() {
  const count = stmts.userCount.get().c;
  if (count > 0) return;
  const username = process.env.ADMIN_USER;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    throw new Error('no users exist; set ADMIN_USER and ADMIN_PASSWORD to bootstrap');
  }
  stmts.userInsert.run(username, hashPassword(password));
  console.log(`bootstrapped admin user: ${username}`);
}

function getKnownHost(host, port) {
  return stmts.knownGet.get(host, port);
}

function upsertKnownHost(host, port, fingerprint) {
  stmts.knownUpsert.run(host, port, fingerprint);
}

function touchKnownHost(host, port) {
  stmts.knownTouch.run(host, port);
}

function listKnownHosts() {
  return stmts.knownList.all();
}

function startAuditSession(userId, hostId, hostName, ip) {
  const info = stmts.auditStart.run(userId, hostId, hostName, ip);
  return info.lastInsertRowid;
}

function endAuditSession(id, status) {
  stmts.auditEnd.run(status, id);
}

module.exports = {
  db,
  listHosts, getHost, createHost, updateHost, deleteHost, resolveCredentials,
  findUserByUsername, findUserById, touchUserLogin, recordAuthAttempt, bootstrapAdmin,
  getKnownHost, upsertKnownHost, touchKnownHost, listKnownHosts,
  startAuditSession, endAuditSession,
};