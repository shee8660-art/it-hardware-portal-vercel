// Local entry point only — Vercel uses api/index.js instead.
// Binds to 127.0.0.1 only, same as the local version. Still needs a
// PostgreSQL DATABASE_URL (Supabase); there is no local SQLite file
// in this version.
const app = require('./app');

const PORT = process.env.PORT || 3000;

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🚀 Server running on http://localhost:${PORT}`);
  console.log('📊 Default login: admin / admin123 (change immediately)');
  if (!process.env.DATABASE_URL) {
    console.log('⚠️  DATABASE_URL is not set — /api calls will return 503 until you set it (see .env.example)');
  }
  console.log('✅ API Server Ready\n');
});
