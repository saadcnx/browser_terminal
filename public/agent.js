'use strict';

(function () {
  const STORAGE_KEY = 'term.agentToken';
  const AGENT_URL = 'ws://127.0.0.1:9000';
  const PING_INTERVAL_MS = 30000;
  const PING_TIMEOUT_MS = 3000;

  const state = { online: false, checked: false, version: null, listeners: [] };

  function getToken() {
    return window.TermStorage.local.get(STORAGE_KEY) || '';
  }

  function setToken(token) {
    if (token) window.TermStorage.local.set(STORAGE_KEY, token);
    else window.TermStorage.local.remove(STORAGE_KEY);
  }

  function ensureToken() {
    let t = getToken();
    if (!t) {
      t = (prompt('Local agent token (config.json agentToken):') || '').trim();
      if (t) setToken(t);
    }
    return t;
  }

  function notify() {
    for (const fn of state.listeners) {
      try { fn(state); } catch (_) { /* ignore */ }
    }
  }

  function onStatus(fn) {
    state.listeners.push(fn);
    fn(state);
    return () => {
      const i = state.listeners.indexOf(fn);
      if (i >= 0) state.listeners.splice(i, 1);
    };
  }

  function ping() {
    return new Promise((resolve) => {
      const token = getToken();
      if (!token) {
        state.online = false;
        state.checked = true;
        state.version = null;
        notify();
        resolve(false);
        return;
      }
      let ws = null;
      let done = false;
      const finish = (ok, version) => {
        if (done) return;
        done = true;
        try { if (ws) ws.close(); } catch (_) { /* ignore */ }
        state.online = ok;
        state.version = version || null;
        state.checked = true;
        notify();
        resolve(ok);
      };
      try { ws = new WebSocket(AGENT_URL); }
      catch (_) { finish(false); return; }
      const timer = setTimeout(() => finish(false), PING_TIMEOUT_MS);
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ type: 'hello', token }));
      });
      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }
        if (msg.type === 'status' && msg.message === 'ready') {
          clearTimeout(timer);
          finish(true, msg.agentVersion);
        } else if (msg.type === 'error') {
          clearTimeout(timer);
          finish(false);
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        finish(false);
      });
    });
  }

  let interval = null;

  function start() {
    if (interval) return;
    ping();
    interval = setInterval(ping, PING_INTERVAL_MS);
  }

  function stop() {
    if (interval) {
      clearInterval(interval);
      interval = null;
    }
  }

  function isPrivateIp(ip) {
    if (!ip || typeof ip !== 'string') return false;
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return false;
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 127) return true;
    return false;
  }

  window.TermAgent = {
    AGENT_URL,
    getToken,
    setToken,
    ensureToken,
    onStatus,
    start,
    stop,
    ping,
    isPrivateIp,
    state,
  };
})();