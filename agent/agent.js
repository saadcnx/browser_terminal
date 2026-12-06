'use strict';

const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Client } = require('ssh2');

const CONFIG_PATH = path.join(__dirname, 'config.json');
const KNOWN_HOSTS_PATH = path.join(__dirname, 'known_hosts.json');
const DEFAULT_TERM = 'xterm-256color';
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const READY_TIMEOUT_MS = 20000;
const KEEPALIVE_MS = 10000;
const BIND_HOST = '127.0.0.1';
const PENDING_CAP = 10;
const MIN_TOKEN_LEN = 16;
const AGENT_VERSION = '1.0.0';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fail(`config missing: ${CONFIG_PATH} — copy config.example.json to config.json and edit it`);
  }
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (err) {
    fail(`config parse failed: ${err.message}`);
  }
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) {
    fail('config.port must be an integer 1-65535');
  }
  if (typeof cfg.agentToken !== 'string' || cfg.agentToken.length < MIN_TOKEN_LEN) {
    fail(`config.agentToken must be at least ${MIN_TOKEN_LEN} characters`);
  }
  if (cfg.agentToken === 'CHANGE_ME_TO_A_LONG_RANDOM_STRING') {
    fail('config.agentToken is still the placeholder — generate one with: node -e "console.log(require(\'crypto\').randomBytes(24).toString(\'hex\'))"');
  }
  if (!Array.isArray(cfg.allowedLanCidr) || cfg.allowedLanCidr.length === 0) {
    fail('config.allowedLanCidr must be a non-empty array of CIDR strings');
  }
  const hostKeyPolicy = cfg.hostKeyPolicy || 'tofu';
  if (!['tofu', 'strict', 'off'].includes(hostKeyPolicy)) {
    fail('config.hostKeyPolicy must be tofu, strict, or off');
  }
  cfg.hostKeyPolicy = hostKeyPolicy;
  const maxConnectAttempts = cfg.maxConnectAttempts || 5;
  if (!Number.isInteger(maxConnectAttempts) || maxConnectAttempts < 1) {
    fail('config.maxConnectAttempts must be a positive integer');
  }
  cfg.maxConnectAttempts = maxConnectAttempts;
  return cfg;
}

const config = loadConfig();

