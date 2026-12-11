const express = require('express');
const path = require('path');
require('dotenv').config();

const { isDbConfigured, ensureDb } = require('./lib/db');
const { getSessionUser, setSessionCookie, clearSessionCookie } = require('./lib/auth');

const authRoutes = require('./routes/auth');
const hardwareRoutes = require('./routes/hardware');
const userRoutes = require('./routes/users');
const categoryRoutes = require('./routes/categories');

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Database must be ready before any /api call. Page routes (/ and
// /dashboard) still serve their HTML without a database, so a missing
// DATABASE_URL shows the login page instead of crashing the deploy.
app.use('/api', async (req, res, next) => {
  if (!isDbConfigured()) {
    return res.status(503).json({ success: false, error: 'DATABASE_URL is not set. Set it in Vercel → Settings → Environment Variables (see README step 1).' });
  }
  try {
    await ensureDb();
    next();
  } catch (err) {
    console.error('Database init failed:', err);
    res.status(503).json({ success: false, error: `Database init failed: ${err.message}` });
  }
});

// Security headers (same no-cache behaviour as the local version)
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Routes
app.use('/api', authRoutes);
app.use('/api', hardwareRoutes);
app.use('/api', userRoutes);
app.use('/api', categoryRoutes);

// Page routes
app.get('/', async (req, res) => {
  try {
    const user = isDbConfigured() ? await getSessionUser(req) : null;
    if (user) return res.redirect('/dashboard');
  } catch { /* not logged in — show the login page */ }
  res.sendFile(path.join(__dirname, 'views', 'login.html'));
});

app.get('/dashboard', async (req, res) => {
  try {
    const user = isDbConfigured() ? await getSessionUser(req) : null;
    if (!user) return res.redirect('/');
    // Opening/reloading the dashboard is activity: slide the
    // 10-minute idle expiry forward.
    setSessionCookie(res, user.id);
  } catch {
    return res.redirect('/');
  }
  res.sendFile(path.join(__dirname, 'views', 'dashboard.html'));
});

app.get('/logout', (req, res) => {
  clearSessionCookie(res);
  res.redirect('/');
});

module.exports = app;
