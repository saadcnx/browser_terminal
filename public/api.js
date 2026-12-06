'use strict';

(function () {
  const TOKEN_KEY = 'term.token';

  function getToken() {
    return window.TermStorage.session.get(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) window.TermStorage.session.set(TOKEN_KEY, token);
    else window.TermStorage.session.remove(TOKEN_KEY);
  }

  async function request(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        const j = await res.json();
        if (j.error) msg = j.error;
      } catch (_) { /* ignore */ }
      throw new Error(msg);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  window.TermApi = {
    getToken,
    setToken,
    listHosts: () => request('GET', '/api/hosts'),
    getHost: (id) => request('GET', `/api/hosts/${id}`),
    createHost: (data) => request('POST', '/api/hosts', data),
    updateHost: (id, data) => request('PUT', `/api/hosts/${id}`, data),
    deleteHost: (id) => request('DELETE', `/api/hosts/${id}`),
    ping: (host, port) => request(
      'GET',
      `/api/health/ping?host=${encodeURIComponent(host)}&port=${encodeURIComponent(port || 22)}`
    ),
  };
})();