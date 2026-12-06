'use strict';

(function () {
  const state = { hosts: [], selectedId: null, onConnect: null };

  function el(id) { return document.getElementById(id); }

  function render() {
    const list = el('hostList');
    list.innerHTML = '';
    if (!state.hosts.length) {
      const empty = document.createElement('div');
      empty.className = 'host-empty';
      empty.textContent = 'No saved hosts yet.';
      list.appendChild(empty);
      return;
    }
    for (const host of state.hosts) {
      const item = document.createElement('div');
      item.className = 'host-item' + (host.id === state.selectedId ? ' selected' : '');
      item.dataset.id = host.id;

      const ping = document.createElement('span');
      ping.className = 'host-ping';
      ping.textContent = '…';
      ping.title = 'Test reachability';
      ping.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        ping.textContent = '…';
        ping.className = 'host-ping';
        try {
          const r = await window.TermApi.ping(host.host, host.port);
          ping.textContent = r.ok ? '●' : '×';
          ping.className = 'host-ping ' + (r.ok ? 'ok' : 'bad');
          ping.title = r.ok ? 'reachable' : (r.error || 'unreachable');
        } catch (err) {
          ping.textContent = '×';
          ping.className = 'host-ping bad';
          ping.title = err.message;
        }
      });

      const row1 = document.createElement('div');
      row1.className = 'host-row';
      const name = document.createElement('span');
      name.className = 'host-name';
      name.textContent = host.name;

      const actions = document.createElement('span');
      actions.className = 'host-actions';

      const connectBtn = document.createElement('button');
      connectBtn.textContent = '▶';
      connectBtn.title = 'Connect';
      connectBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (state.onConnect) state.onConnect(host);
      });

      const editBtn = document.createElement('button');
      editBtn.textContent = '✎';
      editBtn.title = 'Edit';
      editBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openEditor(host);
      });

      const delBtn = document.createElement('button');
      delBtn.textContent = '🗑';
      delBtn.title = 'Delete';
      delBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (!confirm(`Delete host "${host.name}"?`)) return;
        try {
          await window.TermApi.deleteHost(host.id);
          await refresh();
        } catch (err) {
          alert('Delete failed: ' + err.message);
        }
      });

      const badge = document.createElement('span');
      const isLan = window.TermAgent.isPrivateIp(host.host);
      badge.className = 'host-badge ' + (isLan ? 'lan' : 'cloud');
      badge.textContent = isLan ? 'LAN' : 'WAN';
      badge.title = isLan ? 'Private IP — routed via local agent' : 'Public IP — routed via cloud';

      actions.append(connectBtn, editBtn, delBtn);
      row1.append(name, badge, actions);

      const row2 = document.createElement('div');
      row2.className = 'host-row';
      const sub = document.createElement('span');
      sub.className = 'host-sub';
      sub.textContent = `${host.username}@${host.host}:${host.port}`;
      row2.appendChild(sub);

      item.append(ping, row1, row2);
      item.addEventListener('click', () => {
        state.selectedId = host.id;
        render();
      });
      list.appendChild(item);
    }
  }

  async function refresh() {
    try {
      state.hosts = await window.TermApi.listHosts();
      render();
    } catch (err) {
      console.error('list hosts failed', err);
    }
  }

  function syncAuthFields() {
    const mode = el('fAuth').value;
    el('secretLabel').textContent = mode === 'key' ? 'Private key (PEM)' : 'Password';
    el('passphraseWrap').classList.toggle('hidden', mode !== 'key');
    el('keyFileWrap').classList.toggle('hidden', mode !== 'key');
  }

  function openEditor(host) {
    const form = el('hostForm');
    form.dataset.id = host ? host.id : '';
    el('hostFormTitle').textContent = host ? 'Edit host' : 'New host';
    el('fName').value = host ? host.name : '';
    el('fHost').value = host ? host.host : '';
    el('fPort').value = host ? host.port : 22;
    el('fUser').value = host ? host.username : 'root';
    el('fAuth').value = host ? host.auth_type : 'password';
    el('fSecret').value = '';
    el('fSecret').placeholder = host && host.has_secret ? 'leave blank to keep existing' : '';
    el('fPassphrase').value = '';
    syncAuthFields();
    el('editor').classList.remove('hidden');
    el('fName').focus();
  }

  function closeEditor() {
    el('editor').classList.add('hidden');
    el('hostForm').reset();
    el('hostForm').dataset.id = '';
    el('fKeyFile').value = '';
  }

  async function submitEditor(ev) {
    ev.preventDefault();
    const form = el('hostForm');
    const id = form.dataset.id;
    const payload = {
      name: el('fName').value.trim(),
      host: el('fHost').value.trim(),
      port: Number(el('fPort').value) || 22,
      username: el('fUser').value.trim(),
      auth_type: el('fAuth').value,
    };
    const secret = el('fSecret').value;
    if (secret) payload.secret = secret;
    if (payload.auth_type === 'key') {
      const pass = el('fPassphrase').value;
      if (pass) payload.passphrase = pass;
    }
    try {
      if (id) {
        await window.TermApi.updateHost(id, payload);
      } else {
        if (!secret) throw new Error('secret required for new host');
        await window.TermApi.createHost(payload);
      }
      closeEditor();
      await refresh();
    } catch (err) {
      alert('Save failed: ' + err.message);
    }
  }

  function init(options) {
    state.onConnect = options && options.onConnect;
    el('addHostBtn').addEventListener('click', () => openEditor(null));
    el('hostForm').addEventListener('submit', submitEditor);
    el('fAuth').addEventListener('change', syncAuthFields);
    el('cancelHostBtn').addEventListener('click', closeEditor);
    el('fKeyFile').addEventListener('change', (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        el('fSecret').value = e.target.result;
      };
      reader.readAsText(file);
    });
    refresh();
    return { refresh };
  }

  window.TermHosts = { init, refresh };
})();