function ipToInt(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4) return null;
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function cidrToRange(cidr) {
  const idx = String(cidr).indexOf('/');
  if (idx < 0) return null;
  const base = cidr.slice(0, idx).trim();
  const bits = Number(cidr.slice(idx + 1).trim());
  const start = ipToInt(base);
  if (start === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  const network = (start & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  return { network, broadcast };
}

const allowedRanges = config.allowedLanCidr.map(cidrToRange).filter(Boolean);

function logEvent(kind, details) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${kind}${details ? ' ' + details : ''}`);
}

function loadKnownHosts() {
  if (!fs.existsSync(KNOWN_HOSTS_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(KNOWN_HOSTS_PATH, 'utf8')) || {};
  } catch (err) {
    console.error(`known_hosts parse failed: ${err.message} — starting fresh`);
    return {};
  }
}

function saveKnownHosts(map) {
  try {
    fs.writeFileSync(KNOWN_HOSTS_PATH, JSON.stringify(map, null, 2), { mode: 0o600 });
  } catch (err) {
    console.error(`known_hosts save failed: ${err.message}`);
  }
}

function buildHostVerifier(host, port) {
  if (config.hostKeyPolicy === 'off') return () => true;
  const key = `${host}:${port}`;
  return (hashedKey) => {
    const map = loadKnownHosts();
    const entry = map[key];
    if (entry) {
      if (entry.fingerprint === hashedKey) {
        entry.lastSeen = new Date().toISOString();
        map[key] = entry;
        saveKnownHosts(map);
        return true;
      }
      logEvent('tofu.mismatch', `${key} known=${entry.fingerprint.slice(0, 16)}... got=${hashedKey.slice(0, 16)}...`);
      return false;
    }
    if (config.hostKeyPolicy === 'strict') {
      logEvent('tofu.rejected', `${key} unknown fingerprint (strict)`);
      return false;
    }
    const now = new Date().toISOString();
    map[key] = { fingerprint: hashedKey, firstSeen: now, lastSeen: now };
    saveKnownHosts(map);
    logEvent('tofu.first_seen', `${key} ${hashedKey.slice(0, 16)}...`);
    return true;
  };
}

function isAllowedHost(host) {
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1') return true;
  const ip = ipToInt(host);
  if (ip === null) return false;
  return allowedRanges.some((r) => ip >= r.network && ip <= r.broadcast);
}

function sendJson(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

function handleConnection(ws) {
  let authed = false;
  let ssh = null;
  let stream = null;
  const pending = [];
  let failedAttempts = 0;

  const closeSsh = () => {
    if (stream) {
      try { stream.end(); } catch (_) { /* ignore */ }
      stream = null;
    }
    if (ssh) {
      try { ssh.end(); } catch (_) { /* ignore */ }
      ssh = null;
    }
  };

  const processConnect = (msg) => {
    if (ssh) return;
    if (!msg.host || !msg.username) {
      sendJson(ws, { type: 'error', message: 'host and username required' });
      return;
    }
    if (!isAllowedHost(msg.host)) {
      sendJson(ws, { type: 'error', message: `host ${msg.host} is not inside allowedLanCidr` });
      return;
    }
    const cfg = {
      host: msg.host,
      port: Number(msg.port) || 22,
      username: msg.username,
      readyTimeout: READY_TIMEOUT_MS,
      keepaliveInterval: KEEPALIVE_MS,
    };
    if (msg.privateKey) {
      cfg.privateKey = msg.privateKey;
      if (msg.passphrase || msg.password) cfg.passphrase = msg.passphrase || msg.password;
    } else {
      cfg.password = msg.password || '';
    }
    cfg.hostHash = 'sha256';
    cfg.hostVerifier = buildHostVerifier(cfg.host, cfg.port);

    ssh = new Client();
    let attemptSucceeded = false;
    ssh.on('ready', () => {
      attemptSucceeded = true;
      failedAttempts = 0;
      logEvent('ssh.connected', `${cfg.host}:${cfg.port} as ${cfg.username}`);
      sendJson(ws, { type: 'status', message: 'connected' });
      ssh.shell({ term: DEFAULT_TERM, cols: DEFAULT_COLS, rows: DEFAULT_ROWS }, (err, s) => {
        if (err) {
          sendJson(ws, { type: 'error', message: err.message });
          closeSsh();
          return;
        }
        stream = s;
        stream.on('data', (d) => sendJson(ws, { type: 'data', data: d.toString('utf8') }));
        stream.stderr.on('data', (d) => sendJson(ws, { type: 'data', data: d.toString('utf8') }));
        stream.on('close', () => {
          sendJson(ws, { type: 'status', message: 'closed' });
          closeSsh();
        });
      });
    });
    ssh.on('error', (err) => {
      if (!attemptSucceeded) {
        failedAttempts++;
        logEvent('ssh.failed', `${cfg.host}:${cfg.port} ${err.message} (${failedAttempts}/${config.maxConnectAttempts})`);
        if (failedAttempts >= config.maxConnectAttempts) {
          sendJson(ws, { type: 'error', message: 'too many failed attempts, reconnect to retry' });
          ws.close(1011, 'too many failed attempts');
          return;
        }
      }
      sendJson(ws, { type: 'error', message: err.message });
    });
    ssh.on('close', () => {
      sendJson(ws, { type: 'status', message: 'disconnected' });
      closeSsh();
    });
    try {
      ssh.connect(cfg);
    } catch (err) {
      sendJson(ws, { type: 'error', message: err.message });
      closeSsh();
    }
  };

  const processMessage = (msg) => {
    if (msg.type === 'hello') {
      if (msg.token !== config.agentToken) {
        sendJson(ws, { type: 'error', message: 'invalid token' });
        ws.close(1008, 'Unauthorized');
        return;
      }
      authed = true;
      sendJson(ws, { type: 'status', message: 'ready', agentVersion: AGENT_VERSION });
      while (pending.length) processMessage(pending.shift());
      return;
    }

    if (!authed) {
      if (pending.length >= PENDING_CAP) {
        sendJson(ws, { type: 'error', message: 'auth required' });
        ws.close(1008, 'Unauthorized');
        return;
      }
      pending.push(msg);
      return;
    }

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong' });
      return;
    }
    if (msg.type === 'connect') {
      processConnect(msg);
      return;
    }
    if (msg.type === 'input' && stream) {
      stream.write(msg.data);
      return;
    }
    if (msg.type === 'resize' && stream) {
      stream.setWindow(msg.rows, msg.cols, 0, 0);
      return;
    }
    if (msg.type === 'disconnect') {
      closeSsh();
    }
  };

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
    processMessage(msg);
  });

  ws.on('close', closeSsh);
}

const wss = new WebSocketServer({ host: BIND_HOST, port: config.port });
wss.on('connection', handleConnection);

wss.on('listening', () => {
  console.log(`webterm agent listening on ws://${BIND_HOST}:${config.port}`);
  console.log(`allowed LAN CIDRs: ${config.allowedLanCidr.join(', ')}`);
  console.log(`agent version: ${AGENT_VERSION}`);
});

wss.on('error', (err) => {
  console.error('agent error:', err.message);
  process.exit(1);
});

const shutdown = (signal) => {
  console.log(`\nreceived ${signal}, shutting down`);
  wss.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));