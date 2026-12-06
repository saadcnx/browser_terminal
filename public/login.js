'use strict';

(function () {
  const form = document.getElementById('loginForm');
  const errorEl = document.getElementById('error');
  const totpWrap = document.getElementById('totpWrap');
  const totpInput = document.getElementById('totp');

  async function submit(ev) {
    ev.preventDefault();
    errorEl.textContent = '';
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    const totp = totpInput ? totpInput.value.trim() : '';
    try {
      const res = await window.TermApi.login(username, password, totp);
      if (res && res.ok) location.href = '/';
    } catch (err) {
      if (err.message === 'invalid_totp') {
        totpWrap.classList.remove('hidden');
        totpInput.focus();
        errorEl.textContent = 'Invalid TOTP code';
      } else if (err.message === 'invalid_credentials') {
        totpWrap.classList.add('hidden');
        errorEl.textContent = 'Invalid username or password';
      } else if (err.message === 'too_many_attempts') {
        errorEl.textContent = 'Too many attempts, try again in a minute';
      } else {
        errorEl.textContent = err.message;
      }
    }
  }

  form.addEventListener('submit', submit);

  window.TermApi.me()
    .then((u) => { if (u) location.href = '/'; })
    .catch(() => { /* not logged in, stay */ });
})();