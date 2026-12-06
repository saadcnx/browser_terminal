'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { Client } = require('ssh2');

const PORT = Number(process.env.PORT) || 3000;
const AUTH_TOKEN = process.env.AUTH_TOKEN || 'change-me-please';

const DEFAULT_TERM = 'xterm-256color';
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const READY_TIMEOUT_MS = 20000;
const KEEPALIVE_MS = 10000;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function sendJson(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.searchParams.get('token') !== AUTH_TOKEN) {
    ws.close(1008, 'Unauthorized');
    return;
  }

  let ssh = null;
  let stream = null;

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

      ssh = new Client();

      ssh.on('ready', () => {
        sendJson(ws, { type: 'status', message: 'connected' });
        ssh.shell({ term: DEFAULT_TERM, cols: DEFAULT_COLS, rows: DEFAULT_ROWS }, (err, s) => {
          if (err) {
            sendJson(ws, { type: 'error', message: err.message });
            closeSsh();
            return;
          }
          stream = s;
          stream.on('data', (data) => sendJson(ws, { type: 'data', data: data.toString('utf8') }));
          stream.stderr.on('data', (data) => sendJson(ws, { type: 'data', data: data.toString('utf8') }));
          stream.on('close', () => {
            sendJson(ws, { type: 'status', message: 'closed' });
            closeSsh();
          });
        });
      });

      ssh.on('error', (err) => sendJson(ws, { type: 'error', message: err.message }));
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
    } else if (msg.type === 'input' && stream) {
      stream.write(msg.data);
    } else if (msg.type === 'resize' && stream) {
      stream.setWindow(msg.rows, msg.cols, 0, 0);
    } else if (msg.type === 'disconnect') {
      closeSsh();
    }
  });

  ws.on('close', () => closeSsh());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`web-terminal (phase 1) -> http://0.0.0.0:${PORT}`);
  console.log(`AUTH_TOKEN=${AUTH_TOKEN}`);
});