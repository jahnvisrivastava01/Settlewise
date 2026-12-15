import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { createWorker } from 'tesseract.js';
import 'dotenv/config';
import { pool } from './db.js';
import { auth } from './middleware/auth.js';
import { firebaseAuth } from './firebaseAdmin.js';
import { simplifyDebts } from './utils/simplifyDebts.js';
import { registerAdvancedRoutes } from './advancedRoutes.js';
import {
  registerSseStream,
  registerRealtimeAndRails,
  broadcastGroupEvent,
  createRateLimiter
} from './realtimeAndRails.js';

const authLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });
const ocrLimiter = createRateLimiter({ windowMs: 60_000, max: 12 });

const app = express();

// Render runs behind a proxy; needed for correct client IPs (rate limiting)
app.set('trust proxy', 1);

// ---- CORS ----
// CLIENT_ORIGIN can be a comma-separated list, e.g.
// https://your-app.vercel.app,http://localhost:5173
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map(o => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const corsOptions = {
  origin(origin, cb) {
    // allow requests with no Origin (curl, health checks, server-to-server)
    if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
      return cb(null, true);
    }
    console.warn(`CORS blocked origin: ${origin}. Allowed: ${allowedOrigins.join(', ')}`);
    return cb(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key']
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions)); // handle preflight for all routes

app.use(express.json());

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const tokenFor = u => jwt.sign({ id: u.id, email: u.email }, process.env.JWT_SECRET, { expiresIn: '7d' });

// Firebase ID Token -> PostgreSQL User + Workspace Sync
app.post('/api/auth/firebase', authLimiter, async (req, res) => {
  try {
    const { idToken, name: providedName } = req.body;
    if (!idToken) return res.status(400).json({ error: 'Firebase ID token is required.' });

    const decoded = await firebaseAuth.verifyIdToken(idToken);
    const email = String(decoded.email || '').toLowerCase().trim();
    if (!email) return res.status(400).json({ error: 'Firebase account has no email address.' });

    const displayName = (providedName || decoded.name || email.split('@')[0]).trim();

    let existing = await pool.query('SELECT id, name, email FROM users WHERE email = $1', [email]);
    let user = existing.rows[0];

    if (!user) {
      const placeholderHash = await bcrypt.hash(`firebase:${decoded.uid}:${Date.now()}`, 10);
      const created = await pool.query(
        'INSERT INTO users(name, email, password_hash) VALUES($1, $2, $3) RETURNING id, name, email',
        [displayName, email, placeholderHash]
      );
      user = created.rows[0];

      const ws = await pool.query(
        'INSERT INTO workspaces(name, created_by) VALUES($1, $2) RETURNING id',
        [`${displayName.split(' ')[0]}'s Workspace`, user.id]
      );
      await pool.query(
        "INSERT INTO memberships(workspace_id, user_id, role) VALUES($1, $2, 'owner')",
        [ws.rows[0].id, user.id]
      );
    }

    res.json({ token: tokenFor(user), user });
  } catch (err) {
    console.error('Firebase auth error:', err.message);
    res.status(401).json({ error: err.message || 'Firebase authentication failed.' });
  }
});

app.get('/api/health', (_, res) => res.json({ status: 'ok' }));

// Register SSE stream BEFORE auth middleware so EventSource ?token= works without custom headers
registerSseStream(app, pool);

app.use('/api', auth);

// Owner-only Workspace Delete / Archive (preserves audit_logs)
app.delete('/api/workspaces/:workspaceId', async (req, res) => {
  try {
    const { workspaceId } = req.params;

    const roleCheck = await pool.query(
      'SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, req.user.id]
    );
    if (!roleCheck.rowCount || roleCheck.rows[0].role !== 'owner') {
      return res.status(403).json({ error: 'Only the workspace owner can delete this workspace.' });
    }

    const countCheck = await pool.query(
      'SELECT COUNT(*)::int AS total FROM memberships WHERE user_id = $1',
      [req.user.id]
    );
    if (countCheck.rows[0].total <= 1) {
      return res.status(400).json({ error: 'You cannot delete your only remaining workspace.' });
    }

    await pool.query('UPDATE groups SET is_archived = TRUE WHERE workspace_id = $1', [workspaceId]);
    await pool.query('DELETE FROM memberships WHERE workspace_id = $1', [workspaceId]);

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not delete workspace.' });
  }
});

app.get('/api/groups', async (req, res) => {
  const r = await pool.query(
    `SELECT g.*, gm.role AS my_role, w.name AS workspace_name
     FROM groups g
     JOIN workspaces w ON w.id = g.workspace_id
     JOIN memberships m ON m.workspace_id = g.workspace_id
     JOIN group_memberships gm ON gm.group_id = g.id AND gm.user_id = m.user_id
     WHERE m.user_id = $1 AND COALESCE(g.is_archived, FALSE) = FALSE
     ORDER BY g.created_at DESC`,
    [req.user.id]
  );
  res.json(r.rows);
});

app.post('/api/groups', async (req, res) => {
  const { name, emoji = '✦', workspaceId } = req.body;
  const m = await pool.query(
    "SELECT workspace_id FROM memberships WHERE user_id=$1 AND workspace_id=$2 AND role IN ('owner','admin','member')",
    [req.user.id, workspaceId]
  );
  if (!m.rowCount) return res.status(403).json({ error: 'Workspace membership required.' });
  const r = await pool.query(
    'INSERT INTO groups(workspace_id,name,emoji) VALUES($1,$2,$3) RETURNING *',
    [workspaceId, name, emoji]
  );
  await pool.query(
    "INSERT INTO group_memberships(group_id,user_id,role) VALUES($1,$2,'admin') ON CONFLICT DO NOTHING",
    [r.rows[0].id, req.user.id]
  );
  const uRes = await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
  const actorName = uRes.rows[0]?.name || 'Member';
  await pool.query(
    `INSERT INTO audit_logs(workspace_id, group_id, actor_id, action, message, metadata)
     VALUES ($1, $2, $3, 'group_created', $4, $5)`,
    [workspaceId, r.rows[0].id, req.user.id, `${actorName} created group "${name}"`, { groupId: r.rows[0].id }]
  );
  broadcastGroupEvent(r.rows[0].id, 'group_created');
  res.status(201).json({ ...r.rows[0], my_role: 'admin' });
});

app.get('/api/expenses', async (req, res) => {
  const r = await pool.query(
    `SELECT e.*, u.name AS paid_by_name
     FROM expenses e
     JOIN memberships m ON m.workspace_id = e.workspace_id
     JOIN group_memberships gm ON gm.group_id = e.group_id AND gm.user_id = m.user_id
     LEFT JOIN users u ON u.id = e.paid_by
     WHERE m.user_id = $1 AND e.group_id = $2
     ORDER BY e.created_at DESC`,
    [req.user.id, req.query.groupId]
  );
  res.json(r.rows);
});

app.post('/api/expenses', async (req, res) => {
  const { groupId, title, amount, paidBy, splitAmong, category = 'Other', workspaceId } = req.body;
  const m = await pool.query(
    'SELECT gm.role FROM group_memberships gm JOIN groups g ON g.id=gm.group_id WHERE gm.user_id=$1 AND gm.group_id=$2 AND g.workspace_id=$3',
    [req.user.id, groupId, workspaceId]
  );
  if (!m.rowCount || m.rows[0].role === 'viewer') return res.status(403).json({ error: 'Not permitted to add expenses.' });
  const r = await pool.query(
    'INSERT INTO expenses(workspace_id,group_id,title,amount,paid_by,split_among,category) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [workspaceId, groupId, title, amount, paidBy, splitAmong, category]
  );
  broadcastGroupEvent(groupId, 'expense_added');
  res.status(201).json(r.rows[0]);
});

app.get('/api/groups/:groupId/settlements', async (req, res) => {
  const g = await pool.query('SELECT workspace_id FROM groups WHERE id=$1', [req.params.groupId]);
  if (!g.rowCount) return res.status(404).json({ error: 'Group not found.' });
  const m = await pool.query('SELECT 1 FROM memberships WHERE user_id=$1 AND workspace_id=$2', [req.user.id, g.rows[0].workspace_id]);
  if (!m.rowCount) return res.status(403).json({ error: 'Forbidden.' });
  const e = await pool.query('SELECT paid_by,amount,split_among FROM expenses WHERE group_id=$1', [req.params.groupId]);
  const b = new Map();
  for (const x of e.rows) {
    const amount = Number(x.amount);
    const n = x.split_among.length;
    if (!b.has(x.paid_by)) b.set(x.paid_by, 0);
    b.set(x.paid_by, b.get(x.paid_by) + amount);
    for (const id of x.split_among) {
      if (!b.has(id)) b.set(id, 0);
      b.set(id, b.get(id) - amount / n);
    }
  }
  const ids = [...b.keys()];
  const u = await pool.query('SELECT id,name FROM users WHERE id=ANY($1::uuid[])', [ids]);
  res.json(simplifyDebts(u.rows.map(x => ({ userId: x.id, name: x.name, net: b.get(x.id) }))));
});

app.post('/api/receipts/ocr', ocrLimiter, upload.single('receipt'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a receipt image.' });
  let worker;
  try {
    worker = await createWorker('eng');
    const { data } = await worker.recognize(req.file.buffer);
    const text = data.text || '';
    const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const totalLine = lines.find(x => /grand\s*total|total\s*due|amount\s*payable|net\s*amount|total/i.test(x));
    const total = totalLine?.match(/([0-9,]+\.\d{2})/);
    const date = text.match(/\b(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}|\d{4}-\d{2}-\d{2})\b/);
    const taxes = lines.filter(x => /gst|cgst|sgst|igst|tax/i.test(x));
    const deliveryLine = lines.find(x => /delivery|packaging|shipping|handling/i.test(x));
    const delivery = deliveryLine?.match(/([0-9,]+\.\d{2})/);
    const items = lines.filter(
      x => /[0-9]+\s*[x×]?.+[0-9]+\.\d{2}/.test(x) && !/total|tax|gst|cgst|sgst|delivery|change|cash|card/i.test(x)
    );
    res.json({
      text,
      confidence: data.confidence,
      requiresReview: true,
      fields: {
        merchant: lines.find(x => /[a-zA-Z]{3,}/.test(x) && !/invoice|receipt|bill no|tax invoice/i.test(x)) || '',
        date: date?.[1] || '',
        items: items.map(line => {
          const priceMatch = line.match(/[0-9,]+\.\d{2}/g) || ['0'];
          const amount = Number(priceMatch.slice(-1)[0].replace(/,/g, ''));
          const qtyMatch = line.match(/^(\d+)\s*[x×]?\s+/i);
          const quantity = qtyMatch ? Number(qtyMatch[1]) : 1;
          const description = line.replace(/^\d+\s*[x×]?\s+/i, '').replace(/[0-9,]+\.\d{2}.*$/, '').trim() || line;
          return { description, quantity, amount: quantity > 1 ? Number((amount / quantity).toFixed(2)) : amount };
        }),
        taxes,
        delivery: delivery ? Number(delivery[1].replace(/,/g, '')) : 0,
        total: total ? Number(total[1].replace(/,/g, '')) : null
      }
    });
  } catch {
    res.status(500).json({ error: 'OCR could not read this image.' });
  } finally {
    await worker?.terminate();
  }
});

