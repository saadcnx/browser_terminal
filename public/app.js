'use strict';

(function () {
  let initialized = false;

  async function checkAuth() {
    try { return await window.TermApi.me(); }
    catch (_) { return null; }
  }

  async function init() {
    if (initialized) return;
    initialized = true;

    const me = await checkAuth();
    if (!me) { location.href = '/login.html'; return; }

    const userEl = document.getElementById('currentUser');
    if (userEl) userEl.textContent = me.username;

    window.TermHosts.init({
      onConnect: (host) => {
        window.TermTabs.open({ hostId: host.id, name: host.name }, host.name);
      },
    });

    document.getElementById('adhocForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const host = document.getElementById('aHost').value.trim();
      const port = Number(document.getElementById('aPort').value) || 22;
      const username = document.getElementById('aUser').value.trim();
      const password = document.getElementById('aPass').value;
      if (!host || !username) return;
      window.TermTabs.open({ host, port, username, password }, `${username}@${host}`);
    });

    document.getElementById('fontUp').addEventListener('click', () => window.TermTabs.adjustFont(1));
    document.getElementById('fontDown').addEventListener('click', () => window.TermTabs.adjustFont(-1));
    document.getElementById('fontReset').addEventListener('click', () => window.TermTabs.setFontSize(14));

    document.getElementById('logoutBtn').addEventListener('click', async () => {
      try { await window.TermApi.logout(); } catch (_) { /* ignore */ }
      location.href = '/login.html';
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();