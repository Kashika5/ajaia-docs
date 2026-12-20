// SQLite persistence using Node's built-in node:sqlite (no native build step).
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

const SEED_USERS = [
  { email: 'alice@ajaia.test', name: 'Alice Anderson' },
  { email: 'bob@ajaia.test', name: 'Bob Brown' },
  { email: 'carol@ajaia.test', name: 'Carol Chen' },
];
const SEED_PASSWORD = 'demo1234';

function openDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shares (
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('viewer','editor')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (document_id, user_id)
    );
  `);
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
    for (const u of SEED_USERS) ins.run(u.email, u.name, hashPassword(SEED_PASSWORD));
    const alice = db.prepare('SELECT id FROM users WHERE email = ?').get('alice@ajaia.test').id;
    db.prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)').run(
      alice,
      'Welcome to Ajaia Docs',
      '<h1>Welcome to Ajaia Docs</h1><p>This is a <strong>sample document</strong> owned by Alice. Try <em>formatting</em>, <u>underline</u>, lists, and sharing it with Bob.</p><ul><li>Bulleted item</li><li>Another item</li></ul>'
    );
  }
  return db;
}

module.exports = { openDb, hashPassword, verifyPassword, SEED_USERS, SEED_PASSWORD };
