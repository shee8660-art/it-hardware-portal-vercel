-- IT Hardware Portal — PostgreSQL schema for Supabase
-- Run this in Supabase Dashboard → SQL Editor → New query → Run.
-- It is safe to run twice (CREATE TABLE IF NOT EXISTS / ON CONFLICT DO NOTHING).
-- The app also creates these tables automatically on its first request,
-- so this step is mainly to verify the database and seed it explicitly.
--
-- Tables are the same as the local SQLite version (models/database.js),
-- translated to PostgreSQL. Photo columns (received_photo,
-- execution_photo, deployment_photo) hold data URLs on Vercel — see
-- lib/upload.js — not file paths.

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
);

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
);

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
);

CREATE TABLE IF NOT EXISTS asset_categories (
  id SERIAL PRIMARY KEY,
  category_name TEXT UNIQUE,
  created_by INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  action TEXT,
  details TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_requests_branch ON hardware_requests (branch_code);
CREATE INDEX IF NOT EXISTS idx_requests_status ON hardware_requests (status);
CREATE INDEX IF NOT EXISTS idx_deployed_request ON deployed_units (request_id);

-- Default asset categories (same 31 as the local version).
INSERT INTO asset_categories (category_name) VALUES
  ('Server'), ('Workstation'), ('POS'), ('Hard Disk'), ('Thermal Printer'),
  ('Thermal Printer Power Adaptor'), ('Dot Matrix Printer'), ('Inkjet Printer'),
  ('3in1 Inkjet Printer'), ('Shelftag Printer'), ('Monitor'), ('Cash Drawer'),
  ('Cradle'), ('Data Collector'), ('Network Switch 48P'), ('Network Switch 24P'),
  ('Access Point'), ('Magnetic Swipe Reader'), ('Fingerprint Scanner'),
  ('Vertical Scanner'), ('Handheld Scanner'), ('Scanner Power Adaptor'),
  ('Scanner Data Cable'), ('Tower UPS'), ('Regular UPS'), ('Price Verifier'),
  ('Speaker'), ('WebCam'), ('Keyboard'), ('Mouse'), ('Laptop')
ON CONFLICT (category_name) DO NOTHING;

-- Default users. The password hash below is bcrypt for "admin123"
-- (same as the local version). Change all three passwords immediately
-- after first login: admin can edit a user in the Users tab, or set a
-- new password via the profile (gear icon) after logging in as that user.
INSERT INTO users (username, password, role, fullname, email, branch_code, branch_name) VALUES
  ('admin',   '$2b$10$QR3rV5ry0KTJPNm7JC2z/Ojt35WR0amn9AFeYpkMdgyBQj6zhLB2C', 'admin', 'System Administrator', 'admin@example.com', 'ADMIN',  'Head Office'),
  ('dituser', '$2b$10$QR3rV5ry0KTJPNm7JC2z/Ojt35WR0amn9AFeYpkMdgyBQj6zhLB2C', 'dit',   'DIT Officer',          'dit@example.com',   'DIT001', 'Main Branch'),
  ('bituser', '$2b$10$QR3rV5ry0KTJPNm7JC2z/Ojt35WR0amn9AFeYpkMdgyBQj6zhLB2C', 'bit',   'BIT Staff',            'bit@example.com',   'BIT001', 'Store Branch')
ON CONFLICT (username) DO NOTHING;
