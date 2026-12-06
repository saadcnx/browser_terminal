'use strict';

(function () {
  let initialized = false;

  function ensureToken() {
    let token = window.TermApi.getToken();
    if (!token) {
      token = prompt('Auth token (required to connect):');
      if (!token) return false;
      window.TermApi.setToken(token);
    }
    return true;
  }

  function init() {
    if (initialized) return;
    initialized = true;

    window.TermHosts.init({
      onConnect: (host) => {
        if (!ensureToken()) return;
        window.TermTabs.open({ hostId: host.id, name: host.name }, host.name);
      },
    });

    document.getElementById('adhocForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!ensureToken()) return;
      const host = document.getElementById('aHost').value.trim();
      const port = Number(document.getElementById('aPort').value) || 22;
      const user = document.getElementById('aUser').value.trim();
      const pass = document.getElementById('aPass').value;
      if (!host || !user) return;
      window.TermTabs.open({ host, port, username: user, password: pass }, `${user}@${host}`);
    });

    document.getElementById('fontUp').addEventListener('click', () => window.TermTabs.adjustFont(1));
    document.getElementById('fontDown').addEventListener('click', () => window.TermTabs.adjustFont(-1));
    document.getElementById('fontReset').addEventListener('click', () => window.TermTabs.setFontSize(14));

    document.getElementById('setTokenBtn').addEventListener('click', () => {
      const token = prompt('Set auth token:', window.TermApi.getToken() || '');
      if (token) window.TermApi.setToken(token);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();