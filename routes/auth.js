const express = require('express');
const bcrypt = require('bcryptjs');
const { query, queryOne, logActivity, assignedBranchCodes } = require('../lib/db');
const { setSessionCookie, clearSessionCookie, requireAuth } = require('../lib/auth');

const router = express.Router();

// Login
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const user = await queryOne('SELECT * FROM users WHERE username = $1', [username]);
    if (!user) return res.json({ success: false, message: 'User not found' });

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.json({ success: false, message: 'Invalid password' });

    setSessionCookie(res, user.id);
    logActivity(user.id, 'LOGIN', 'User logged in', req.ip);
    res.json({ success: true, role: user.role });
  } catch (err) {
    console.error('Login error:', err);
    if (err.message === 'SESSION_SECRET is not set') {
      return res.status(500).json({ success: false, message: 'SESSION_SECRET is not set on the server' });
    }
    res.json({ success: false, message: 'Database error' });
  }
});

// Logout (the local version had no POST /api/logout route, so the
// frontend's POST fell through — here it clears the cookie properly)
router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

// Idle-timeout keepalive: the browser pings this only while the
// user is actually active (mouse/keyboard/touch), at most once a
// minute. requireAuth slides the 10-minute session expiry forward.
// No activity = no ping = automatic logout after 10 minutes.
router.get('/session/keepalive', requireAuth, (_req, res) => {
  res.json({ success: true, idleTimeoutMinutes: 10 });
});

// Get current user
router.get('/user', async (req, res) => {
  try {
    const { getSessionUser } = require('../lib/auth');
    const user = await getSessionUser(req);
    if (!user) return res.json({ loggedIn: false });
    res.json({ loggedIn: true, user });
  } catch (err) {
    console.error('Error fetching user:', err);
    res.json({ loggedIn: false });
  }
});

// Get statistics — scoped to what the logged-in role may see, unlike
// the local version which counted every branch for every role.
// BIT: own branch only. DIT: assigned branches only. Admin: all.
router.get('/stats', requireAuth, async (req, res) => {
  try {
    let where = '';
    let params = [];
    if (req.session.userRole === 'bit') {
      where = 'WHERE branch_code = $1';
      params = [req.session.branchCode];
    } else if (req.session.userRole === 'dit') {
      const codes = assignedBranchCodes(req.user);
      if (codes.length === 0) {
        return res.json({ total: 0, pending: 0, approved: 0, received: 0, highUrgency: 0 });
      }
      const placeholders = codes.map((_, i) => `$${i + 1}`).join(',');
      where = `WHERE branch_code IN (${placeholders})`;
      params = codes;
    }
    const count = async (status) => {
      const extra = status ? ` AND status = $${params.length + 1}` : '';
      const row = await queryOne(
        `SELECT COUNT(*)::int AS c FROM hardware_requests ${where}${where ? extra : status ? 'WHERE status = $1' : ''}`,
        status ? [...params, status] : params,
      );
      return row ? row.c : 0;
    };
    const [total, pending, approved, received] = await Promise.all([
      count(null),
      count('For DM Approval'),
      count('Deployed on Store'),
      count('Received on Store'),
    ]);
    // highUrgency in the local version was the same count as pending.
    res.json({ total, pending, approved, received, highUrgency: pending });
  } catch (err) {
    console.error('Stats error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
