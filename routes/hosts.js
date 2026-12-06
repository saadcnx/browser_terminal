'use strict';

const express = require('express');
const { listHosts, getHost, createHost, updateHost, deleteHost, resolveCredentials } = require('../db');
const { encrypt } = require('../crypto');

const router = express.Router();

const VALID_AUTH = new Set(['password', 'key']);

function toPublic(row) {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    auth_type: row.auth_type,
    has_secret: !!row.secret_enc,
    created_at: row.created_at,
  };
}

function validateBody(body, { requireSecret }) {
  const name = String(body.name || '').trim();
  const host = String(body.host || '').trim();
  const port = Number(body.port) || 22;
  const username = String(body.username || '').trim();
  const auth_type = String(body.auth_type || 'password');
  if (!name) throw new Error('name required');
  if (!host) throw new Error('host required');
  if (!username) throw new Error('username required');
  if (!VALID_AUTH.has(auth_type)) throw new Error('auth_type must be password or key');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid port');
  const secret = body.secret;
  if (requireSecret && !secret) throw new Error('secret required');
  return { name, host, port, username, auth_type, secret };
}

function packSecret(auth_type, secret, passphrase) {
  if (!secret) return null;
  if (auth_type === 'password') return encrypt(JSON.stringify({ password: secret }));
  return encrypt(JSON.stringify({ key: secret, passphrase: passphrase || '' }));
}

router.get('/', (req, res) => {
  res.json(listHosts().map(toPublic));
});

router.get('/:id', (req, res) => {
  const row = getHost(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'not found' });
  res.json(toPublic(row));
});

router.post('/:id/creds', (req, res) => {
  const creds = resolveCredentials(Number(req.params.id));
  if (!creds) return res.status(404).json({ error: 'not found or no secret' });
  res.json(creds);
});

router.post('/', (req, res) => {
  try {
    const data = validateBody(req.body, { requireSecret: true });
    const row = createHost({
      name: data.name,
      host: data.host,
      port: data.port,
      username: data.username,
      auth_type: data.auth_type,
      secret_enc: packSecret(data.auth_type, data.secret, req.body.passphrase),
    });
    res.status(201).json(toPublic(row));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = getHost(id);
    if (!existing) return res.status(404).json({ error: 'not found' });
    const data = validateBody(req.body, { requireSecret: false });
    if (data.auth_type !== existing.auth_type && !data.secret) {
      throw new Error('secret required when changing auth type');
    }
    const secret_enc = data.secret
      ? packSecret(data.auth_type, data.secret, req.body.passphrase)
      : existing.secret_enc;
    const row = updateHost(id, {
      name: data.name,
      host: data.host,
      port: data.port,
      username: data.username,
      auth_type: data.auth_type,
      secret_enc,
    });
    res.json(toPublic(row));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const ok = deleteHost(Number(req.params.id));
  if (!ok) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
});

module.exports = router;