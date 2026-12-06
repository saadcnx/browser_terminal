'use strict';

const { WebSocketServer } = require('ws');
const { Client } = require('ssh2');
const { resolveCredentials } = require('../db');

const AUTH_TOKEN = process.env.AUTH_TOKEN || 'change-me-please';
const DEFAULT_TERM = 'xterm-256color';
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const READY_TIMEOUT_MS = 20000;
const KEEPALIVE_MS = 10000;

const sessions = new Map();
let nextSessionId = 1;

function buildConfig(msg) {
  if (msg.hostId) {
    const creds = resolveCredentials(Number(msg.hostId));
    if (!creds) throw new Error('saved host not found or missing secret');
    const cfg = {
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
    return cfg;
  }
  if (!msg.host || !msg.username) throw new Error('host and username required');
  const cfg = {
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
  return cfg;
}

function attach(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.searchParams.get('token') !== AUTH_TOKEN) {
      ws.close(1008, 'Unauthorized');
      return;
    }

    const sessionId = nextSessionId++;
    sessions.set(sessionId, {
      createdAt: Date.now(),
      hostId: null,
      ip: req.socket.remoteAddress,
    });

    let ssh = null;
    let stream = null;

    const sendJson = (payload) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
    };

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

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (_) { return; }

      if (msg.type === 'connect') {
        if (ssh) return;
        let cfg;
        try {
          cfg = buildConfig(msg);
        } catch (err) {
          sendJson({ type: 'error', message: err.message });
          return;
        }
        const meta = sessions.get(sessionId);
        if (meta && msg.hostId) meta.hostId = msg.hostId;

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
      sessions.delete(sessionId);
    });
  });

  return () => sessions.size;
}

module.exports = { attach };