'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET env var is required');
}

const JWT_TTL = '8h';
const JWT_ALGO = 'HS256';
const BCRYPT_ROUNDS = 12;

function hashPassword(plain) {
  return bcrypt.hashSync(plain, BCRYPT_ROUNDS);
}

function verifyPassword(plain, hash) {
  try { return bcrypt.compareSync(plain, hash); }
  catch (_) { return false; }
}

function signJwt(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_TTL, algorithm: JWT_ALGO });
}

function verifyJwt(token) {
  try { return jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALGO] }); }
  catch (_) { return null; }
}

module.exports = { hashPassword, verifyPassword, signJwt, verifyJwt };