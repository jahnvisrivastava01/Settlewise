const cents = n => Math.round(Number(n) * 100);
const cash = n => Number((n / 100).toFixed(2));

export function calculateSplits({
  total,
  method = 'equal',
  participants = [],
  exact = {},
  percentages = {},
  items = [],
  tax = 0,
  delivery = 0
}) {
  const ids = [...new Set(participants)];
  const sum = cents(total);
  if (!ids.length) throw Error('At least one participant is required.');
  const out = new Map(ids.map(id => [id, 0]));

  if (method === 'equal') {
    const each = Math.floor(sum / ids.length);
    ids.forEach((id, i) => out.set(id, each + (i < sum % ids.length ? 1 : 0)));
  } else if (method === 'exact') {
    ids.forEach(id => out.set(id, cents(exact[id] || 0)));
    if ([...out.values()].reduce((a, b) => a + b, 0) !== sum) {
      throw Error('Exact amounts must equal total.');
    }
  } else if (method === 'percentage') {
    const pct = ids.reduce((a, id) => a + Number(percentages[id] || 0), 0);
    if (Math.abs(pct - 100) > 0.01) {
      throw Error('Percentages must total 100%.');
    }
    let used = 0;
    ids.forEach((id, i) => {
      const v = i === ids.length - 1 ? sum - used : Math.round((sum * Number(percentages[id] || 0)) / 100);
      out.set(id, v);
      used += v;
    });
  } else if (method === 'itemized') {
    const base = new Map(ids.map(id => [id, 0]));
    for (const it of items) {
      const who = [...new Set(it.assignedTo || [])].filter(id => base.has(id));
      if (!who.length) throw Error('Assign each item to at least one member.');
      const v = cents(Number(it.quantity || 1) * Number(it.unitPrice));
      const each = Math.floor(v / who.length);
      who.forEach((id, i) => base.set(id, base.get(id) + each + (i < v % who.length ? 1 : 0)));
    }
    const subtotal = [...base.values()].reduce((a, b) => a + b, 0);
    const extras = cents(Number(tax) + Number(delivery));
    ids.forEach(id =>
      out.set(id, base.get(id) + (subtotal ? Math.round((extras * base.get(id)) / subtotal) : 0))
    );
    const calculated = [...out.values()].reduce((a, b) => a + b, 0);
    if (Math.abs(sum - calculated) > 1) {
      throw Error('Item amounts plus tax and delivery must equal the total.');
    }
    const delta = sum - calculated;
    out.set(ids[ids.length - 1], out.get(ids[ids.length - 1]) + delta);
  } else {
    throw Error('Unsupported split method.');
  }

  return ids.map(userId => ({ userId, amount: cash(out.get(userId)) }));
}

export function simplifyDebts(balances) {
  const cr = balances
    .filter(x => Number(x.net) > 0.009)
    .map(x => ({ ...x, net: cents(x.net) }))
    .sort((a, b) => b.net - a.net);
  const db = balances
    .filter(x => Number(x.net) < -0.009)
    .map(x => ({ ...x, net: -cents(x.net) }))
    .sort((a, b) => b.net - a.net);
  const out = [];
  let i = 0;
  let j = 0;

  while (i < db.length && j < cr.length) {
    const v = Math.min(db[i].net, cr[j].net);
    out.push({
      fromUser: db[i].userId,
      toUser: cr[j].userId,
      from: db[i].userId,
      to: cr[j].userId,
      fromName: db[i].name,
      toName: cr[j].name,
      amount: cash(v)
    });
    db[i].net -= v;
    cr[j].net -= v;
    if (!db[i].net) i++;
    if (!cr[j].net) j++;
  }
  return out;
}
