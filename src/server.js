import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import crypto from 'node:crypto';
import {
  TYPES,
  STATUSES,
  listItems,
  getItem,
  createItem,
  updateItem,
  deleteItem,
  nextPosition,
} from './db.js';

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const PORT = Number(process.env.PORT || 8787);
const EMBED_ALLOWED_ORIGINS = (process.env.EMBED_ALLOWED_ORIGINS || '*').trim() || '*';

if (!ADMIN_TOKEN) {
  console.warn('[medikan] WARNING: ADMIN_TOKEN が未設定です。書き込み系 API はすべて拒否されます。');
}

class ValidationError extends Error {}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function requireAdmin(c) {
  if (!ADMIN_TOKEN) {
    return c.json({ error: 'ADMIN_TOKEN が設定されていないため書き込みできません' }, 503);
  }
  const header = c.req.header('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || !safeEqual(match[1], ADMIN_TOKEN)) {
    return c.json({ error: '認証に失敗しました' }, 401);
  }
  return null;
}

function asInteger(value, label, { min = 0, max = 1_000_000, nullable = false } = {}) {
  if (value === null || value === undefined || value === '') {
    if (nullable) return null;
    throw new ValidationError(`${label}は必須です`);
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new ValidationError(`${label}は ${min}〜${max} の整数で指定してください`);
  }
  return num;
}

function asNumber(value, label, { nullable = false } = {}) {
  if (value === null || value === undefined || value === '') {
    if (nullable) return null;
    throw new ValidationError(`${label}は必須です`);
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    throw new ValidationError(`${label}は数値で指定してください`);
  }
  return num;
}

function asTitle(value) {
  if (typeof value !== 'string') throw new ValidationError('タイトルは必須です');
  const title = value.trim();
  if (!title) throw new ValidationError('タイトルは必須です');
  if (title.length > 200) throw new ValidationError('タイトルは200文字以内で指定してください');
  return title;
}

function asCoverUrl(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError('表紙URLが不正です');
  const url = value.trim();
  if (!url) return null;
  if (url.length > 2000) throw new ValidationError('表紙URLが長すぎます');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new ValidationError('表紙URLは http(s) の URL で指定してください');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('表紙URLは http(s) の URL で指定してください');
  }
  return url;
}

function asNote(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError('メモが不正です');
  if (value.length > 5000) throw new ValidationError('メモは5000文字以内で指定してください');
  return value;
}

function asType(value) {
  if (!TYPES.includes(value)) {
    throw new ValidationError(`type は ${TYPES.join(' / ')} のいずれかです`);
  }
  return value;
}

function asStatus(value) {
  if (!STATUSES.includes(value)) {
    throw new ValidationError(`status は ${STATUSES.join(' / ')} のいずれかです`);
  }
  return value;
}

function parseCreate(body) {
  if (!body || typeof body !== 'object') throw new ValidationError('リクエストボディが不正です');
  const type = asType(body.type);
  const status = body.status === undefined ? 'plan' : asStatus(body.status);
  return {
    type,
    title: asTitle(body.title),
    status,
    progress: body.progress === undefined || body.progress === null || body.progress === '' ? 0 : asInteger(body.progress, 'progress'),
    total: asInteger(body.total, 'total', { nullable: true }),
    rating: body.rating === null || body.rating === undefined || body.rating === ''
      ? null
      : asInteger(body.rating, 'rating', { min: 1, max: 5 }),
    cover_url: asCoverUrl(body.cover_url),
    note: asNote(body.note),
    position: body.position === undefined || body.position === null
      ? nextPosition(type, status)
      : asNumber(body.position, 'position'),
  };
}

function parseUpdate(body) {
  if (!body || typeof body !== 'object') throw new ValidationError('リクエストボディが不正です');
  const data = {};
  if (body.type !== undefined) data.type = asType(body.type);
  if (body.title !== undefined) data.title = asTitle(body.title);
  if (body.status !== undefined) data.status = asStatus(body.status);
  if (body.progress !== undefined) data.progress = asInteger(body.progress, 'progress');
  if (body.total !== undefined) data.total = asInteger(body.total, 'total', { nullable: true });
  if (body.rating !== undefined) {
    data.rating = body.rating === null || body.rating === ''
      ? null
      : asInteger(body.rating, 'rating', { min: 1, max: 5 });
  }
  if (body.cover_url !== undefined) data.cover_url = asCoverUrl(body.cover_url);
  if (body.note !== undefined) data.note = asNote(body.note);
  if (body.position !== undefined) data.position = asNumber(body.position, 'position');
  return data;
}

const app = new Hono();

app.use('*', async (c, next) => {
  const frameAncestors = c.req.path === '/embed'
    ? (EMBED_ALLOWED_ORIGINS === '*' ? '*' : EMBED_ALLOWED_ORIGINS.split(/\s+/).filter(Boolean).join(' '))
    : "'self'";
  c.header('Content-Security-Policy', `frame-ancestors ${frameAncestors}`);
  c.header('X-Content-Type-Options', 'nosniff');
  await next();
});

app.get('/api/items', (c) => {
  const type = c.req.query('type');
  const status = c.req.query('status');
  try {
    if (type) asType(type);
    if (status) asStatus(status);
  } catch (err) {
    return c.json({ error: err.message }, 400);
  }
  return c.json(listItems({ type, status }));
});

app.post('/api/items', async (c) => {
  const auth = requireAdmin(c);
  if (auth) return auth;
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'JSON ボディが不正です' }, 400);
  }
  try {
    return c.json(createItem(parseCreate(body)), 201);
  } catch (err) {
    if (err instanceof ValidationError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

app.patch('/api/items/:id', async (c) => {
  const auth = requireAdmin(c);
  if (auth) return auth;
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'ID が不正です' }, 400);
  if (!getItem(id)) return c.json({ error: 'アイテムが見つかりません' }, 404);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'JSON ボディが不正です' }, 400);
  }
  try {
    return c.json(updateItem(id, parseUpdate(body)));
  } catch (err) {
    if (err instanceof ValidationError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

app.delete('/api/items/:id', (c) => {
  const auth = requireAdmin(c);
  if (auth) return auth;
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'ID が不正です' }, 400);
  if (!deleteItem(id)) return c.json({ error: 'アイテムが見つかりません' }, 404);
  return c.json({ ok: true });
});

app.post('/api/items/:id/move', async (c) => {
  const auth = requireAdmin(c);
  if (auth) return auth;
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'ID が不正です' }, 400);
  const item = getItem(id);
  if (!item) return c.json({ error: 'アイテムが見つかりません' }, 404);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'JSON ボディが不正です' }, 400);
  }
  try {
    const status = asStatus(body?.status);
    const position = body?.position === undefined || body?.position === null
      ? nextPosition(item.type, status)
      : asNumber(body.position, 'position');
    return c.json(updateItem(id, { status, position }));
  } catch (err) {
    if (err instanceof ValidationError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

app.get('/', serveStatic({ path: './public/index.html' }));
app.get('/embed', serveStatic({ path: './public/embed.html' }));
app.use('/*', serveStatic({ root: './public' }));

app.notFound((c) => c.json({ error: 'Not Found' }, 404));

app.onError((err, c) => {
  console.error('[medikan]', err);
  return c.json({ error: 'サーバーエラーが発生しました' }, 500);
});

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`[medikan] http://localhost:${info.port} で起動しました`);
  if (!ADMIN_TOKEN) {
    console.warn('[medikan] ADMIN_TOKEN 未設定のため、書き込みは無効です。');
  }
});