registerAdvancedRoutes(app, pool, auth);
registerRealtimeAndRails(app, pool, auth);

// Last-resort error handler so crashes return JSON instead of hanging
app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

// Ensure required expense columns exist in production PostgreSQL on startup
// Full production schema sync (fixes legacy NOT NULL constraints & missing columns across all tables)
await pool.query(`
  -- 1. Expenses table & legacy NOT NULL cleanup
  ALTER TABLE expenses
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS merchant TEXT,
    ADD COLUMN IF NOT EXISTS expense_date DATE DEFAULT CURRENT_DATE,
    ADD COLUMN IF NOT EXISTS split_method TEXT DEFAULT 'equal',
    ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS delivery_amount NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS amount_paise BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS notes TEXT;

  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='expenses' AND column_name='split_among') THEN
      ALTER TABLE expenses ALTER COLUMN split_among DROP NOT NULL;
    END IF;
  END $$;

  -- 2. Expense splits table & legacy share_amount NOT NULL fix
  CREATE TABLE IF NOT EXISTS expense_splits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id UUID REFERENCES expenses(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    amount_paise BIGINT DEFAULT 0,
    percentage NUMERIC(6,2)
  );

  ALTER TABLE expense_splits
    ADD COLUMN IF NOT EXISTS amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS amount_paise BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS percentage NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS share_amount NUMERIC(12,2) DEFAULT 0;

  ALTER TABLE expense_splits ALTER COLUMN share_amount DROP NOT NULL;
  ALTER TABLE expense_splits ALTER COLUMN share_amount SET DEFAULT 0;

  -- 3. Expense items table (Itemized & OCR splits)
  CREATE TABLE IF NOT EXISTS expense_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id UUID REFERENCES expenses(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    quantity INT DEFAULT 1,
    unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
    assigned_to UUID[] DEFAULT '{}'
  );

  ALTER TABLE expense_items
    ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS quantity INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS unit_price NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS assigned_to UUID[] DEFAULT '{}';

  -- 4. Settlements table
  CREATE TABLE IF NOT EXISTS settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    group_id UUID REFERENCES groups(id) ON DELETE CASCADE,
    from_user UUID REFERENCES users(id) ON DELETE CASCADE,
    to_user UUID REFERENCES users(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    amount_paise BIGINT DEFAULT 0,
    method TEXT DEFAULT 'upi',
    reference TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  ALTER TABLE settlements
    ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS amount_paise BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS method TEXT DEFAULT 'upi',
    ADD COLUMN IF NOT EXISTS reference TEXT,
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;

  -- 5. Idempotency keys & Audit logs
  CREATE TABLE IF NOT EXISTS idempotency_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    idem_key TEXT NOT NULL,
    route TEXT NOT NULL,
    status_code INT NOT NULL DEFAULT 201,
    response_body JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, idem_key, route)
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID,
    group_id UUID,
    actor_id UUID,
    action TEXT NOT NULL,
    message TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  -- 6. Users UPI & Groups archive columns
  ALTER TABLE users ADD COLUMN IF NOT EXISTS upi_id TEXT;
  ALTER TABLE groups ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT FALSE;
`).catch(err => console.warn('Schema sync note:', err.message));

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`SettleWise API running on ${PORT}`));