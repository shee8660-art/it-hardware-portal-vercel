const express = require('express');
const bcrypt = require('bcryptjs');
const { query, queryOne, logActivity } = require('../lib/db');
const { requireAdmin, requireAuth } = require('../lib/auth');
const { mergeBranches } = require('../lib/branches');

const router = express.Router();

const PASSWORD_SPECIAL = /[!@#$%^&*(),.?":{}|<>]/;

// Branch list for any logged-in user (used by the branch dropdowns
// and the DIT branch picker). The local frontend fetched /api/users
// for this, which is admin-only — so BIT/DIT users got a 403 and an
// empty branch list. This endpoint returns only branch code/name,
// no user accounts.
//
// The list is the master branch list (lib/branches.js) merged with
// the branches that already have a BIT user, so a branch appears in
// the dropdown even when no user has been created for it yet.
router.get('/branches', requireAuth, async (_req, res) => {
  try {
    const result = await query(
      `SELECT branch_code, branch_name, username AS assigned_to
       FROM users WHERE role = 'bit' AND branch_code IS NOT NULL AND branch_code <> ''
       ORDER BY branch_code`,
    );
    res.json(mergeBranches(result.rows || []));
  } catch (err) {
    console.error('Error fetching branches:', err);
    res.json(mergeBranches([]));
  }
});

// ========== PROFILE UPDATE (FOR BIT/DIT USERS) - MUST BE BEFORE ADMIN ROUTES ==========
router.put('/users/profile', requireAuth, async (req, res) => {
  const userId = req.session.userId;
  const { fullname, email, currentPassword, newPassword } = req.body;
  try {
    const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId]);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) return res.status(401).json({ success: false, error: 'Current password is incorrect' });

    let sql = 'UPDATE users SET fullname = $1, email = $2';
    let params = [fullname || '', email || ''];
    if (newPassword && newPassword.trim() !== '') {
      if (newPassword.length < 8) {
        return res.status(400).json({ success: false, error: 'Password must be at least 8 characters long' });
      }
      if (PASSWORD_SPECIAL.test(newPassword)) {
        return res.status(400).json({ success: false, error: 'Password cannot contain special characters' });
      }
      sql += ', password = $3';
      params.push(bcrypt.hashSync(newPassword, 10));
    }
    sql += ` WHERE id = $${params.length + 1}`;
    params.push(userId);
    await query(sql, params);

    const updatedUser = await queryOne(
      'SELECT id, username, role, fullname, email, branch_code, branch_name, district, assigned_branches FROM users WHERE id = $1',
      [userId],
    );
    logActivity(req.session.userId, 'UPDATE_PROFILE', 'Updated profile');
    res.json({ success: true, user: updatedUser });
  } catch (err) {
    console.error('Error updating profile:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== ADMIN ONLY ROUTES ==========

// Get all users (Admin only)
router.get('/users', requireAdmin, async (_req, res) => {
  try {
    const result = await query(
      'SELECT id, username, role, fullname, email, branch_code, branch_name, district, assigned_branches, wms_id, created_at FROM users ORDER BY created_at DESC',
    );
    res.json(result.rows || []);
  } catch (err) {
    console.error('Error fetching users:', err);
    res.status(500).json({ error: err.message });
  }
});

// Create user (Admin only)
router.post('/users', requireAdmin, async (req, res) => {
  const { username, password, role, fullname, email, branch_code, branch_name, district, assigned_branches, wms_id } = req.body;
  if (!username || !password || !role) {
    return res.status(400).json({ success: false, error: 'Username, password, and role are required' });
  }
  if (password.length < 8) {
    return res.status(400).json({ success: false, error: 'Password must be at least 8 characters long' });
  }
  if (PASSWORD_SPECIAL.test(password)) {
    return res.status(400).json({ success: false, error: 'Password cannot contain special characters' });
  }
  try {
    const result = await query(
      `INSERT INTO users (username, password, role, fullname, email, branch_code, branch_name, district, assigned_branches, wms_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [username.toLowerCase(), bcrypt.hashSync(password, 10), role, fullname || '', email || '', branch_code || '', branch_name || '', district || '', assigned_branches || '', wms_id || ''],
    );
    logActivity(req.session.userId, 'CREATE_USER', `Created user: ${username}`);
    res.json({ success: true, id: result.rows[0].id });
  } catch (err) {
    console.error('Error creating user:', err);
    res.status(500).json({ success: false, error: err.message.includes('duplicate') || err.message.includes('UNIQUE') ? 'Username already exists' : err.message });
  }
});

// Update user (Admin only)
router.put('/users/:id', requireAdmin, async (req, res) => {
  const userId = req.params.id;
  const { username, role, fullname, email, branch_code, branch_name, district, assigned_branches, wms_id, password } = req.body;
  try {
    const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId]);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    let sql = 'UPDATE users SET username = $1, role = $2, fullname = $3, email = $4, branch_code = $5, branch_name = $6, district = $7, assigned_branches = $8, wms_id = $9';
    let params = [username.toLowerCase(), role, fullname || '', email || '', branch_code || '', branch_name || '', district || '', assigned_branches || '', wms_id || ''];
    if (password && password.trim() !== '') {
      if (password.length < 8) {
        return res.status(400).json({ success: false, error: 'Password must be at least 8 characters long' });
      }
      if (PASSWORD_SPECIAL.test(password)) {
        return res.status(400).json({ success: false, error: 'Password cannot contain special characters' });
      }
      sql += `, password = $${params.length + 1}`;
      params.push(bcrypt.hashSync(password, 10));
    }
    sql += ` WHERE id = $${params.length + 1}`;
    params.push(userId);
    await query(sql, params);
    logActivity(req.session.userId, 'UPDATE_USER', `Updated user ID: ${userId}`);
    res.json({ success: true });
  } catch (err) {
    console.error('Error updating user:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete user (Admin only)
router.delete('/users/:id', requireAdmin, async (req, res) => {
  const userId = req.params.id;
  if (parseInt(userId, 10) === req.session.userId) {
    return res.status(400).json({ success: false, error: 'Cannot delete your own account' });
  }
  try {
    const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId]);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    await query('DELETE FROM users WHERE id = $1', [userId]);
    logActivity(req.session.userId, 'DELETE_USER', `Deleted user ID: ${userId} (${user.username})`);
    res.json({ success: true, message: 'User deleted successfully' });
  } catch (err) {
    console.error('Error deleting user:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
