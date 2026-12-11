import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const dbPath = path.resolve(process.env.DB_PATH || './data/medikan.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('anime', 'novel', 'manga')),
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'plan' CHECK (status IN ('plan', 'progress', 'done', 'dropped')),
    progress INTEGER NOT NULL DEFAULT 0,
    total INTEGER,
    rating INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
    cover_url TEXT,
    note TEXT,
    position REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

db.exec('CREATE INDEX IF NOT EXISTS idx_items_type_status ON items (type, status, position);');

export const TYPES = ['anime', 'novel', 'manga'];
export const STATUSES = ['plan', 'progress', 'done', 'dropped'];

export function now() {
  return new Date().toISOString();
}

export function listItems({ type, status } = {}) {
  const clauses = [];
  const params = [];
  if (type) {
    clauses.push('type = ?');
    params.push(type);
  }
  if (status) {
    clauses.push('status = ?');
    params.push(status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM items ${where} ORDER BY position ASC, id ASC`)
    .all(...params);
}

export function getItem(id) {
  return db.prepare('SELECT * FROM items WHERE id = ?').get(id);
}

export function nextPosition(type, status) {
  const row = db
    .prepare('SELECT COALESCE(MAX(position), 0) AS max FROM items WHERE type = ? AND status = ?')
    .get(type, status);
  return Number(row.max) + 1;
}

export function createItem(data) {
  const timestamp = now();
  const result = db
    .prepare(
      `INSERT INTO items
        (type, title, status, progress, total, rating, cover_url, note, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.type,
      data.title,
      data.status,
      data.progress,
      data.total,
      data.rating,
      data.cover_url,
      data.note,
      data.position,
      timestamp,
      timestamp
    );
  return getItem(Number(result.lastInsertRowid));
}

export function updateItem(id, data) {
  const fields = [];
  const params = [];
  for (const key of ['type', 'title', 'status', 'progress', 'total', 'rating', 'cover_url', 'note', 'position']) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      fields.push(`${key} = ?`);
      params.push(data[key]);
    }
  }
  if (fields.length === 0) return getItem(id);
  fields.push('updated_at = ?');
  params.push(now());
  params.push(id);
  db.prepare(`UPDATE items SET ${fields.join(', ')} WHERE id = ?`).run(...params);
  return getItem(id);
}

export function deleteItem(id) {
  const result = db.prepare('DELETE FROM items WHERE id = ?').run(id);
  return result.changes > 0;
}
