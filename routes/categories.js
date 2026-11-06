const express = require('express');
const { query, logActivity } = require('../lib/db');
const { requireAuth, requireAdmin } = require('../lib/auth');

const router = express.Router();

// Get all categories
router.get('/asset-categories', requireAuth, async (_req, res) => {
  try {
    const result = await query('SELECT * FROM asset_categories ORDER BY category_name');
    res.json(result.rows || []);
  } catch (err) {
    console.error('Categories error:', err);
    res.json([]);
  }
});

// Add category
router.post('/asset-categories', requireAdmin, async (req, res) => {
  const { category_name } = req.body;
  try {
    await query(
      'INSERT INTO asset_categories (category_name, created_by) VALUES ($1, $2)',
      [category_name, req.session.userId],
    );
    logActivity(req.session.userId, 'ADD_CATEGORY', `Added category: ${category_name}`);
    res.json({ success: true });
  } catch (err) {
    res.json({ success: false, error: err.message });
  }
});

// Delete category
router.delete('/asset-categories/:id', requireAdmin, async (req, res) => {
  try {
    await query('DELETE FROM asset_categories WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.json({ success: false });
  }
});

module.exports = router;
