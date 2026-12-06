'use strict';

(function () {
  const tabs = new Map();
  let activeId = null;
  let nextId = 1;

  function el(id) { return document.getElementById(id); }

  function proto() {
    return location.protocol === 'https:' ? 'wss' : 'ws';
  }

  function setStatus(id, text) {
    const t = tabs.get(id);
    if (!t) return;
    t.status = text;
    const badge = t.tabEl.querySelector('.tab-status');
    if (badge) badge.textContent = text;
    if (id === activeId) {
      const global = el('globalStatus');
      if (global) global.textContent = text;
    }
  }

  function activate(id) {
    if (!tabs.has(id)) return;
    activeId = id;
    for (const [tid, t] of tabs) {
      t.pane.classList.toggle('active', tid === id);
      t.tabEl.classList.toggle('active', tid === id);
    }
    const t = tabs.get(id);
    if (t) {
      try { t.fit.fit(); } catch (_) { /* ignore */ }
      t.term.focus();
    }
    const global = el('globalStatus');
    if (global) global.textContent = t ? t.status : 'idle';
  }

  function close(id) {
    const t = tabs.get(id);
    if (!t) return;
    if (t.ws && t.ws.readyState === WebSocket.OPEN) {
      try { t.ws.send(JSON.stringify({ type: 'disconnect' })); } catch (_) { /* ignore */ }
      t.ws.close();
    }
    t.ws = null;
    try { t.term.dispose(); } catch (_) { /* ignore */ }
    t.tabEl.remove();
    t.pane.remove();
    tabs.delete(id);
    if (activeId === id) {
      const next = tabs.keys().next().value;
      if (next) activate(next);
      else activeId = null;
    }
  }

  function wireWs(t, ws) {
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.type === 'data') {
        t.term.write(msg.data);
      } else if (msg.type === 'status') {
        setStatus(t.id, msg.message);
        if (msg.message === 'closed' || msg.message === 'disconnected') {
          t.term.write('\r\n[connection closed]\r\n');
        }
      } else if (msg.type === 'error') {
        setStatus(t.id, 'error: ' + msg.message);
        t.term.write(`\r\n[error] ${msg.message}\r\n`);
      }
    });
    ws.addEventListener('close', () => {
      t.ws = null;
      setStatus(t.id, 'closed');
    });
    ws.addEventListener('error', () => setStatus(t.id, 'ws error'));
  }

  async function connect(t, params) {
    const ip = params.host;
    const useLocal = ip && window.TermAgent.isPrivateIp(ip);

    if (useLocal) {
      if (!window.TermAgent.state.online) {
        const ok = await window.TermAgent.ping();
        if (!ok) {
          t.term.clear();
          setStatus(t.id, 'agent offline');
          t.term.write('\r\n[Local agent offline — start agent on your PC]\r\n');
          return;
        }
      }
      let creds;
      if (params.hostId) {
        try {
          creds = await window.TermApi.getCreds(params.hostId);
        } catch (err) {
          setStatus(t.id, 'error');
          t.term.write(`\r\n[error] ${err.message}\r\n`);
          return;
        }
      } else {
        creds = {
          host: params.host,
          port: params.port || 22,
          username: params.username,
          password: params.password,
          privateKey: params.privateKey,
          passphrase: params.passphrase,
        };
      }
      const token = window.TermAgent.ensureToken();
      if (!token) {
        setStatus(t.id, 'no agent token');
        return;
      }
      const ws = new WebSocket(window.TermAgent.AGENT_URL);
      t.ws = ws;
      t.term.clear();
      setStatus(t.id, 'connecting (local)...');
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ type: 'hello', token }));
        ws.send(JSON.stringify({ type: 'connect', ...creds }));
      });
      wireWs(t, ws);
      return;
    }

    const ws = new WebSocket(`${proto()}://${location.host}/ws`);
    t.ws = ws;
    t.term.clear();
    setStatus(t.id, 'connecting (cloud)...');
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'connect', ...params }));
    });
    wireWs(t, ws);
  }

  function open(params, label) {
    const id = nextId++;
    const name = label || params.name || params.host || 'session';

    const tabEl = document.createElement('div');
    tabEl.className = 'tab';
    tabEl.dataset.id = id;

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = name;

    const status = document.createElement('span');
    status.className = 'tab-status';
    status.textContent = 'idle';

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Close';
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      close(id);
    });

    tabEl.append(title, status, closeBtn);
    tabEl.addEventListener('click', () => activate(id));

    const pane = document.createElement('div');
    pane.className = 'term-pane';
    pane.dataset.id = id;
    el('termArea').appendChild(pane);

    const term = new Terminal({
      cursorBlink: true,
      fontSize: Number(window.TermStorage.local.get('term.fontSize')) || 14,
      scrollback: 5000,
      theme: { background: '#000000' },
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(pane);
    try { fit.fit(); } catch (_) { /* ignore */ }

    const t = { id, name, params, tabEl, pane, term, fit, ws: null, status: 'idle' };

    term.onData((data) => {
      if (t.ws && t.ws.readyState === WebSocket.OPEN) {
        t.ws.send(JSON.stringify({ type: 'input', data }));
      }
    });
    term.onResize(({ cols, rows }) => {
      if (t.ws && t.ws.readyState === WebSocket.OPEN) {
        t.ws.send(JSON.stringify({ type: 'resize', cols, rows }));
      }
    });

    status.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      if (t.ws) return;
      if (t.status === 'closed' || t.status.startsWith('error')) {
        connect(t, t.params);
      }
    });

    new ResizeObserver(() => {
      if (t.id === activeId) {
        try { fit.fit(); } catch (_) { /* ignore */ }
      }
    }).observe(pane);

    tabs.set(id, t);
    el('tabBar').appendChild(tabEl);
    activate(id);
    connect(t, params);
    return id;
  }

  function setFontSize(size) {
    for (const t of tabs.values()) {
      t.term.options.fontSize = size;
      try { t.fit.fit(); } catch (_) { /* ignore */ }
    }
    window.TermStorage.local.set('term.fontSize', String(size));
  }

  function adjustFont(delta) {
    const t = tabs.get(activeId);
    const current = t ? t.term.options.fontSize : (Number(window.TermStorage.local.get('term.fontSize')) || 14);
    const next = Math.max(8, Math.min(32, current + delta));
    setFontSize(next);
  }

  function count() {
    return tabs.size;
  }

  function getAll() {
    return Array.from(tabs.values());
  }

  window.TermTabs = { open, close, activate, setFontSize, adjustFont, count, getAll };
})();