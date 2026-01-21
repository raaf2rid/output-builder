// Simple Express server that serves the PDF inspector UI and handles uploads
require('dotenv').config();

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

const ROOT_DIR = __dirname;
const PUBLIC_ROOT = path.join(ROOT_DIR, 'public');
const ANGULAR_DIR = path.join(PUBLIC_ROOT, 'browser');
const UPLOAD_BASE = process.env.VERCEL ? path.join('/tmp') : ROOT_DIR;
const UPLOAD_DIR = path.join(UPLOAD_BASE, 'uploads');
const CONVERTED_DIR = path.join(UPLOAD_DIR, 'converted');

// Ensure required directories exist
fs.mkdirSync(PUBLIC_ROOT, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(CONVERTED_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.pdf';
    const suffix = crypto.randomBytes(3).toString('hex');
    cb(null, `${Date.now()}-${suffix}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
  fileFilter: (_req, file, cb) => {
    const allowed = ['.pdf', '.png', '.jpg', '.jpeg'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      cb(new Error('Only PDF and image uploads are allowed.'));
    } else {
      cb(null, true);
    }
  },
});

app.use(express.json());
app.use(express.static(PUBLIC_ROOT));
app.use(express.static(ANGULAR_DIR));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use('/uploads/converted', express.static(CONVERTED_DIR));
app.use('/formio', express.static(path.join(ROOT_DIR, 'formio')));

app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  res.json({
    fileId: req.file.filename,
    url: `/uploads/${req.file.filename}`,
    originalName: req.file.originalname,
    size: req.file.size,
  });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

// Fallback to the SPA entrypoint for non-API routes
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(ANGULAR_DIR, 'index.html'));
});

// Basic error handler to keep responses clean
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Upload failed.' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`PDF Inspect running at http://localhost:${PORT}`);
  });
}

module.exports = app;
