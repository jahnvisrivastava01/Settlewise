import { calculateSplits, simplifyDebts } from './utils/finance.js';

const formatINR = val => `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function registerAdvancedRoutes(app, pool, auth) {
  const access = async (userId, groupId) => {
    const result = await pool.query(
      `SELECT gm.role, g.workspace_id, g.name AS group_name
       FROM group_memberships gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1 AND gm.group_id = $2`,
      [userId, groupId]
    );
    return result.rows[0] || null;
  };

  const getActorName = async (db, userId) => {
    const res = await db.query('SELECT name FROM users WHERE id = $1', [userId]);
    return res.rows[0]?.name || 'A member';
  };

  const log = (workspaceId, groupId, actorId, action, message, metadata = {}) =>
    pool.query(
      `INSERT INTO audit_logs
       (workspace_id, group_id, actor_id, action, message, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [workspaceId, groupId, actorId, action, message, metadata]
    );

  app.get('/api/workspaces/me', auth, async (req, res) => {
    const result = await pool.query(
      `SELECT w.id, w.name, m.role
       FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
       WHERE m.user_id = $1 ORDER BY w.created_at ASC`,
      [req.user.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Workspace not found.' });
    res.json({ current: result.rows[0], workspaces: result.rows, ...result.rows[0] });
  });

  app.post('/api/workspaces', auth, async (req, res) => {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Workspace name required.' });
    const w = await pool.query('INSERT INTO workspaces(name, created_by) VALUES($1, $2) RETURNING *', [name.trim(), req.user.id]);
    await pool.query("INSERT INTO memberships(workspace_id, user_id, role) VALUES($1, $2, 'owner')", [w.rows[0].id, req.user.id]);
    res.status(201).json({ ...w.rows[0], role: 'owner' });
  });

  app.get('/api/groups/:groupId/members', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a) return res.status(403).json({ error: 'Access denied.' });
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, gm.role
       FROM group_memberships gm JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1 ORDER BY CASE gm.role WHEN 'admin' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, u.name`,
      [req.params.groupId]
    );
    res.json(result.rows);
  });

  app.post('/api/groups/:groupId/members', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a || a.role !== 'admin') return res.status(403).json({ error: 'Admin only.' });
    const { userId, email, role = 'member' } = req.body;
    if (!['admin', 'member', 'viewer'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
    let targetId = userId;
    let targetName = 'Member';
    if (!targetId && email) {
      const user = await pool.query('SELECT id, name FROM users WHERE email = $1', [String(email).toLowerCase()]);
      if (!user.rowCount) return res.status(404).json({ error: 'No account found with that email. Ask them to register first.' });
      targetId = user.rows[0].id;
      targetName = user.rows[0].name;
    } else if (targetId) {
      targetName = await getActorName(pool, targetId);
    }
    if (!targetId) return res.status(400).json({ error: 'Provide a member email.' });
    const actorName = await getActorName(pool, req.user.id);
    await pool.query(
      `INSERT INTO memberships(workspace_id, user_id, role)
       VALUES ($1, $2, 'member') ON CONFLICT(workspace_id, user_id) DO NOTHING`,
      [a.workspace_id, targetId]
    );
    await pool.query(
      `INSERT INTO group_memberships(group_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT(group_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [req.params.groupId, targetId, role]
    );
    await log(
      a.workspace_id,
      req.params.groupId,
      req.user.id,
      'role_changed',
      `${actorName} set ${targetName}'s role to ${role}`,
      { userId: targetId, role }
    );
    res.json({ ok: true });
  });

  app.delete('/api/groups/:groupId', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a || a.role !== 'admin') return res.status(403).json({ error: 'Admin only.' });
    const actorName = await getActorName(pool, req.user.id);
    await pool.query('UPDATE groups SET is_archived = TRUE WHERE id = $1', [req.params.groupId]);
    await log(a.workspace_id, req.params.groupId, req.user.id, 'group_archived', `${actorName} archived group ${a.group_name}`, {});
    res.json({ ok: true });
  });

  app.get('/api/expenses/:expenseId/details', auth, async (req, res) => {
    const exp = await pool.query(
      `SELECT e.*, u.name AS paid_by_name
       FROM expenses e
       JOIN group_memberships gm ON gm.group_id = e.group_id AND gm.user_id = $2
       LEFT JOIN users u ON u.id = e.paid_by
       WHERE e.id = $1`,
      [req.params.expenseId, req.user.id]
    );
    if (!exp.rowCount) return res.status(404).json({ error: 'Expense not found.' });
    const splits = await pool.query(
      `SELECT es.user_id, es.amount, u.name FROM expense_splits es JOIN users u ON u.id = es.user_id WHERE es.expense_id = $1`,
      [req.params.expenseId]
    );
    const items = await pool.query(
      `SELECT * FROM expense_items WHERE expense_id = $1`,
      [req.params.expenseId]
    );
    res.json({ expense: exp.rows[0], splits: splits.rows, items: items.rows });
  });

  app.post('/api/groups/:groupId/expenses', auth, async (req, res) => {
    const groupId = req.params.groupId;
    const a = await access(req.user.id, groupId);
    if (!a || a.role === 'viewer') return res.status(403).json({ error: 'Read-only access.' });
    const {
      title, merchant, date, total, paidBy, category = 'Other', method = 'equal',
      participants = [], exact = {}, percentages = {}, items = [], tax = 0, delivery = 0
    } = req.body;
    if (!title || !Number.isFinite(Number(total)) || Number(total) <= 0) {
      return res.status(400).json({ error: 'Enter an expense name and a valid amount.' });
    }
    const client = await pool.connect();
    try {
      const splits = calculateSplits({ total, method, participants, exact, percentages, items, tax, delivery });
      const actorName = await getActorName(client, req.user.id);
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO expenses
         (workspace_id, group_id, title, merchant, expense_date, amount, paid_by,
          split_among, category, split_method, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [a.workspace_id, groupId, title, merchant || null, date || null, total,
          paidBy || req.user.id, participants, category, method, req.user.id]
      );
      const expense = inserted.rows[0];
      for (const split of splits) {
        await client.query(
          'INSERT INTO expense_splits(expense_id, user_id, amount) VALUES ($1,$2,$3)',
          [expense.id, split.userId, split.amount]
        );
      }
      for (const item of items) {
        await client.query(
          `INSERT INTO expense_items(expense_id, name, quantity, unit_price, assigned_to)
           VALUES ($1,$2,$3,$4,$5)`,
          [expense.id, item.name, item.quantity || 1, item.unitPrice, item.assignedTo || []]
        );
      }
      await client.query(
        `INSERT INTO audit_logs(workspace_id, group_id, actor_id, action, message, metadata)
         VALUES ($1,$2,$3,'expense_created',$4,$5)`,
        [
          a.workspace_id,
          groupId,
          req.user.id,
          `${actorName} added ${title} (${formatINR(total)})`,
          { expenseId: expense.id, method, amount: Number(total) }
        ]
      );
      await client.query('COMMIT');
      res.status(201).json({ expense, splits });
    } catch (error) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: error.message });
    } finally {
      client.release();
    }
  });

  app.put('/api/expenses/:expenseId', auth, async (req, res) => {
    const result = await pool.query(
      `SELECT e.*, gm.role FROM expenses e
       JOIN group_memberships gm ON gm.group_id = e.group_id AND gm.user_id = $2
       WHERE e.id = $1`,
      [req.params.expenseId, req.user.id]
    );
    if (!result.rowCount || !['admin', 'member'].includes(result.rows[0].role)) {
      return res.status(403).json({ error: 'Edit permission required.' });
    }
    const old = result.rows[0];
    const nextTitle = req.body.title?.trim() || old.title;
    const nextTotal = req.body.total === undefined ? Number(old.amount) : Number(req.body.total);
    if (!Number.isFinite(nextTotal) || nextTotal <= 0) return res.status(400).json({ error: 'Enter a valid amount.' });
    const client = await pool.connect();
    try {
      const actorName = await getActorName(client, req.user.id);
      await client.query('BEGIN');
      const splitRows = await client.query('SELECT user_id, amount FROM expense_splits WHERE expense_id = $1 ORDER BY user_id', [old.id]);
      const previousSum = splitRows.rows.reduce((sum, row) => sum + Number(row.amount), 0);
      let allocated = 0;
      for (let i = 0; i < splitRows.rows.length; i++) {
        const row = splitRows.rows[i];
        const amount = i === splitRows.rows.length - 1
          ? Number((nextTotal - allocated).toFixed(2))
          : Number((previousSum > 0 ? nextTotal * Number(row.amount) / previousSum : nextTotal / splitRows.rows.length).toFixed(2));
        allocated += amount;
        await client.query('UPDATE expense_splits SET amount = $1 WHERE expense_id = $2 AND user_id = $3', [amount, old.id, row.user_id]);
      }
      const updated = await client.query(
        `UPDATE expenses SET title = $1, amount = $2, updated_at = now()
         WHERE id = $3 RETURNING *`,
        [nextTitle, nextTotal, old.id]
      );
      const amountChanged = Number(old.amount) !== nextTotal;
      const auditMsg = amountChanged
        ? `${actorName} updated ${nextTitle} from ${formatINR(old.amount)} to ${formatINR(nextTotal)}`
        : `${actorName} renamed "${old.title}" to "${nextTitle}"`;
      await client.query(
        `INSERT INTO audit_logs(workspace_id, group_id, actor_id, action, message, metadata)
         VALUES ($1,$2,$3,'expense_updated',$4,$5)`,
        [old.workspace_id, old.group_id, req.user.id, auditMsg, { oldAmount: old.amount, newAmount: nextTotal }]
      );
      await client.query('COMMIT');
      res.json(updated.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: error.message });
    } finally {
      client.release();
    }
  });

  app.get('/api/groups/:groupId/balances', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a) return res.status(403).json({ error: 'Access denied.' });
    const result = await pool.query(
      `SELECT u.id, u.name,
         COALESCE(p.paid, 0) AS total_paid,
         COALESCE(o.owed, 0) AS total_owed,
         COALESCE(p.paid, 0) - COALESCE(o.owed, 0) + COALESCE(sf.sent, 0) - COALESCE(st.received, 0) AS net
       FROM group_memberships gm JOIN users u ON u.id = gm.user_id
       LEFT JOIN (SELECT paid_by AS user_id, SUM(amount) AS paid FROM expenses WHERE group_id = $1 GROUP BY paid_by) p ON p.user_id = u.id
       LEFT JOIN (SELECT s.user_id, SUM(s.amount) AS owed FROM expense_splits s JOIN expenses e ON e.id = s.expense_id WHERE e.group_id = $1 GROUP BY s.user_id) o ON o.user_id = u.id
       LEFT JOIN (SELECT from_user AS user_id, SUM(amount) AS sent FROM settlements WHERE group_id = $1 AND status = 'settled' GROUP BY from_user) sf ON sf.user_id = u.id
       LEFT JOIN (SELECT to_user AS user_id, SUM(amount) AS received FROM settlements WHERE group_id = $1 AND status = 'settled' GROUP BY to_user) st ON st.user_id = u.id
       WHERE gm.group_id = $1`,
      [req.params.groupId]
    );
    const balances = result.rows.map(row => ({
      ...row,
      total_paid: Number(row.total_paid),
      total_owed: Number(row.total_owed),
      net: Number(row.net)
    }));
    const transfers = simplifyDebts(balances.map(row => ({ userId: row.id, name: row.name, net: row.net })));
    res.json({ balances, transfers });
  });

  app.post('/api/groups/:groupId/settlements', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a || a.role === 'viewer') return res.status(403).json({ error: 'Permission required.' });
    const { fromUser, toUser, amount } = req.body;
    if (!fromUser || !toUser || fromUser === toUser || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Provide valid payer, receiver and amount.' });
    }
    const [actorName, fromName, toName] = await Promise.all([
      getActorName(pool, req.user.id),
      getActorName(pool, fromUser),
      getActorName(pool, toUser)
    ]);
    const result = await pool.query(
      `INSERT INTO settlements(group_id, from_user, to_user, amount)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.params.groupId, fromUser, toUser, amount]
    );
    await log(
      a.workspace_id,
      req.params.groupId,
      req.user.id,
      'settlement_created',
      `${actorName} logged a ${formatINR(amount)} payment from ${fromName} to ${toName}`,
      { settlementId: result.rows[0].id }
    );
    res.status(201).json(result.rows[0]);
  });

  app.get('/api/groups/:groupId/settlement-records', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a) return res.status(403).json({ error: 'Access denied.' });
    const result = await pool.query(
      `SELECT s.*, f.name AS from_name, t.name AS to_name
       FROM settlements s JOIN users f ON f.id = s.from_user JOIN users t ON t.id = s.to_user
       WHERE s.group_id = $1 ORDER BY s.created_at DESC`,
      [req.params.groupId]
    );
    res.json(result.rows);
  });

  app.patch('/api/settlements/:id/settled', auth, async (req, res) => {
    const result = await pool.query(
      `SELECT s.*, g.workspace_id, f.name AS from_name, t.name AS to_name
       FROM settlements s
       JOIN groups g ON g.id = s.group_id
       JOIN users f ON f.id = s.from_user
       JOIN users t ON t.id = s.to_user
       JOIN group_memberships gm ON gm.group_id = s.group_id AND gm.user_id = $2
       WHERE s.id = $1 AND gm.role IN ('admin','member')`,
      [req.params.id, req.user.id]
    );
    if (!result.rowCount) return res.status(403).json({ error: 'Permission required.' });
    const settlement = result.rows[0];
    const actorName = await getActorName(pool, req.user.id);
    const updated = await pool.query(
      `UPDATE settlements SET status = 'settled', marked_by = $1, settled_at = now()
       WHERE id = $2 RETURNING *`,
      [req.user.id, settlement.id]
    );
    await log(
      settlement.workspace_id,
      settlement.group_id,
      req.user.id,
      'settlement_marked',
      `${actorName} marked ${settlement.from_name} → ${settlement.to_name} (${formatINR(settlement.amount)}) as settled`,
      { settlementId: settlement.id }
    );
    res.json(updated.rows[0]);
  });

  app.get('/api/groups/:groupId/activity', auth, async (req, res) => {
    const a = await access(req.user.id, req.params.groupId);
    if (!a) return res.status(403).json({ error: 'Access denied.' });
    const result = await pool.query(
      `SELECT al.*, u.name AS actor_name FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       WHERE al.group_id = $1 ORDER BY al.created_at DESC LIMIT 100`,
      [req.params.groupId]
    );
    res.json(result.rows);
  });
}
