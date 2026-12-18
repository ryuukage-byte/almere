/**
 * Almere & Co — Secure Password Hashing & Signed HttpOnly Cookie Auth
 * Zero external auth dependencies (uses Node.js built-in crypto.scryptSync & HMAC-SHA256).
 */

const crypto = require('crypto');
const db = require('../db/index.js');
const { ensureAuthSchema } = require('./subscriptions.js');

const COOKIE_NAME = 'almere_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days

function getAuthSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET;
  }
  const seed = process.env.DATABASE_URL || 'almere-co-local-dev-secret-change-in-prod';
  return crypto.createHash('sha256').update(`almere_v3_auth::${seed}`).digest('hex');
}

const DEFAULT_ADMIN_EMAILS = ['masrepa4@gmail.com'];

function isAdminEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const envList = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  return DEFAULT_ADMIN_EMAILS.includes(clean) || envList.includes(clean);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derivedBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, keyBuf);
}

function signToken(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!decoded || !decoded.uid || !decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const map = {};
  header.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx < 0) return;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  });
  return map;
}

function isSecureRequest(req) {
  const proto = req?.headers?.['x-forwarded-proto'] || '';
  return proto.includes('https') || process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

function setSessionCookie(res, user, req) {
  const token = signToken({
    uid: user.id,
    email: user.email,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC
  });
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, req) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

async function registerUser({ email, password, name }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim().slice(0, 100);
  const rawPass = String(password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Format email tidak valid.');
  }
  if (rawPass.length < 6) {
    throw new Error('Password minimal 6 karakter.');
  }

  await ensureAuthSchema();

  const existing = await db.query('SELECT id FROM users WHERE LOWER(email) = $1', [cleanEmail]);
  if (existing.rows.length > 0) {
    throw new Error('Email sudah terdaftar. Silakan masuk (Sign In).');
  }

  const role = isAdminEmail(cleanEmail) ? 'admin' : 'member';
  const passwordHash = hashPassword(rawPass);

  const inserted = await db.query(
    `INSERT INTO users (email, name, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, email, name, role, created_at`,
    [cleanEmail, cleanName || cleanEmail.split('@')[0], passwordHash, role]
  );

  return inserted.rows[0];
}

async function loginUser({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPass = String(password || '');

  if (!cleanEmail || !rawPass) {
    throw new Error('Email dan password wajib diisi.');
  }

  await ensureAuthSchema();

  const res = await db.query(
    'SELECT id, email, name, password_hash, role, created_at FROM users WHERE LOWER(email) = $1',
    [cleanEmail]
  );
  const user = res.rows[0];
  if (!user || !verifyPassword(rawPass, user.password_hash)) {
    throw new Error('Email atau password salah.');
  }

  // Auto-promote if added to ADMIN_EMAILS later
  if (isAdminEmail(cleanEmail) && user.role !== 'admin') {
    await db.query("UPDATE users SET role = 'admin', updated_at = NOW() WHERE id = $1", [user.id]);
    user.role = 'admin';
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    created_at: user.created_at
  };
}

async function getSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  const decoded = verifyToken(token);
  if (!decoded) return null;

  try {
    await ensureAuthSchema();
    const res = await db.query(
      'SELECT id, email, name, role, created_at FROM users WHERE id = $1',
      [decoded.uid]
    );
    return res.rows[0] || null;
  } catch (err) {
    console.warn('[Auth] Session DB lookup failed:', err.message);
    return null;
  }
}

module.exports = {
  registerUser,
  loginUser,
  getSessionUser,
  setSessionCookie,
  clearSessionCookie
};
