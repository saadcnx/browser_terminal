'use strict';

const term = new Terminal({
  cursorBlink: true,
  fontSize: 14,
  scrollback: 5000,
  theme: { background: '#000000' },
});
const fitAddon = new FitAddon.FitAddon();
term.loadAddon(fitAddon);
term.open(document.getElementById('term'));
fitAddon.fit();

const $ = (id) => document.getElementById(id);
let ws = null;

$('authMode').addEventListener('change', (e) => {
  $('keyWrap').classList.toggle('hidden', e.target.value !== 'key');
});

function setStatus(text) {
  $('status').textContent = text;
}

function setConnected(isConnected) {
  $('connectBtn').disabled = isConnected;
  $('disconnectBtn').disabled = !isConnected;
}

function connect() {
  if (ws) return;
  const token = prompt('Auth token:');
  if (!token) return;

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`);

  ws.addEventListener('open', () => {
    setStatus('connecting...');
    setConnected(true);
    term.focus();
    const payload = {
      type: 'connect',
      host: $('host').value.trim(),
      port: Number($('port').value) || 22,
      username: $('user').value.trim(),
      password: $('pass').value,
    };
    if ($('authMode').value === 'key') payload.privateKey = $('privateKey').value;
    ws.send(JSON.stringify(payload));
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (_) { return; }
    if (msg.type === 'data') {
      term.write(msg.data);
    } else if (msg.type === 'status') {
      setStatus(msg.message);
      if (msg.message === 'closed' || msg.message === 'disconnected') {
        term.write('\r\n[connection closed]\r\n');
      }
    } else if (msg.type === 'error') {
      setStatus('error');
      term.write(`\r\n[error] ${msg.message}\r\n`);
    }
  });

  ws.addEventListener('close', () => {
    ws = null;
    setConnected(false);
    setStatus('closed');
  });

  ws.addEventListener('error', () => setStatus('ws error'));
}

function disconnect() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'disconnect' }));
    ws.close();
  }
  ws = null;
  setConnected(false);
  setStatus('idle');
}

term.onData((data) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'input', data }));
  }
});

term.onResize(({ cols, rows }) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'resize', cols, rows }));
  }
});

new ResizeObserver(() => {
  try { fitAddon.fit(); } catch (_) { /* ignore */ }
}).observe($('term'));

$('connectBtn').addEventListener('click', connect);
$('disconnectBtn').addEventListener('click', disconnect);