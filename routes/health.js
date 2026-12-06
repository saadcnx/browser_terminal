'use strict';

const net = require('net');
const express = require('express');

const router = express.Router();

const PING_TIMEOUT_MS = 3000;

function tcpPing(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok, error) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch (_) { /* ignore */ }
      resolve({ ok, error: error || null });
    };
    socket.setTimeout(PING_TIMEOUT_MS);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'timeout'));
    socket.once('error', (err) => finish(false, err.code || err.message));
    try {
      socket.connect(port, host);
    } catch (err) {
      finish(false, err.message);
    }
  });
}

router.get('/', (req, res) => {
  const count = typeof req.app.locals.sessionCount === 'function' ? req.app.locals.sessionCount() : 0;
  res.json({
    status: 'ok',
    sessions: count,
    uptime_s: Math.floor(process.uptime()),
  });
});

router.get('/ping', async (req, res) => {
  const host = String(req.query.host || '').trim();
  const port = Number(req.query.port) || 22;
  if (!host) return res.status(400).json({ error: 'host required' });
  const result = await tcpPing(host, port);
  res.status(result.ok ? 200 : 502).json(result);
});

module.exports = router;