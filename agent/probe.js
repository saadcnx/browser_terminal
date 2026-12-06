'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const WebSocket = require('ws');

const CONFIG_PATH = path.join(__dirname, 'config.json');
const TIMEOUT_MS = 5000;

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error('config.json not found — copy config.example.json first');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function tcpTest(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok, error) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch (_) { /* ignore */ }
      resolve({ ok, error: error || null });
    };
    socket.setTimeout(TIMEOUT_MS);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'timeout'));
    socket.once('error', (err) => finish(false, err.code || err.message));
    try { socket.connect(port, host); }
    catch (err) { finish(false, err.message); }
  });
}

function wsTest(config) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${config.port}`);
    let done = false;
    const finish = (ok, error, info) => {
      if (done) return;
      done = true;
      try { ws.terminate(); } catch (_) { /* ignore */ }
      resolve({ ok, error: error || null, info: info || null });
    };
    const timer = setTimeout(() => finish(false, 'ws timeout'), TIMEOUT_MS);
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'hello', token: config.agentToken }));
    });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
      if (msg.type === 'status' && msg.message === 'ready') {
        clearTimeout(timer);
        finish(true, null, msg);
      } else if (msg.type === 'error') {
        clearTimeout(timer);
        finish(false, msg.message);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      finish(false, err.message);
    });
  });
}

async function main() {
  const config = loadConfig();
  console.log(`agent config: port=${config.port}, cidrs=${config.allowedLanCidr.join(',')}`);

  console.log('\n[1] local WebSocket ...');
  const ws = await wsTest(config);
  if (ws.ok) console.log(`    OK — agent ready, version=${ws.info.agentVersion}`);
  else console.log(`    FAIL — ${ws.error} (agent running?)`);

  const target = process.argv[2];
  if (!target) {
    console.log('\n[2] skipped — pass a target to test TCP: node probe.js 192.168.1.50:22');
  } else {
    const idx = target.indexOf(':');
    const host = idx >= 0 ? target.slice(0, idx) : target;
    const port = idx >= 0 ? Number(target.slice(idx + 1)) : 22;
    console.log(`\n[2] TCP ${host}:${port} ...`);
    const tcp = await tcpTest(host, port);
    if (tcp.ok) console.log('    OK — port reachable');
    else console.log(`    FAIL — ${tcp.error}`);
    if (!tcp.ok && ws.ok) process.exit(1);
  }

  process.exit(ws.ok ? 0 : 1);
}

main().catch((err) => {
  console.error('probe failed:', err.message);
  process.exit(1);
});