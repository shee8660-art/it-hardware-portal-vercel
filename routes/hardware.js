const express = require('express');
const { query, queryOne, logActivity, assignedBranchCodes } = require('../lib/db');
const { requireAuth, requireAdmin } = require('../lib/auth');
const { upload, fileToDataUrl } = require('../lib/upload');

const router = express.Router();

// Generate ticket number
function generateTicketNo() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `TKT-${year}${month}${day}-${random}`;
}

// Create hardware request
router.post('/hardware-requests', requireAuth, async (req, res) => {
  const {
    ticket_no, branch_code, branch_name, date_reported, asset_category, brand, model,
    serial_number, hardware_age, status, description, remarks, trf_number,
  } = req.body;
  try {
    if (ticket_no && ticket_no.trim() !== '') {
      const existing = await queryOne(
        'SELECT id FROM hardware_requests WHERE ticket_no = $1', [ticket_no],
      );
      if (existing) {
        return res.json({ success: false, error: 'Ticket number already exists. Please use a different ticket number.' });
      }
    }
    const finalTicketNo = (ticket_no && ticket_no.trim() !== '') ? ticket_no : generateTicketNo();
    const reportedDate = date_reported || new Date().toISOString();
    await query(
      `INSERT INTO hardware_requests (
        ticket_no, user_id, branch_code, branch_name, date_reported,
        asset_category, brand, model, serial_number, hardware_age, status, description, remarks, trf_number
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [finalTicketNo, req.session.userId, branch_code, branch_name, reportedDate,
       asset_category, brand, model, serial_number, hardware_age, status || 'For DM Approval', description || '', remarks || 'Pending', trf_number || ''],
    );
    logActivity(req.session.userId, 'CREATE_REQUEST', `Created request: ${finalTicketNo}`);
    res.json({ success: true, ticket_no: finalTicketNo });
  } catch (err) {
    console.error('Error creating request:', err);
    res.json({ success: false, error: err.message });
  }
});

// Get all hardware requests (with role-based filtering)
// BIT: own branch only. DIT: assigned branches only. Admin: all.
router.get('/hardware-requests', requireAuth, async (req, res) => {
  try {
    let sql = `
      SELECT r.*, u.username, u.fullname
      FROM hardware_requests r
      JOIN users u ON r.user_id = u.id
    `;
    let params = [];
    if (req.session.userRole === 'bit') {
      sql += ' WHERE r.branch_code = $1';
      params = [req.session.branchCode];
    } else if (req.session.userRole === 'dit') {
      const codes = assignedBranchCodes(req.user);
      if (codes.length === 0) return res.json([]);
      const placeholders = codes.map((_, i) => `$${i + 1}`).join(',');
      sql += ` WHERE r.branch_code IN (${placeholders})`;
      params = codes;
    }
    sql += ' ORDER BY r.created_at DESC';
    const result = await query(sql, params);
    res.json(result.rows || []);
  } catch (err) {
    console.error('Error fetching requests:', err);
    res.json([]);
  }
});

// Update hardware request (Admin only) - Prevent editing if graded
router.put('/hardware-requests/:id', requireAdmin, async (req, res) => {
  const requestId = req.params.id;
  const {
    branch_code, branch_name, asset_category, brand, model,
    serial_number, hardware_age, status, remarks, description, date_reported, trf_number,
  } = req.body;
  try {
    const request = await queryOne(
      'SELECT average_grade FROM hardware_requests WHERE id = $1', [requestId],
    );
    if (request && request.average_grade !== null) {
      return res.json({ success: false, error: 'Cannot edit a graded request' });
    }
    if (status === 'For Store Transfer' && (!trf_number || trf_number.trim() === '')) {
      return res.json({ success: false, error: 'TRF # is required when status is For Store Transfer' });
    }
    await query(
      `UPDATE hardware_requests SET
        branch_code = $1, branch_name = $2, asset_category = $3, brand = $4, model = $5,
        serial_number = $6, hardware_age = $7, status = $8, remarks = $9, description = $10,
        date_reported = $11, trf_number = $12
       WHERE id = $13`,
      [branch_code, branch_name, asset_category, brand, model,
       serial_number, hardware_age, status, remarks, description, date_reported || null, trf_number || '', requestId],
    );
    logActivity(req.session.userId, 'UPDATE_REQUEST', `Updated request ID: ${requestId}`);
    res.json({ success: true });
  } catch (err) {
    console.error('Error updating request:', err);
    res.json({ success: false, error: err.message });
  }
});

// Mark as received (BIT and DIT can access for their branches)
router.put('/hardware-requests/:id/received', requireAuth, (req, res) => {
  upload.single('photo')(req, res, async (err) => {
    if (err) return res.json({ success: false, error: err.message });
    const requestId = req.params.id;
    const { branch_code } = req.body;
    const photoPath = fileToDataUrl(req.file);

    // Verify user has permission (BIT: own branch, DIT: assigned branches)
    if (req.session.userRole === 'bit') {
      const request = await queryOne('SELECT branch_code FROM hardware_requests WHERE id = $1', [requestId]);
      if (!request || request.branch_code !== req.session.branchCode) {
        return res.status(403).json({ success: false, error: 'Permission denied' });
      }
    } else if (req.session.userRole === 'dit') {
      const codes = assignedBranchCodes(req.user);
      const request = await queryOne('SELECT branch_code FROM hardware_requests WHERE id = $1', [requestId]);
      if (!request || !codes.includes(request.branch_code)) {
        return res.status(403).json({ success: false, error: 'Permission denied' });
      }
    }

    try {
      // DIT may reassign the request to one of their branches on receipt.
      if (branch_code && req.session.userRole === 'dit') {
        const branch = await queryOne(
          'SELECT branch_name FROM users WHERE branch_code = $1 ORDER BY id LIMIT 1', [branch_code],
        );
        await query(
          `UPDATE hardware_requests SET status = 'Received on Store', received_date = NOW(),
           received_photo = COALESCE($1, received_photo), branch_code = $2, branch_name = COALESCE($3, branch_name)
           WHERE id = $4`,
          [photoPath, branch_code, branch ? branch.branch_name : null, requestId],
        );
      } else {
        await query(
          `UPDATE hardware_requests SET status = 'Received on Store', received_date = NOW(),
           received_photo = COALESCE($1, received_photo) WHERE id = $2`,
          [photoPath, requestId],
        );
      }
      logActivity(req.session.userId, 'RECEIVE_REQUEST', `Received request ID: ${requestId}`);
      res.json({ success: true, photo: photoPath });
    } catch (e) {
      console.error('Error marking received:', e);
      res.json({ success: false, error: e.message });
    }
  });
});

// Deploy hardware (BIT and DIT can access for their branches)
router.post('/hardware-requests/:id/deploy', requireAuth, (req, res) => {
  upload.single('deployment_photo')(req, res, async (err) => {
    if (err) return res.json({ success: false, error: err.message });
    const requestId = req.params.id;
    const { branch_code, branch_name, brand, model, serial_number, deployment_date } = req.body;
    const photoPath = fileToDataUrl(req.file);

    if (req.session.userRole === 'bit') {
      const request = await queryOne('SELECT branch_code FROM hardware_requests WHERE id = $1', [requestId]);
      if (!request || request.branch_code !== req.session.branchCode) {
        return res.status(403).json({ success: false, error: 'Permission denied' });
      }
    } else if (req.session.userRole === 'dit') {
      const codes = assignedBranchCodes(req.user);
      const request = await queryOne('SELECT branch_code FROM hardware_requests WHERE id = $1', [requestId]);
      if (!request || !codes.includes(request.branch_code)) {
        return res.status(403).json({ success: false, error: 'Permission denied' });
      }
    }

    try {
      await query(
        `UPDATE hardware_requests SET
          status = 'Deployed on Store',
          deployed_date = $1, deployed_branch_code = $2, deployed_branch_name = $3,
          brand = COALESCE($4, brand), model = COALESCE($5, model),
          serial_number = COALESCE($6, serial_number),
          execution_photo = COALESCE($7, execution_photo), deployed_at = NOW()
         WHERE id = $8`,
        [deployment_date || new Date().toISOString(), branch_code, branch_name,
         brand || null, model || null, serial_number || null, photoPath, requestId],
      );
      await query(
        `INSERT INTO deployed_units (request_id, ticket_no, branch_code, branch_name, brand, model, serial_number, deployment_date, deployment_photo, deployed_by)
         SELECT $1::int, ticket_no, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9::int FROM hardware_requests WHERE id = $1::int`,
        [requestId, branch_code, branch_name, brand, model, serial_number, deployment_date || null, photoPath, req.session.userId],
      ).catch((e2) => console.error('Error saving to deployed_units:', e2));
      logActivity(req.session.userId, 'DEPLOY_REQUEST', `Deployed request ID: ${requestId}`);
      res.json({ success: true, photo: photoPath });
    } catch (e) {
      console.error('Error deploying:', e);
      res.json({ success: false, error: e.message });
    }
  });
});

// Get deployed units — strictly scoped by role, enforced here on
// the server (the Deployed panel and deployed reports both use
// this endpoint):
//   BIT:   only deployed items that BIT user deployed
//          (deployed_by is this user). Items another user
//          (e.g. DIT) deployed are not shown.
//   DIT:   only deployed items of the branches that DIT handles
//          (their assigned branches). No assigned branch = none.
//   Admin: all deployed items.
router.get('/deployed-units', requireAuth, async (req, res) => {
  try {
    let sql = `
      SELECT d.*, u.username as deployed_by_name
      FROM deployed_units d
      JOIN users u ON d.deployed_by = u.id
    `;
    let params = [];
    if (req.session.userRole === 'bit') {
      sql += ' WHERE d.deployed_by = $1';
      params = [req.session.userId];
    } else if (req.session.userRole === 'dit') {
      const codes = assignedBranchCodes(req.user);
      if (codes.length === 0) return res.json([]);
      const placeholders = codes.map((_, i) => `$${i + 1}`).join(',');
      sql += ` WHERE d.branch_code IN (${placeholders})`;
      params = codes;
    }
    sql += ' ORDER BY d.deployment_date DESC';
    const result = await query(sql, params);
    res.json(result.rows || []);
  } catch (err) {
    console.error('Error fetching deployed units:', err);
    res.json([]);
  }
});

// Get DIT branches
router.get('/dit-branches', requireAuth, async (req, res) => {
  if (req.session.userRole !== 'dit') return res.json([]);
  res.json(assignedBranchCodes(req.user).map((code) => {
    try {
      return JSON.parse(req.user.assigned_branches).find((b) => b.branch_code === code);
    } catch {
      return { branch_code: code, branch_name: code };
    }
  }));
});

// Get reports
router.get('/reports/delivered', requireAuth, async (req, res) => {
  if (req.session.userRole !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  const { period } = req.query;
  let dateCondition = '1=1';
  if (period === 'week') dateCondition = "approved_at >= NOW() - INTERVAL '7 days'";
  else if (period === 'month') dateCondition = "approved_at >= NOW() - INTERVAL '30 days'";
  else if (period === 'sem') dateCondition = "approved_at >= NOW() - INTERVAL '180 days'";
  try {
    const result = await query(`
      SELECT r.*, u.username, u.fullname, u.branch_code, u.branch_name
      FROM hardware_requests r
      JOIN users u ON r.user_id = u.id
      WHERE ${dateCondition} AND r.status = 'Deployed on Store'
      ORDER BY r.approved_at DESC
    `);
    res.json(result.rows || []);
  } catch (err) {
    console.error('Reports error:', err);
    res.json([]);
  }
});

// ========== ADD GRADE TO DEPLOYED UNIT (Admin only) with comment ==========
router.post('/deployed-units/:id/grade', requireAdmin, async (req, res) => {
  const unitId = req.params.id;
  const { timeliness_grade, deployment_grade, comment } = req.body;
  if (timeliness_grade < 1 || timeliness_grade > 100 || deployment_grade < 1 || deployment_grade > 100) {
    return res.status(400).json({ success: false, error: 'Grades must be between 1 and 100' });
  }
  if (!comment || comment.trim() === '') {
    return res.status(400).json({ success: false, error: 'Comment is required before grading' });
  }
  const average_grade = (Number(timeliness_grade) + Number(deployment_grade)) / 2;
  try {
    await query(
      `UPDATE deployed_units SET timeliness_grade = $1, deployment_grade = $2, average_grade = $3, grade_comment = $4 WHERE id = $5`,
      [timeliness_grade, deployment_grade, average_grade, comment, unitId],
    );
    await query(
      `UPDATE hardware_requests SET timeliness_grade = $1, deployment_grade = $2, average_grade = $3, grade_comment = $4
       WHERE id = (SELECT request_id FROM deployed_units WHERE id = $5)`,
      [timeliness_grade, deployment_grade, average_grade, comment, unitId],
    );
    logActivity(req.session.userId, 'ADD_GRADE', `Added grade to deployed unit ID: ${unitId}`);
    res.json({ success: true, average_grade });
  } catch (err) {
    console.error('Error updating grade:', err);
    res.json({ success: false, error: err.message });
  }
});

// ========== GET BIT USER STATISTICS ==========
router.get('/bit-stats', requireAuth, async (req, res) => {
  if (req.session.userRole !== 'bit') {
    return res.status(403).json({ error: 'Access denied' });
  }
  try {
    const row = await queryOne(
      `SELECT COUNT(*)::int as total_requests,
              COUNT(*) FILTER (WHERE status = 'Deployed on Store')::int as completed,
              AVG(average_grade) as average_grade
       FROM hardware_requests WHERE user_id = $1`,
      [req.session.userId],
    );
    res.json(row || { total_requests: 0, completed: 0, average_grade: null });
  } catch (err) {
    res.json({ error: err.message });
  }
});

module.exports = router;
