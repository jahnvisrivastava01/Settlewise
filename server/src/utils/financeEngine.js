export const toPaise = amount => Math.round(Number(amount || 0) * 100);
export const fromPaise = paise => Number((paise / 100).toFixed(2));

/**
 * Computes exact per-user shares in integer paise across equal, exact, percentage, and itemized modes.
 * Guarantees sum(shares) === toPaise(total).
 */
export function computeSplitsPaise({
  total,
  method = 'equal',
  participants = [],
  exact = {},
  percentages = {},
  items = [],
  tax = 0,
  delivery = 0
}) {
  if (!participants.length) throw new Error('At least one participant is required.');
  const totalPaise = toPaise(total);
  if (totalPaise <= 0) throw new Error('Total amount must be greater than zero.');

  const shares = new Map(participants.map(id => [id, 0]));

  if (method === 'equal') {
    const base = Math.floor(totalPaise / participants.length);
    let remainder = totalPaise - base * participants.length;
    for (const id of participants) {
      shares.set(id, base + (remainder > 0 ? 1 : 0));
      if (remainder > 0) remainder -= 1;
    }
    return shares;
  }

  if (method === 'exact') {
    let allocated = 0;
    for (const id of participants) {
      const p = toPaise(exact[id] || 0);
      shares.set(id, p);
      allocated += p;
    }
    if (Math.abs(allocated - totalPaise) > 1) {
      throw new Error(`Exact shares (${fromPaise(allocated)}) must equal total (${fromPaise(totalPaise)}).`);
    }
    if (allocated !== totalPaise) {
      shares.set(participants[0], shares.get(participants[0]) + (totalPaise - allocated));
    }
    return shares;
  }

  if (method === 'percentage') {
    const pctSum = participants.reduce((acc, id) => acc + Number(percentages[id] || 0), 0);
    if (Math.abs(pctSum - 100) > 0.05) {
      throw new Error(`Percentages must sum to 100% (currently ${pctSum.toFixed(2)}%).`);
    }
    let allocated = 0;
    for (const id of participants) {
      const p = Math.floor((totalPaise * Number(percentages[id] || 0)) / 100);
      shares.set(id, p);
      allocated += p;
    }
    let remainder = totalPaise - allocated;
    for (const id of participants) {
      if (remainder <= 0) break;
      shares.set(id, shares.get(id) + 1);
      remainder -= 1;
    }
    return shares;
  }

  if (method === 'itemized') {
    if (!items.length) throw new Error('Add at least one line item for itemized splits.');
    const itemSubtotals = new Map(participants.map(id => [id, 0]));
    let allItemsPaise = 0;

    for (const item of items) {
      const assignees = (item.assignedTo || []).filter(id => shares.has(id));
      if (!assignees.length) throw new Error(`Assign "${item.name || 'Item'}" to at least one member.`);
      const linePaise = toPaise(Number(item.quantity || 1) * Number(item.unitPrice || 0));
      allItemsPaise += linePaise;
      const base = Math.floor(linePaise / assignees.length);
      let rem = linePaise - base * assignees.length;
      for (const id of assignees) {
        itemSubtotals.set(id, itemSubtotals.get(id) + base + (rem > 0 ? 1 : 0));
        if (rem > 0) rem -= 1;
      }
    }

    const extrasPaise = toPaise(tax) + toPaise(delivery);
    if (Math.abs(allItemsPaise + extrasPaise - totalPaise) > 2) {
      throw new Error(
        `Items + Tax + Delivery (${fromPaise(allItemsPaise + extrasPaise)}) must match total (${fromPaise(totalPaise)}).`
      );
    }

    let allocated = 0;
    for (const id of participants) {
      const sub = itemSubtotals.get(id);
      const proportionalExtra =
        allItemsPaise > 0 ? Math.floor((extrasPaise * sub) / allItemsPaise) : 0;
      const memberTotal = sub + proportionalExtra;
      shares.set(id, memberTotal);
      allocated += memberTotal;
    }

    let remainder = totalPaise - allocated;
    const activeOrder = participants.filter(id => itemSubtotals.get(id) > 0);
    const targetList = activeOrder.length ? activeOrder : participants;
    let idx = 0;
    while (remainder > 0) {
      const id = targetList[idx % targetList.length];
      shares.set(id, shares.get(id) + 1);
      remainder -= 1;
      idx += 1;
    }
    return shares;
  }

  throw new Error(`Unsupported split method: ${method}`);
}

/**
 * Greedy min-cash-flow simplification operating strictly in integer paise.
 */
export function simplifyDebtsPaise(members) {
  const debtors = [];
  const creditors = [];

  for (const m of members) {
    const net = Math.round(Number(m.netPaise || 0));
    if (net < -1) debtors.push({ ...m, amount: -net });
    else if (net > 1) creditors.push({ ...m, amount: net });
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const transfers = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const settlePaise = Math.min(d.amount, c.amount);

    if (settlePaise > 0) {
      transfers.push({
        fromUser: d.userId,
        fromName: d.name,
        toUser: c.userId,
        toName: c.name,
        toUpi: c.upiId || '',
        amountPaise: settlePaise,
        amount: fromPaise(settlePaise)
      });
    }

    d.amount -= settlePaise;
    c.amount -= settlePaise;
    if (d.amount <= 1) i += 1;
    if (c.amount <= 1) j += 1;
  }

  return transfers;
}

/**
 * Statistical IQR outlier detector for spending anomalies.
 */
export function detectSpendingOutlier(amounts, candidateAmount) {
  const clean = amounts.map(Number).filter(n => n > 0).sort((a, b) => a - b);
  if (clean.length < 3) return { isOutlier: false, threshold: null, median: null };

  const q = p => {
    const idx = (clean.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return clean[lo] + (clean[hi] - clean[lo]) * (idx - lo);
  };

  const q1 = q(0.25);
  const median = q(0.5);
  const q3 = q(0.75);
  const iqr = q3 - q1;
  const threshold = iqr > 0 ? q3 + 1.5 * iqr : median * 2.5;

  return {
    isOutlier: Number(candidateAmount) > threshold,
    threshold: Number(threshold.toFixed(2)),
    median: Number(median.toFixed(2))
  };
}