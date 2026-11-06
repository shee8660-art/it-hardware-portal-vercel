// Vercel serverless entry point. The Express app is exported (not
// listened on) so Vercel can run it as a serverless function.
// vercel.json rewrites every request to this file; public/ files
// (CSS/JS) are served by Vercel before the rewrite.
const app = require('../app');

module.exports = app;
