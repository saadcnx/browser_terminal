'use strict';

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { decrypt } = require('./crypto');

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
`);

const stmts = {
  list: db.prepare('SELECT * FROM hosts ORDER BY name COLLATE NOCASE'),
  get: db.prepare('SELECT * FROM hosts WHERE id = ?'),
  insert: db.prepare(`
    INSERT INTO hosts (name, host, port, username, auth_type, secret_enc)
    VALUES (@name, @host, @port, @username, @auth_type, @secret_enc)
  `),
  update: db.prepare(`
    UPDATE hosts SET
      name = @name,
      host = @host,
      port = @port,
      username = @username,
      auth_type = @auth_type,
      secret_enc = @secret_enc
    WHERE id = @id
  `),
  remove: db.prepare('DELETE FROM hosts WHERE id = ?'),
};

function listHosts() {
  return stmts.list.all();
}

function getHost(id) {
  return stmts.get.get(id);
}

function createHost(data) {
  const info = stmts.insert.run(data);
  return getHost(info.lastInsertRowid);
}

function updateHost(id, data) {
  stmts.update.run({ ...data, id });
  return getHost(id);
}

function deleteHost(id) {
  return stmts.remove.run(id).changes > 0;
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

module.exports = {
  db,
  listHosts,
  getHost,
  createHost,
  updateHost,
  deleteHost,
  resolveCredentials,
};