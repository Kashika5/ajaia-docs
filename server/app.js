const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const { openDb, verifyPassword } = require('./db');
const { importFile, sanitize, ImportError, SUPPORTED, MAX_BYTES } = require('./importer');

const MAX_TITLE = 200;
const MAX_CONTENT = 2 * 1024 * 1024;

function createApp({ dbFile = ':memory:', secret = process.env.SESSION_SECRET || 'dev-secret-change-me' } = {}) {
  const db = openDb(dbFile);
  const app = express();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES } });

  app.use(express.json({ limit: '3mb' }));
  app.use(cookieParser());

  // ---- minimal signed-cookie sessions (demo-grade auth, documented in ARCHITECTURE.md) ----
  const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('hex');
  const makeToken = (userId) => `${userId}.${sign(String(userId))}`;
  function readToken(token) {
    if (!token || typeof token !== 'string') return null;
    const [id, sig] = token.split('.');
    if (!id || !sig) return null;
    const expected = sign(id);
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    return Number(id);
  }

  function requireAuth(req, res, next) {
    const id = readToken(req.cookies.session);
    const user = id && db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(id);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    req.user = user;
    next();
  }

  // Returns { doc, role } where role is 'owner' | 'editor' | 'viewer', or null if no access.
  function getAccess(docId, userId) {
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
    if (!doc) return null;
    if (doc.owner_id === userId) return { doc, role: 'owner' };
    const share = db.prepare('SELECT role FROM shares WHERE document_id = ? AND user_id = ?').get(docId, userId);
    return share ? { doc, role: share.role } : null;
  }

  // Loads the doc for :id and enforces a minimum role. 404 (not 403) when no access, to avoid leaking existence.
  const RANK = { viewer: 1, editor: 2, owner: 3 };
  const withDoc = (minRole) => (req, res, next) => {
    const id = Number(req.params.id);
    const access = Number.isInteger(id) ? getAccess(id, req.user.id) : null;
    if (!access) return res.status(404).json({ error: 'Document not found.' });
    if (RANK[access.role] < RANK[minRole]) return res.status(403).json({ error: `You need ${minRole} access to do this.` });
    req.doc = access.doc;
    req.role = access.role;
    next();
  };

  const present = (doc, role, ownerName) => ({
    id: doc.id,
    title: doc.title,
    content: doc.content,
    role,
    ownerId: doc.owner_id,
    ownerName,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  });

  function validateTitle(title) {
    if (typeof title !== 'string' || !title.trim()) return 'Title is required.';
    if (title.trim().length > MAX_TITLE) return `Title must be at most ${MAX_TITLE} characters.`;
    return null;
  }

  // ---------------- auth ----------------
  app.post('/api/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Email and password are required.' });
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase());
    if (!row || !verifyPassword(password, row.password_hash)) return res.status(401).json({ error: 'Invalid email or password.' });
    res.cookie('session', makeToken(row.id), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 3600 * 1000 });
    res.json({ user: { id: row.id, email: row.email, name: row.name } });
  });

  app.post('/api/logout', (req, res) => {
    res.clearCookie('session');
    res.json({ ok: true });
  });

  app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user }));

  // Public demo-account list so reviewers can sign in quickly (demo app only).
  app.get('/api/demo-users', (req, res) => {
    res.json({ users: db.prepare('SELECT email, name FROM users ORDER BY id').all(), password: 'demo1234' });
  });

  app.get('/api/config', (req, res) => res.json({ supportedUploads: SUPPORTED, maxUploadBytes: MAX_BYTES }));

  // ---------------- documents ----------------
  app.get('/api/documents', requireAuth, (req, res) => {
    const rows = db.prepare(`
      SELECT d.id, d.title, d.updated_at, d.owner_id, u.name AS owner_name,
             CASE WHEN d.owner_id = :uid THEN 'owner' ELSE s.role END AS role
      FROM documents d
      JOIN users u ON u.id = d.owner_id
      LEFT JOIN shares s ON s.document_id = d.id AND s.user_id = :uid
      WHERE d.owner_id = :uid OR s.user_id = :uid
      ORDER BY d.updated_at DESC, d.id DESC
    `).all({ uid: req.user.id });
    res.json({
      owned: rows.filter((r) => r.role === 'owner').map(listItem),
      shared: rows.filter((r) => r.role !== 'owner').map(listItem),
    });
  });
  const listItem = (r) => ({ id: r.id, title: r.title, role: r.role, ownerName: r.owner_name, updatedAt: r.updated_at });

  app.post('/api/documents', requireAuth, (req, res) => {
    const title = req.body && req.body.title !== undefined ? req.body.title : 'Untitled document';
    const err = validateTitle(title);
    if (err) return res.status(400).json({ error: err });
    const info = db.prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)').run(req.user.id, title.trim(), '');
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(present(doc, 'owner', req.user.name));
  });

  app.get('/api/documents/:id', requireAuth, withDoc('viewer'), (req, res) => {
    const owner = db.prepare('SELECT name FROM users WHERE id = ?').get(req.doc.owner_id);
    res.json(present(req.doc, req.role, owner.name));
  });

  // Update title and/or content. Editors and owners may edit; only owners may delete/share.
  app.patch('/api/documents/:id', requireAuth, withDoc('editor'), (req, res) => {
    const { title, content } = req.body || {};
    if (title === undefined && content === undefined) return res.status(400).json({ error: 'Nothing to update.' });
    let newTitle = req.doc.title;
    let newContent = req.doc.content;
    if (title !== undefined) {
      const err = validateTitle(title);
      if (err) return res.status(400).json({ error: err });
      newTitle = title.trim();
    }
    if (content !== undefined) {
      if (typeof content !== 'string') return res.status(400).json({ error: 'Content must be a string.' });
      if (content.length > MAX_CONTENT) return res.status(413).json({ error: 'Document is too large.' });
      newContent = sanitize(content);
    }
    db.prepare("UPDATE documents SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ?").run(newTitle, newContent, req.doc.id);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.doc.id);
    const owner = db.prepare('SELECT name FROM users WHERE id = ?').get(doc.owner_id);
    res.json(present(doc, req.role, owner.name));
  });

  app.delete('/api/documents/:id', requireAuth, withDoc('owner'), (req, res) => {
    db.prepare('DELETE FROM documents WHERE id = ?').run(req.doc.id);
    res.json({ ok: true });
  });

  // ---------------- upload / import ----------------
  // Upload creates a NEW editable document owned by the uploader.
  app.post('/api/documents/import', requireAuth, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 5 MB).' : 'Upload failed.' });
      next();
    });
  }, async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });
      const { title, html } = await importFile(req.file.originalname, req.file.buffer);
      const info = db.prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)').run(req.user.id, title.slice(0, MAX_TITLE), html);
      const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json(present(doc, 'owner', req.user.name));
    } catch (e) {
      next(e);
    }
  });

  // ---------------- sharing ----------------
  app.get('/api/documents/:id/shares', requireAuth, withDoc('owner'), (req, res) => {
    const shares = db.prepare(`
      SELECT u.id AS userId, u.email, u.name, s.role
      FROM shares s JOIN users u ON u.id = s.user_id
      WHERE s.document_id = ? ORDER BY u.name
    `).all(req.doc.id);
    res.json({ shares });
  });

  app.put('/api/documents/:id/shares', requireAuth, withDoc('owner'), (req, res) => {
    const { email, role } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) return res.status(400).json({ error: 'Email is required.' });
    if (!['viewer', 'editor'].includes(role)) return res.status(400).json({ error: 'Role must be "viewer" or "editor".' });
    const target = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(email.trim().toLowerCase());
    if (!target) return res.status(404).json({ error: 'No user with that email.' });
    if (target.id === req.doc.owner_id) return res.status(400).json({ error: 'You already own this document.' });
    db.prepare(`INSERT INTO shares (document_id, user_id, role) VALUES (?, ?, ?)
                ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role`).run(req.doc.id, target.id, role);
    res.json({ share: { userId: target.id, email: target.email, name: target.name, role } });
  });

  app.delete('/api/documents/:id/shares/:userId', requireAuth, withDoc('owner'), (req, res) => {
    db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?').run(req.doc.id, Number(req.params.userId));
    res.json({ ok: true });
  });

  // ---------------- static frontend ----------------
  app.use('/vendor/quill', express.static(path.join(path.dirname(require.resolve('quill/package.json')), 'dist')));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ImportError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  app.locals.db = db;
  return app;
}

module.exports = { createApp };
