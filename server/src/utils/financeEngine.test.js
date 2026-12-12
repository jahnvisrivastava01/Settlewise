import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSplitsPaise,
  simplifyDebtsPaise,
  detectSpendingOutlier,
  toPaise
}  from './financeEngine.js';

test('equal split preserves exact integer-paise sum on indivisible amounts', () => {
  const shares = computeSplitsPaise({
    total: 100,
    method: 'equal',
    participants: ['u1', 'u2', 'u3']
  });
  assert.equal(shares.get('u1'), 3334);
  assert.equal(shares.get('u2'), 3333);
  assert.equal(shares.get('u3'), 3333);
  assert.equal([...shares.values()].reduce((a, b) => a + b, 0), 10000);
});

test('itemized split distributes GST & delivery proportionally to item subtotals', () => {
  // u1 ordered 300, u2 ordered 100 -> 75% / 25% of 40 GST = 30 / 10
  const shares = computeSplitsPaise({
    total: 440,
    method: 'itemized',
    participants: ['u1', 'u2'],
    tax: 40,
    delivery: 0,
    items: [
      { name: 'Main', quantity: 1, unitPrice: 300, assignedTo: ['u1'] },
      { name: 'Side', quantity: 1, unitPrice: 100, assignedTo: ['u2'] }
    ]
  });
  assert.equal(shares.get('u1'), 33000);
  assert.equal(shares.get('u2'), 11000);
});

test('min-cash-flow collapses circular 3-way debt into minimal transfers', () => {
  const transfers = simplifyDebtsPaise([
    { userId: 'a', name: 'A', upiId: 'a@upi', netPaise: toPaise(500) },
    { userId: 'b', name: 'B', upiId: 'b@upi', netPaise: toPaise(-200) },
    { userId: 'c', name: 'C', upiId: 'c@upi', netPaise: toPaise(-300) }
  ]);
  assert.equal(transfers.length, 2);
  assert.equal(transfers[0].fromUser, 'c');
  assert.equal(transfers[0].toUser, 'a');
  assert.equal(transfers[0].amount, 300);
  assert.equal(transfers[1].fromUser, 'b');
  assert.equal(transfers[1].amount, 200);
});

test('IQR outlier detection flags extreme bill spikes', () => {
  const result = detectSpendingOutlier([400, 450, 500, 520, 480], 2800);
  assert.equal(result.isOutlier, true);
});