'use strict';

(function () {
  function redirectToLogin() {
    if (location.pathname !== '/login.html') location.href = '/login.html';
  }

  async function request(method, url, body, options) {
    const opts = options || {};
    const res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && !opts.allow401) {
      redirectToLogin();
      throw new Error('unauthorized');
    }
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
    login: (username, password, totp) =>
      request('POST', '/api/auth/login', { username, password, totp }, { allow401: true }),
    logout: () => request('POST', '/api/auth/logout', undefined, { allow401: true }),
    me: () => request('GET', '/api/auth/me', undefined, { allow401: true }),

    listHosts: () => request('GET', '/api/hosts'),
    getHost: (id) => request('GET', `/api/hosts/${id}`),
    getCreds: (id) => request('POST', `/api/hosts/${id}/creds`),
    createHost: (data) => request('POST', '/api/hosts', data),
    updateHost: (id, data) => request('PUT', `/api/hosts/${id}`, data),
    deleteHost: (id) => request('DELETE', `/api/hosts/${id}`),

    ping: (host, port) => request(
      'GET',
      `/api/health/ping?host=${encodeURIComponent(host)}&port=${encodeURIComponent(port || 22)}`
    ),
  };
})();