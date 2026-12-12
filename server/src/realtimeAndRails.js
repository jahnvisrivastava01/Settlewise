import { EventEmitter } from 'node:events';
import jwt from 'jsonwebtoken';
import {
  toPaise,
  fromPaise,
  simplifyDebtsPaise,
  detectSpendingOutlier
} from './utils/financeEngine.js';

export const groupBus = new EventEmitter();
groupBus.setMaxListeners(200);

export function broadcastGroupEvent(groupId, type, payload = {}) {
  if (!groupId) return;
  groupBus.emit(`group:${groupId}`, {
    type,
    groupId,
    timestamp: new Date().toISOString(),
    ...payload
  });
}

export function createRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const recent = (hits.get(key) || []).filter(ts => now - ts < windowMs);
    if (recent.length >= max) {
      return res.status(429).json({ error: 'Too many requests — please wait a moment.' });
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

let cachedSplitCol = null;
async function getExpenseSplitColumn(pool) {
  if (cachedSplitCol !== null) return cachedSplitCol;
  const colRes = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_name = 'expense_splits'
       AND column_name IN ('share_amount', 'amount', 'owed_amount', 'share')
     LIMIT 1`
  );
  cachedSplitCol = colRes.rows[0]?.column_name || '';
  return cachedSplitCol;
}

// Register BEFORE app.use('/api', auth) so EventSource ?token= works without custom headers
export function registerSseStream(app, pool) {
  app.get('/api/groups/:groupId/stream', async (req, res) => {
    try {
      const rawToken = String(req.query.token || '');
      if (!rawToken) return res.status(401).json({ error: 'Missing stream token.' });
      const decoded = jwt.verify(rawToken, process.env.JWT_SECRET);

      const { groupId } = req.params;
      const memberCheck = await pool.query(
        'SELECT 1 FROM group_memberships WHERE group_id = $1 AND user_id = $2',
        [groupId, decoded.id]
      );
      if (!memberCheck.rowCount) return res.status(403).json({ error: 'Not a group member.' });

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const send = event => res.write(`data: ${JSON.stringify(event)}\n\n`);
      send({ type: 'connected', groupId, timestamp: new Date().toISOString() });

      const listener = event => send(event);
      groupBus.on(`group:${groupId}`, listener);

      const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
      req.on('close', () => {
        clearInterval(heartbeat);
        groupBus.off(`group:${groupId}`, listener);
      });
    } catch {
      res.status(401).json({ error: 'Invalid stream token.' });
    }
  });
}

export function registerRealtimeAndRails(app, pool, auth) {
  app.get('/api/users/me/upi', auth, async (req, res) => {
    try {
      const r = await pool.query('SELECT id, name, email, upi_id FROM users WHERE id = $1', [req.user.id]);
      res.json(r.rows[0] || {});
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.patch('/api/users/me/upi', auth, async (req, res) => {
    try {
      const upiId = String(req.body.upiId || '').trim().toLowerCase();
      if (upiId && !/^[a-z0-9._-]{2,256}@[a-z]{2,64}$/i.test(upiId)) {
        return res.status(400).json({ error: 'Enter a valid UPI ID (e.g. name@okaxis or user@ybl).' });
      }
      const r = await pool.query(
        'UPDATE users SET upi_id = $1 WHERE id = $2 RETURNING id, name, email, upi_id',
        [upiId || null, req.user.id]
      );
      res.json(r.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/groups/:groupId/upi-balances', auth, async (req, res) => {
    try {
      const { groupId } = req.params;
      const membersRes = await pool.query(
        `SELECT u.id, u.name, u.email, u.upi_id, gm.role
         FROM group_memberships gm
         JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = $1`,
        [groupId]
      );

      const paidRes = await pool.query(
        'SELECT paid_by, COALESCE(SUM(amount), 0) AS paid FROM expenses WHERE group_id = $1 GROUP BY paid_by',
        [groupId]
      );

      const splitCol = await getExpenseSplitColumn(pool);
      const owedMap = new Map();

      if (splitCol) {
        const owedRes = await pool.query(
          `SELECT es.user_id, COALESCE(SUM(es.${splitCol}), 0) AS owed
           FROM expense_splits es
           JOIN expenses e ON e.id = es.expense_id
           WHERE e.group_id = $1
           GROUP BY es.user_id`,
          [groupId]
        );
        for (const r of owedRes.rows) {
          owedMap.set(r.user_id, toPaise(r.owed));
        }
      } else {
        // Fallback if expense_splits table isn't populated: derive equal shares from split_among
        const expRows = await pool.query(
          'SELECT amount, split_among FROM expenses WHERE group_id = $1',
          [groupId]
        );
        for (const e of expRows.rows) {
          const list = e.split_among || [];
          if (!list.length) continue;
          const totalP = toPaise(e.amount);
          const base = Math.floor(totalP / list.length);
          let rem = totalP - base * list.length;
          for (const uid of list) {
            owedMap.set(uid, (owedMap.get(uid) || 0) + base + (rem > 0 ? 1 : 0));
            if (rem > 0) rem -= 1;
          }
        }
      }

      const settledOutRes = await pool.query(
        "SELECT from_user, COALESCE(SUM(amount), 0) AS out_amt FROM settlements WHERE group_id = $1 AND status = 'settled' GROUP BY from_user",
        [groupId]
      );
      const settledInRes = await pool.query(
        "SELECT to_user, COALESCE(SUM(amount), 0) AS in_amt FROM settlements WHERE group_id = $1 AND status = 'settled' GROUP BY to_user",
        [groupId]
      );

      const paidMap = new Map(paidRes.rows.map(r => [r.paid_by, toPaise(r.paid)]));
      const outMap = new Map(settledOutRes.rows.map(r => [r.from_user, toPaise(r.out_amt)]));
      const inMap = new Map(settledInRes.rows.map(r => [r.to_user, toPaise(r.in_amt)]));

      let invariantSumPaise = 0;
      const balances = membersRes.rows.map(m => {
        const paidPaise = paidMap.get(m.id) || 0;
        const owedPaise = owedMap.get(m.id) || 0;
        const netPaise = paidPaise - owedPaise + (outMap.get(m.id) || 0) - (inMap.get(m.id) || 0);
        invariantSumPaise += netPaise;
        return {
          id: m.id,
          name: m.name,
          email: m.email,
          upi_id: m.upi_id || '',
          role: m.role,
          total_paid: fromPaise(paidPaise),
          total_owed: fromPaise(owedPaise),
          netPaise,
          net: fromPaise(netPaise)
        };
      });

      const transfers = simplifyDebtsPaise(
        balances.map(b => ({
          userId: b.id,
          name: b.name,
          upiId: b.upi_id,
          netPaise: b.netPaise
        }))
      );

      res.json({
        balances,
        transfers,
        ledgerBalanced: Math.abs(invariantSumPaise) <= 1
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Could not compute UPI balances.' });
    }
  });

  app.get('/api/groups/:groupId/export.csv', auth, async (req, res) => {
    try {
      const { groupId } = req.params;
      const expRes = await pool.query(
        `SELECT e.created_at, e.title, e.merchant, e.category, e.split_method, e.amount, u.name AS paid_by
         FROM expenses e
         LEFT JOIN users u ON u.id = e.paid_by
         WHERE e.group_id = $1
         ORDER BY e.created_at DESC`,
        [groupId]
      );

      const escapeCsv = val => `"${String(val ?? '').replaceAll('"', '""')}"`;
      const header = ['Date', 'Title', 'Merchant', 'Category', 'Split Method', 'Paid By', 'Amount (INR)'];
      const rows = expRes.rows.map(r => [
        new Date(r.created_at).toISOString().slice(0, 10),
        r.title,
        r.merchant || '',
        r.category || 'Other',
        r.split_method || 'equal',
        r.paid_by || '',
        Number(r.amount || 0).toFixed(2)
      ]);

      const csv = [header, ...rows].map(line => line.map(escapeCsv).join(',')).join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="settlewise-statement-${groupId}.csv"`);
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Could not export CSV.' });
    }
  });

  app.post('/api/groups/:groupId/outlier-check', auth, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { amount } = req.body;
      const r = await pool.query('SELECT amount FROM expenses WHERE group_id = $1', [groupId]);
      const stats = detectSpendingOutlier(
        r.rows.map(x => Number(x.amount)),
        Number(amount || 0)
      );
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Outlier check failed.' });
    }
  });

  // Delete Mistaken Expense (Group Admin or Original Payer) + Immutable Audit Log
  app.delete('/api/expenses/:expenseId', auth, async (req, res) => {
    const client = await pool.connect();
    try {
      const { expenseId } = req.params;
      await client.query('BEGIN');

      const expRes = await client.query(
        `SELECT e.id, e.group_id, e.workspace_id, e.title, e.amount, e.paid_by
         FROM expenses e
         WHERE e.id = $1`,
        [expenseId]
      );
      if (!expRes.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Expense not found.' });
      }
      const exp = expRes.rows[0];

      const roleRes = await client.query(
        'SELECT role FROM group_memberships WHERE group_id = $1 AND user_id = $2',
        [exp.group_id, req.user.id]
      );
      const role = roleRes.rows[0]?.role;
      if (!role || role === 'viewer' || (role !== 'admin' && exp.paid_by !== req.user.id)) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Only a group Admin or the member who paid can delete this expense.'
        });
      }

      await client.query('DELETE FROM expense_splits WHERE expense_id = $1', [expenseId]).catch(() => {});
      await client.query('DELETE FROM expenses WHERE id = $1', [expenseId]);

      const actorRes = await client.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
      const actorName = actorRes.rows[0]?.name || 'Member';

      await client.query(
        `INSERT INTO audit_logs(workspace_id, group_id, actor_id, action, message, metadata)
         VALUES ($1, $2, $3, 'expense_deleted', $4, $5)`,
        [
          exp.workspace_id,
          exp.group_id,
          req.user.id,
          `${actorName} deleted expense "${exp.title}" (₹${Number(exp.amount).toFixed(2)})`,
          { expenseId: exp.id, title: exp.title, amount: exp.amount }
        ]
      );

      await client.query('COMMIT');
      broadcastGroupEvent(exp.group_id, 'expense_deleted', { expenseId });
      res.json({ ok: true });
    } catch (err) {
      await client.query('ROLLBACK');
      res.status(500).json({ error: err.message || 'Could not delete expense.' });
    } finally {
      client.release();
    }
  });
}