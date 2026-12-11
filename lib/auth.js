// Signed-cookie sessions — replaces express-session.
//
// The local version kept sessions in server memory (express-session
// MemoryStore). That does not work on Vercel: serverless functions are
// stateless, so a session stored in one invocation would not exist in
// the next. Instead the login cookie carries only the user id + expiry,
// signed with HMAC-SHA256 using SESSION_SECRET, and every request loads
// the fresh user row from PostgreSQL. That also means a role change,
// branch change or deleted account takes effect on the next request,
// not only after the session expires.
//
// Security: 10-minute idle timeout for the whole system. The
// session cookie expires 10 minutes after the last activity, and
// every authenticated request slides that expiry forward another
// 10 minutes (see requireAuth). So a user who keeps using the
// website stays logged in, but a user who does not use it for
// 10 minutes is automatically logged out — enforced here on the
// server, not only by the browser timer in public/js/main.js.
const { createHmac, timingSafeEqual } = require('crypto');
const { queryOne } = require('./db');

const SESSION_COOKIE = 'portal_session';
const SESSION_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes idle

function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET is not set');
  }
  return 'dev-only-change-me';
}

function sign(payload) {
  return createHmac('sha256', getSecret()).update(payload).digest('hex');
}

function createSessionValue(userId) {
  const payload = Buffer.from(
    JSON.stringify({ id: userId, exp: Date.now() + SESSION_MAX_AGE_MS }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function verifySessionValue(value) {
  if (!value) return null;
  const [payload, sig] = value.split('.');
  if (!payload || !sig) return null;
  try {
    const expected = sign(payload);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.id || Date.now() > data.exp) return null;
    return data.id;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) out[k] = decodeURIComponent(v.join('='));
  }
  return out;
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  };
}

function setSessionCookie(res, userId) {
  res.cookie(SESSION_COOKIE, createSessionValue(userId), cookieOptions());
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Load the logged-in user from the cookie, or null. Never includes the password hash. */
async function getSessionUser(req) {
  const userId = verifySessionValue(parseCookies(req)[SESSION_COOKIE]);
  if (!userId) return null;
  const user = await queryOne(
    `SELECT id, username, role, fullname, email, branch_code, branch_name, district, assigned_branches, wms_id
     FROM users WHERE id = $1`,
    [userId],
  );
  return user || null;
}

async function requireAuth(req, res, next) {
  try {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    req.user = user;
    // Activity: slide the 10-minute idle expiry forward. If no
    // authenticated request (or keepalive ping from an active
    // browser tab) arrives for 10 minutes, the cookie expires and
    // the next request is rejected as logged out.
    setSessionCookie(res, user.id);
    // Keep the old session field names the routes used, so the route
    // code reads the same as the local version.
    req.session = {
      userId: user.id,
      userRole: user.role,
      username: user.username,
      branchCode: user.branch_code,
      branchName: user.branch_name,
    };
    next();
  } catch (err) {
    console.error('requireAuth error:', err);
    res.status(500).json({ error: 'Session check failed' });
  }
}

async function requireAdmin(req, res, next) {
  // requireAuth already ran first when both are used; reuse req.user if set.
  if (!req.user) return requireAuth(req, res, () => requireAdmin(req, res, next));
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

module.exports = {
  SESSION_COOKIE,
  SESSION_MAX_AGE_MS,
  setSessionCookie,
  clearSessionCookie,
  getSessionUser,
  requireAuth,
  requireAdmin,
};
