'use strict';

const express = require('express');
const speakeasy = require('speakeasy');
const { findUserByUsername, touchUserLogin, recordAuthAttempt } = require('../db');
const { verifyPassword, signJwt } = require('../auth');
const { COOKIE_NAME, userFromRequest } = require('../middleware/auth');

const router = express.Router();

const COOKIE_MAX_AGE_MS = 8 * 60 * 60 * 1000;
const IS_PROD = process.env.NODE_ENV === 'production';
const TOTP_WINDOW = 1;

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: IS_PROD,
    maxAge: COOKIE_MAX_AGE_MS,
    path: '/',
  });
}

router.post('/login', (req, res) => {
  const ip = req.ip;
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const totp = String(req.body.totp || '').trim();
  const user = findUserByUsername(username);

  let ok = false;
  let reason = 'invalid_credentials';
  if (user && verifyPassword(password, user.password_hash)) {
    if (user.totp_secret) {
      const valid = totp && speakeasy.totp.verify({
        secret: user.totp_secret,
        encoding: 'base32',
        token: totp,
        window: TOTP_WINDOW,
      });
      if (!valid) reason = 'invalid_totp';
      else ok = true;
    } else {
      ok = true;
    }
  }

  recordAuthAttempt(username, ip, ok, ok ? null : reason);
  if (!ok) return res.status(401).json({ error: reason });

  touchUserLogin(user.id);
  const token = signJwt({ uid: user.id, username: user.username });
  setAuthCookie(res, token);
  res.json({ ok: true, username: user.username });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = userFromRequest(req);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  res.json({ uid: user.uid, username: user.username });
});

module.exports = router;