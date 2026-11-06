// Photo uploads on Vercel — replaces multer disk storage.
//
// The local version saved photos to ./public/uploads/ on disk. Vercel's
// filesystem is ephemeral, so a file written in one request would not
// reliably exist in the next, and /uploads/ would not serve it.
// Instead photos are kept in memory (max 5 MB, images only) and stored
// in PostgreSQL as a data URL (data:image/...;base64,...) in the same
// received_photo / execution_photo / deployment_photo columns the
// frontend already links to — so "View Receipt" / "View Deployment
// Photo" keep working, with no extra storage service to set up.
// Trade-off: photos add to database size. If that becomes a problem,
// move them to Supabase Storage later and store only the URL.
const multer = require('multer');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  },
});

/** Turn a multer memory file into a data URL string, or null. */
function fileToDataUrl(file) {
  if (!file || !file.buffer) return null;
  return `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
}

module.exports = { upload, fileToDataUrl };
