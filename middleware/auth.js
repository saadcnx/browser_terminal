'use strict';

const { verifyJwt } = require('../auth');

const COOKIE_NAME = 'wt_token';

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(v); }
    catch (_) { out[k] = v; }
  }
  return out;
}

function userFromRequest(req) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const raw = cookies[COOKIE_NAME];
  if (!raw) return null;
  return verifyJwt(raw);
}

function requireAuth(req, res, next) {
  const user = userFromRequest(req);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  req.user = user;
  next();
}

module.exports = { COOKIE_NAME, parseCookies, userFromRequest, requireAuth };