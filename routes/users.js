const express = require('express');
const bcrypt = require('bcryptjs');
const { query, queryOne, logActivity } = require('../lib/db');
const { requireAdmin, requireAuth } = require('../lib/auth');
const {
  mergeBranches,
  isMasterBranch,
  findBranchConflict,
  remapAssignedBranches,
} = require('../lib/branches');

const router = express.Router();

const PASSWORD_SPECIAL = /[!@#$%^&*(),.?":{}|<>]/;

// BIT branch validation: branch name must be chosen from the master
// list (dropdown, so there is no free-text duplication), branch
// code is required and kept, and no other BIT user may already
// have that branch code or branch name. When editing, keeping the
// user's existing branch name is allowed even if it predates the
// master list (e.g. Waltermart Tagaytay, WM GENTRI, Store Branch).
// Returns an error message, or null when the branch is valid.
async function validateBitBranch(branchCode, branchName, excludeUserId = null, existingUser = null) {
  const code = String(branchCode || '').trim();
  const name = String(branchName || '').trim();
  if (!code || !name) return 'Branch code and branch name are required';
  const keepingExistingName = existingUser && existingUser.branch_name === name;
  if (!isMasterBranch(name) && !keepingExistingName) {
    return 'Select a branch name from the list';
  }
  const result = await query(
    "SELECT id, username, branch_code, branch_name FROM users WHERE role = 'bit'",
  );
  const conflict = findBranchConflict(result.rows || [], code, name, excludeUserId);
  if (conflict) {
    return `Branch already has a BIT user: ${conflict.branch_code} - ${conflict.branch_name} (${conflict.username}). Choose another branch.`;
  }
  return null;
}

// Requests filed before a BIT user existed use the master branch
// name as a placeholder branch_code. When the admin creates that
// BIT user with the real branch code, move those existing rows to
// the real code so the new BIT user (and any assigned DIT user)
// sees them. Rows are updated in place — nothing is deleted, and
// no other branch's data is touched.
async function migratePlaceholderBranch(masterName, newCode, newName) {
  if (!isMasterBranch(masterName) || !newCode || newCode === masterName) return;
  await query(
    'UPDATE hardware_requests SET branch_code = $1, branch_name = $2 WHERE branch_code = $3 AND branch_name = $3',
    [newCode, newName, masterName],
  );
  await query(
    'UPDATE hardware_requests SET deployed_branch_code = $1, deployed_branch_name = $2 WHERE deployed_branch_code = $3 AND deployed_branch_name = $3',
    [newCode, newName, masterName],
  );
  await query(
    'UPDATE deployed_units SET branch_code = $1, branch_name = $2 WHERE branch_code = $3 AND branch_name = $3',
    [newCode, newName, masterName],
  );
  const ditUsers = await query(
    "SELECT id, assigned_branches FROM users WHERE role = 'dit' AND assigned_branches IS NOT NULL AND assigned_branches <> ''",
  );
  for (const ditUser of ditUsers.rows || []) {
    const remapped = remapAssignedBranches(ditUser.assigned_branches, masterName, newCode, newName);
    if (remapped) {
      await query('UPDATE users SET assigned_branches = $1 WHERE id = $2', [remapped, ditUser.id]);
    }
  }
}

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
    const branchCode = String(branch_code || '').trim();
    const branchName = String(branch_name || '').trim();
    if (role === 'bit') {
      const branchError = await validateBitBranch(branchCode, branchName);
      if (branchError) return res.status(400).json({ success: false, error: branchError });
    }
    const assignedBranchesValue = role === 'bit'
      ? JSON.stringify([{ branch_code: branchCode, branch_name: branchName }])
      : (assigned_branches || '');
    const result = await query(
      `INSERT INTO users (username, password, role, fullname, email, branch_code, branch_name, district, assigned_branches, wms_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [username.toLowerCase(), bcrypt.hashSync(password, 10), role, fullname || '', email || '', branchCode, branchName, district || '', assignedBranchesValue, wms_id || ''],
    );
    if (role === 'bit') await migratePlaceholderBranch(branchName, branchCode, branchName);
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

    const branchCode = String(branch_code || '').trim();
    const branchName = String(branch_name || '').trim();
    if (role === 'bit') {
      const branchError = await validateBitBranch(branchCode, branchName, userId, user);
      if (branchError) return res.status(400).json({ success: false, error: branchError });
    }
    const assignedBranchesValue = role === 'bit'
      ? JSON.stringify([{ branch_code: branchCode, branch_name: branchName }])
      : (assigned_branches || '');

    let sql = 'UPDATE users SET username = $1, role = $2, fullname = $3, email = $4, branch_code = $5, branch_name = $6, district = $7, assigned_branches = $8, wms_id = $9';
    let params = [username.toLowerCase(), role, fullname || '', email || '', branchCode, branchName, district || '', assignedBranchesValue, wms_id || ''];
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
    if (role === 'bit') await migratePlaceholderBranch(branchName, branchCode, branchName);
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
