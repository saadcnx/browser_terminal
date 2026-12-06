'use strict';

const { WebSocketServer } = require('ws');
const { Client } = require('ssh2');
const {
  resolveCredentials,
  getKnownHost, upsertKnownHost, touchKnownHost,
  startAuditSession, endAuditSession,
} = require('../db');
const { userFromRequest } = require('../middleware/auth');

const DEFAULT_TERM = 'xterm-256color';
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const READY_TIMEOUT_MS = 20000;
const KEEPALIVE_MS = 10000;

const WS_RATE_WINDOW_MS = 60_000;
const WS_RATE_MAX = 30;
const WS_RATE_CLEANUP_AT = 10000;
const wsRateHits = new Map();

const HOST_KEY_POLICY = process.env.SSH_HOST_KEY_POLICY || 'tofu';

function realIp(req) {
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function allowWsIp(ip) {
  const now = Date.now();
  if (wsRateHits.size > WS_RATE_CLEANUP_AT) {
    for (const [k, v] of wsRateHits) {
      if (now > v.reset) wsRateHits.delete(k);
    }
  }
  const entry = wsRateHits.get(ip) || { count: 0, reset: now + WS_RATE_WINDOW_MS };
  if (now > entry.reset) {
    entry.count = 0;
    entry.reset = now + WS_RATE_WINDOW_MS;
  }
  entry.count += 1;
  wsRateHits.set(ip, entry);
  return entry.count <= WS_RATE_MAX;
}

function buildHostVerifier(host, port) {
  if (HOST_KEY_POLICY === 'off') {
    return () => true;
  }
  return (hashedKey) => {
    const known = getKnownHost(host, port);
    if (known) {
      if (known.fingerprint === hashedKey) {
        touchKnownHost(host, port);
        return true;
      }
      return false;
    }
    if (HOST_KEY_POLICY === 'strict') return false;
    upsertKnownHost(host, port, hashedKey);
    return true;
  };
}

function buildConfig(msg) {
  let cfg;
  if (msg.hostId) {
    const creds = resolveCredentials(Number(msg.hostId));
    if (!creds) throw new Error('saved host not found or missing secret');
    cfg = {
      host: creds.host,
      port: creds.port,
      username: creds.username,
      readyTimeout: READY_TIMEOUT_MS,
      keepaliveInterval: KEEPALIVE_MS,
    };
    if (creds.auth_type === 'key') {
      if (!creds.privateKey) throw new Error('saved host has no private key');
      cfg.privateKey = creds.privateKey;
      if (creds.passphrase) cfg.passphrase = creds.passphrase;
    } else {
      cfg.password = creds.password || '';
    }
  } else {
    if (!msg.host || !msg.username) throw new Error('host and username required');
    cfg = {
      host: msg.host,
      port: Number(msg.port) || 22,
      username: msg.username,
      readyTimeout: READY_TIMEOUT_MS,
      keepaliveInterval: KEEPALIVE_MS,
    };
    if (msg.privateKey) {
      cfg.privateKey = msg.privateKey;
      if (msg.password) cfg.passphrase = msg.password;
    } else {
      cfg.password = msg.password || '';
    }
  }
  cfg.hostHash = 'sha256';
  cfg.hostVerifier = buildHostVerifier(cfg.host, cfg.port);
  return cfg;
}

const sessions = new Map();
let nextSessionId = 1;

function attach(server) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: (info) => {
      const user = userFromRequest(info.req);
      if (!user) return false;
      const ip = realIp(info.req);
      return allowWsIp(ip);
    },
  });

  wss.on('connection', (ws, req) => {
    const user = userFromRequest(req);
    if (!user) {
      ws.close(1008, 'Unauthorized');
      return;
    }
    const ip = realIp(req);

    const sessionId = nextSessionId++;
    const meta = {
      userId: user.uid,
      username: user.username,
      ip,
      hostId: null,
      hostName: null,
      auditId: null,
    };
    sessions.set(sessionId, meta);

    let ssh = null;
    let stream = null;

    const sendJson = (payload) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
    };

    const closeSsh = () => {
      if (stream) { try { stream.end(); } catch (_) { /* ignore */ } stream = null; }
      if (ssh) { try { ssh.end(); } catch (_) { /* ignore */ } ssh = null; }
    };

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (_) { return; }

      if (msg.type === 'connect') {
        if (ssh) return;
        let cfg;
        try { cfg = buildConfig(msg); }
        catch (err) { sendJson({ type: 'error', message: err.message }); return; }

        meta.hostId = msg.hostId || null;
        meta.hostName = msg.name || msg.host || 'adhoc';
        try {
          meta.auditId = startAuditSession(meta.userId, meta.hostId, meta.hostName, meta.ip);
        } catch (_) { /* audit failure is not fatal */ }

        ssh = new Client();
        ssh.on('ready', () => {
          sendJson({ type: 'status', message: 'connected' });
          ssh.shell({ term: DEFAULT_TERM, cols: DEFAULT_COLS, rows: DEFAULT_ROWS }, (err, s) => {
            if (err) {
              sendJson({ type: 'error', message: err.message });
              closeSsh();
              return;
            }
            stream = s;
            stream.on('data', (d) => sendJson({ type: 'data', data: d.toString('utf8') }));
            stream.stderr.on('data', (d) => sendJson({ type: 'data', data: d.toString('utf8') }));
            stream.on('close', () => {
              sendJson({ type: 'status', message: 'closed' });
              closeSsh();
            });
          });
        });
        ssh.on('error', (err) => sendJson({ type: 'error', message: err.message }));
        ssh.on('close', () => {
          sendJson({ type: 'status', message: 'disconnected' });
          closeSsh();
        });
        try {
          ssh.connect(cfg);
        } catch (err) {
          sendJson({ type: 'error', message: err.message });
          closeSsh();
        }
      } else if (msg.type === 'input' && stream) {
        stream.write(msg.data);
      } else if (msg.type === 'resize' && stream) {
        stream.setWindow(msg.rows, msg.cols, 0, 0);
      } else if (msg.type === 'disconnect') {
        closeSsh();
      }
    });

    ws.on('close', () => {
      closeSsh();
      if (meta.auditId) {
        try { endAuditSession(meta.auditId, 'closed'); } catch (_) { /* ignore */ }
      }
      sessions.delete(sessionId);
    });
  });

  return () => sessions.size;
}

module.exports = { attach };