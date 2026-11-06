// PostgreSQL data layer (Supabase) — replaces the old SQLite models/database.js.
//
// The tables are the same as in the local version, translated to
// PostgreSQL: SERIAL instead of AUTOINCREMENT, TIMESTAMPTZ instead of
// DATETIME, $1-style placeholders instead of ?, and
// ON CONFLICT DO NOTHING instead of INSERT OR IGNORE.
//
// The pool is created lazily and tables are created on first use
// (ensureDb), so `next build` / Vercel build never needs DATABASE_URL,
// and a first request after deploy seeds the categories + default users.
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

let pool = null;
let ensured = null;

function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function getPool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      // Supabase Transaction pooler (port 6543) works best with a small pool.
      max: 5,
      ssl: { rejectUnauthorized: false },
    });
    pool.on('error', (err) => console.error('pg pool error', err));
  }
  return pool;
}

async function query(text, params = []) {
  const p = getPool();
  if (!p) throw new Error('DATABASE_URL is not set');
  return p.query(text, params);
}

/** First row of a query, or undefined. */
async function queryOne(text, params = []) {
  const res = await query(text, params);
  return res.rows[0];
}

const CATEGORIES = [
  'Server', 'Workstation', 'POS', 'Hard Disk', 'Thermal Printer',
  'Thermal Printer Power Adaptor', 'Dot Matrix Printer', 'Inkjet Printer',
  '3in1 Inkjet Printer', 'Shelftag Printer', 'Monitor', 'Cash Drawer',
  'Cradle', 'Data Collector', 'Network Switch 48P', 'Network Switch 24P',
  'Access Point', 'Magnetic Swipe Reader', 'Fingerprint Scanner',
  'Vertical Scanner', 'Handheld Scanner', 'Scanner Power Adaptor',
  'Scanner Data Cable', 'Tower UPS', 'Regular UPS', 'Price Verifier',
  'Speaker', 'WebCam', 'Keyboard', 'Mouse', 'Laptop',
];

async function ensureDb() {
  if (ensured) return ensured;
  ensured = (async () => {
    await query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'dit', 'bit')),
        fullname TEXT,
        email TEXT,
        branch_code TEXT,
        branch_name TEXT,
        district TEXT,
        assigned_branches TEXT,
        wms_id TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`);
    await query(`
      CREATE TABLE IF NOT EXISTS hardware_requests (
        id SERIAL PRIMARY KEY,
        ticket_no TEXT UNIQUE,
        user_id INTEGER REFERENCES users(id),
        branch_code TEXT,
        branch_name TEXT,
        date_reported TIMESTAMPTZ,
        date_acknowledged TIMESTAMPTZ,
        asset_category TEXT,
        brand TEXT,
        model TEXT,
        serial_number TEXT,
        status TEXT DEFAULT 'For DM Approval',
        remarks TEXT DEFAULT 'Pending',
        hardware_age TEXT,
        delivery_status TEXT DEFAULT 'Pending',
        deployed_details TEXT,
        execution_photo TEXT,
        received_photo TEXT,
        received_date TIMESTAMPTZ,
        deployed_date TIMESTAMPTZ,
        deployed_branch_code TEXT,
        deployed_branch_name TEXT,
        description TEXT,
        trf_number TEXT,
        rejection_reason TEXT,
        timeliness_grade INTEGER DEFAULT NULL,
        deployment_grade INTEGER DEFAULT NULL,
        average_grade DOUBLE PRECISION DEFAULT NULL,
        grade_comment TEXT,
        approved_by INTEGER,
        approved_at TIMESTAMPTZ,
        deployed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`);
    await query(`
      CREATE TABLE IF NOT EXISTS deployed_units (
        id SERIAL PRIMARY KEY,
        request_id INTEGER REFERENCES hardware_requests(id),
        ticket_no TEXT,
        branch_code TEXT,
        branch_name TEXT,
        brand TEXT,
        model TEXT,
        serial_number TEXT,
        deployment_date TIMESTAMPTZ,
        deployment_photo TEXT,
        deployed_by INTEGER REFERENCES users(id),
        timeliness_grade INTEGER DEFAULT NULL,
        deployment_grade INTEGER DEFAULT NULL,
        average_grade DOUBLE PRECISION DEFAULT NULL,
        grade_comment TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`);
    await query(`
      CREATE TABLE IF NOT EXISTS asset_categories (
        id SERIAL PRIMARY KEY,
        category_name TEXT UNIQUE,
        created_by INTEGER,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`);
    await query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        action TEXT,
        details TEXT,
        ip_address TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_requests_branch ON hardware_requests (branch_code)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_requests_status ON hardware_requests (status)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_deployed_request ON deployed_units (request_id)`);

    // Seed asset categories (same 31 as the local version).
    for (const cat of CATEGORIES) {
      await query(
        `INSERT INTO asset_categories (category_name) VALUES ($1) ON CONFLICT (category_name) DO NOTHING`,
        [cat],
      );
    }

    // Seed default users — same logins as the local version.
    // Change these passwords immediately after first login (see README).
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    const seeds = [
      ['admin', 'admin', 'System Administrator', 'admin@example.com', 'ADMIN', 'Head Office'],
      ['dituser', 'dit', 'DIT Officer', 'dit@example.com', 'DIT001', 'Main Branch'],
      ['bituser', 'bit', 'BIT Staff', 'bit@example.com', 'BIT001', 'Store Branch'],
    ];
    for (const [username, role, fullname, email, branchCode, branchName] of seeds) {
      await query(
        `INSERT INTO users (username, password, role, fullname, email, branch_code, branch_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (username) DO NOTHING`,
        [username, hashedPassword, role, fullname, email, branchCode, branchName],
      );
    }
  })();
  return ensured;
}

async function logActivity(userId, action, details, ip = null) {
  try {
    await query(
      `INSERT INTO activity_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [userId, action, details, ip],
    );
  } catch (err) {
    console.error('logActivity failed:', err.message);
  }
}

/** Parse a DIT user's assigned_branches JSON into an array of branch codes. */
function assignedBranchCodes(user) {
  if (!user || !user.assigned_branches) return [];
  try {
    return JSON.parse(user.assigned_branches).map((b) => b.branch_code).filter(Boolean);
  } catch {
    return [];
  }
}

module.exports = { isDbConfigured, getPool, query, queryOne, ensureDb, logActivity, assignedBranchCodes };
