import assert from 'node:assert/strict';
import test from 'node:test';
import { csvCell, formatInr, parseAmount, pendingFor, pendingLong, toCsv } from '../js/format.js';
import { isScriptUrl } from '../js/api.js';
import {
  activeStats,
  deliveryPlan,
  doneStats,
  paneerTotals,
  expensesToCsv,
  filterOrders,
  ordersToCsv,
  presetMatching,
  rangeForPreset,
  sortExpenses,
  sortForView,
  businessStats,
  summarize,
} from '../js/report.js';

function order(overrides) {
  return {
    societyKey: 'elysian',
    societyName: 'Prestige Elysian',
    orderId: 'EP-251209-1000',
    deliveryDate: '2026-12-09',
    deliveryTime: '08:00',
    name: 'Asha',
    mobile: '9988845200',
    flat: '1088',
    paneerType: 'Malai Paneer',
    grams: 500,
    amount: 420,
    residentPaid: false,
    delivered: false,
    paymentConfirmed: false,
    ...overrides,
  };
}

function expense(overrides) {
  return {
    id: 'EX-261209120000-1000',
    date: '2026-12-09',
    item: 'Milk',
    amount: 500,
    paidBy: 'Gautam',
    note: '',
    recordedAt: '2026-12-09 12:00',
    ...overrides,
  };
}

test('month presets follow the calendar, including year boundaries', () => {
  assert.deepEqual(rangeForPreset('today', '2026-12-09'), { from: '2026-12-09', to: '2026-12-09' });
  assert.deepEqual(rangeForPreset('month', '2026-12-09'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(rangeForPreset('lastMonth', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(rangeForPreset('lastMonth', '2026-03-01'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(rangeForPreset('days7', '2026-03-01'), { from: '2026-02-23', to: '2026-03-01' });
  assert.equal(presetMatching('2026-12-01', '2026-12-31', '2026-12-09'), 'month');
  assert.equal(presetMatching('2026-12-01', '2026-12-09', '2026-12-09'), 'custom');
});

test('income counts only confirmed payments inside the dates', () => {
  const orders = [
    order({ orderId: 'paid', amount: 200, paymentConfirmed: true }),
    order({ orderId: 'due', amount: 50, paymentConfirmed: 'No', residentPaid: 'Yes' }),
    order({ orderId: 'nov', deliveryDate: '2026-11-15', amount: 80, paymentConfirmed: true }),
  ];
  const expenses = [expense({ amount: 40, date: '2026-12-02', paidBy: 'Gautam' })];
  const report = summarize(orders, expenses, '2026-12-01', '2026-12-31');
  assert.equal(report.income, 200);
  assert.equal(report.incomeCount, 1);
  assert.equal(report.toCollect, 50);
  assert.equal(report.spend, 40);
  assert.equal(report.balance, 160);
  assert.equal(report.margin, 80);
  assert.equal(summarize(orders, [expense({ amount: 200, date: '2026-12-02' })], '2026-12-01', '2026-12-31').margin, 0);
  assert.equal(summarize(orders, [expense({ amount: 250, date: '2026-12-02' })], '2026-12-01', '2026-12-31').margin, -25);
  assert.equal(summarize([], [expense({ amount: 40, date: '2026-12-02' })], '2026-12-01', '2026-12-31').margin, null);
  assert.equal(report.grain, 'day');
  assert.equal(report.bySociety[0].name, 'Prestige Elysian');
  assert.equal(report.byPayer[0].name, 'Gautam');
});

test('ranges longer than a month are grouped by month', () => {
  const orders = [
    order({ deliveryDate: '2026-11-15', amount: 100, paymentConfirmed: true, orderId: 'nov' }),
    order({ deliveryDate: '2026-12-02', amount: 200, paymentConfirmed: true, orderId: 'dec' }),
    order({ deliveryDate: '2026-12-03', amount: 50, paymentConfirmed: false, orderId: 'due' }),
    order({ deliveryDate: '2026-10-01', amount: 999, paymentConfirmed: true, orderId: 'old' }),
  ];
  const report = summarize(
    orders,
    [expense({ date: '2026-12-02', amount: 40 })],
    '2026-11-01',
    '2026-12-31',
  );
  assert.equal(report.grain, 'month');
  assert.equal(report.income, 300);
  assert.equal(report.series.find((row) => row.key === '2026-11').income, 100);
  assert.equal(report.series.find((row) => row.key === '2026-12').toCollect, 50);
  assert.equal(report.series.find((row) => row.key === '2026-12').spend, 40);
  assert.equal(summarize(orders, [], '2026-12-31', '2026-12-01'), null);
});

test('business stats average the selected days and split weekday from weekend', () => {
  const orders = [
    order({ orderId: 'mon', deliveryDate: '2026-12-07', grams: 500, amount: 400 }),
    order({ orderId: 'sat', deliveryDate: '2026-12-12', deliveryTime: '13:00', grams: 250, amount: 200, paneerType: 'Low Fat Paneer', societyKey: 'nottinghill', societyName: 'Prestige Notting Hill' }),
    order({ orderId: 'sun', deliveryDate: '2026-12-13', deliveryTime: '19:00', grams: 300, amount: 240, societyKey: 'sparkle', societyName: 'Sparkle Realty' }),
    order({ orderId: 'before', deliveryDate: '2026-12-06', grams: 1000, amount: 900 }),
    order({ orderId: 'nodate', deliveryDate: '', grams: 100, amount: 90 }),
  ];
  const stats = businessStats(orders, '2026-12-07', '2026-12-13');
  assert.equal(stats.rangeDays, 7);
  assert.equal(stats.orders, 3);
  assert.equal(stats.grams, 1050);
  assert.equal(stats.amount, 840);
  assert.equal(stats.avgGramsPerDay, 150);
  assert.equal(stats.avgSalesPerDay, 120);
  assert.equal(stats.weekday.days, 5);
  assert.equal(stats.weekday.amount, 400);
  assert.equal(stats.weekday.avgSalesPerDay, 80);
  assert.equal(stats.weekend.days, 2);
  assert.equal(stats.weekend.grams, 550);
  assert.equal(stats.weekend.amount, 440);
  assert.equal(stats.peakLabel, 'Monday');
  assert.equal(stats.byWeekday.find((row) => row.label === 'Saturday').grams, 250);
  assert.equal(stats.byPaneer.find((row) => row.type === 'Low Fat Paneer').amount, 200);
  assert.deepEqual(stats.bySociety.map((row) => row.key), ['elysian', 'nottinghill', 'sparkle']);
  assert.deepEqual(stats.bySlot.map((row) => row.time), ['08:00', '13:00', '19:00']);
  assert.equal(businessStats(orders, '2026-12-13', '2026-12-07'), null);
});

test('pending payment time is counted from the delivery mark', () => {
  const marked = new Date(Date.UTC(2026, 11, 10, 9, 0) - (330 * 60 * 1000));
  const after = (ms) => new Date(marked.getTime() + ms);
  assert.equal(pendingFor('2026-12-10 09:00', after(20 * 60000)), '20 minutes');
  assert.equal(pendingFor('2026-12-10 09:00', after(5 * 3600000)), '5 hours');
  assert.equal(pendingFor('2026-12-10 09:00', after(26 * 3600000)), '1 day 2 hours');
  assert.equal(pendingFor(''), '');
  assert.equal(pendingLong('2026-12-10 09:00', after(20 * 60000)), false);
  assert.equal(pendingLong('2026-12-10 09:00', after(11 * 3600000 + 59 * 60000)), false);
  assert.equal(pendingLong('2026-12-10 09:00', after(12 * 3600000)), true);
  assert.equal(pendingLong('2026-12-10 09:00', after(26 * 3600000)), true);
  assert.equal(pendingLong(''), false);
});

test('active orders stay open until both delivered and paid', () => {
  const orders = [
    order({ orderId: 'open', name: 'Asha', flat: '1088' }),
    order({ orderId: 'done', delivered: true, paymentConfirmed: true, flat: '12' }),
    order({ orderId: 'other', societyKey: 'sparkle', societyName: 'Sparkle Realty', name: 'Ravi' }),
  ];
  assert.equal(filterOrders(orders, { view: 'active' }).length, 2);
  assert.equal(filterOrders(orders, { view: 'completed' }).length, 1);
  assert.deepEqual(
    filterOrders([
      ...orders,
      order({ orderId: 'due', delivered: true, paymentConfirmed: false }),
    ], { view: 'unpaid' }).map((item) => item.orderId),
    ['due'],
  );
  assert.equal(filterOrders(orders, { view: 'active', query: 'asha' })[0].orderId, 'open');
  assert.equal(filterOrders(orders, { societyKey: 'sparkle' })[0].orderId, 'other');
  assert.deepEqual(activeStats(orders), {
    active: 2,
    toDeliver: 2,
    toCollect: 840,
    toCollectCount: 2,
  });
});

test('done orders report collected totals, not money still due', () => {
  const orders = [
    order({ orderId: 'a', grams: 200, amount: 180, delivered: true, paymentConfirmed: true }),
    order({ orderId: 'b', grams: 200, amount: 180, delivered: true, paymentConfirmed: true }),
    order({ orderId: 'c', grams: 200, amount: 180, delivered: true, paymentConfirmed: true }),
    order({ orderId: 'open', grams: 300, amount: 260 }),
  ];
  const done = filterOrders(orders, { view: 'completed' });
  assert.deepEqual(doneStats(done), { done: 3, deliveredGrams: 600, collected: 540 });
});

test('delivery plan groups pending quantity by date, paneer, and society', () => {
  const orders = [
    order({ orderId: 'later', deliveryDate: '2026-12-11', grams: 500, paneerType: 'Malai Paneer', societyKey: 'sparkle', societyName: 'Sparkle Realty' }),
    order({ orderId: 'delivered', deliveryDate: '2026-12-10', grams: 1000, delivered: true }),
    order({ orderId: 'nh', deliveryDate: '2026-12-10', deliveryTime: '13:00', grams: 250, paneerType: 'Low Fat Paneer', societyKey: 'nottinghill', societyName: 'Prestige Notting Hill' }),
    order({ orderId: 'ely', deliveryDate: '2026-12-10', grams: 300, paneerType: 'malai paneer' }),
    order({ orderId: 'blank', deliveryDate: '', grams: 200, paneerType: 'Low Fat Paneer', societyKey: 'elysian' }),
  ];
  assert.deepEqual(deliveryPlan(orders), [
    {
      date: '2026-12-10',
      types: [
        { type: 'Malai Paneer', grams: 300 },
        { type: 'Low Fat Paneer', grams: 250 },
      ],
      slots: [
        {
          time: '08:00',
          types: [{ type: 'Malai Paneer', grams: 300 }],
          societies: [
            { key: 'elysian', name: 'Prestige Elysian', types: [{ type: 'Malai Paneer', grams: 300 }] },
          ],
        },
        {
          time: '13:00',
          types: [{ type: 'Low Fat Paneer', grams: 250 }],
          societies: [
            { key: 'nottinghill', name: 'Prestige Notting Hill', types: [{ type: 'Low Fat Paneer', grams: 250 }] },
          ],
        },
      ],
    },
    {
      date: '2026-12-11',
      types: [{ type: 'Malai Paneer', grams: 500 }],
      slots: [
        {
          time: '08:00',
          types: [{ type: 'Malai Paneer', grams: 500 }],
          societies: [
            { key: 'sparkle', name: 'Sparkle Realty', types: [{ type: 'Malai Paneer', grams: 500 }] },
          ],
        },
      ],
    },
    {
      date: '',
      types: [{ type: 'Low Fat Paneer', grams: 200 }],
      slots: [
        {
          time: '08:00',
          types: [{ type: 'Low Fat Paneer', grams: 200 }],
          societies: [
            { key: 'elysian', name: 'Prestige Elysian', types: [{ type: 'Low Fat Paneer', grams: 200 }] },
          ],
        },
      ],
    },
  ]);
});

test('paneer totals follow the orders currently in view', () => {
  const orders = [
    order({ orderId: 'm1', grams: 500, amount: 420, paneerType: 'Malai Paneer', delivered: true }),
    order({ orderId: 'm2', grams: 250, amount: 220, paneerType: 'malai paneer' }),
    order({ orderId: 'l1', grams: 200, amount: 190, paneerType: 'Low Fat Paneer', delivered: true }),
    order({ orderId: 'other', grams: 1000, amount: 800, paneerType: 'Other', delivered: true }),
  ];
  assert.deepEqual(paneerTotals(orders), [
    { type: 'Malai Paneer', orders: 2, grams: 750, deliveredGrams: 500, pendingGrams: 250, amount: 640 },
    { type: 'Low Fat Paneer', orders: 1, grams: 200, deliveredGrams: 200, pendingGrams: 0, amount: 190 },
  ]);
  const elysian = filterOrders(orders, { societyKey: 'sparkle', view: 'all' });
  assert.deepEqual(paneerTotals(elysian).map((row) => row.grams), [0, 0]);
});

test('orders are listed by the time they were placed, newest first', () => {
  const orders = [
    order({ orderId: 'second', deliveryDate: '2026-12-01', submittedAt: '2026-12-08 09:00' }),
    order({ orderId: 'latest', deliveryDate: '2026-12-20', submittedAt: '2026-12-09 18:30' }),
    order({ orderId: 'first', deliveryDate: '2026-12-09', submittedAt: '2026-12-07 11:00' }),
    order({ orderId: 'missing', deliveryDate: '2026-12-09', submittedAt: '' }),
  ];
  assert.deepEqual(sortForView(orders).map((item) => item.orderId), [
    'latest',
    'second',
    'first',
    'missing',
  ]);
});

test('expenses sort newest first and csv keeps commas inside quotes', () => {
  const rows = sortExpenses([
    expense({ id: 'EX-1', date: '2026-12-01', recordedAt: '2026-12-01 09:00' }),
    expense({ id: 'EX-2', date: '2026-12-09', recordedAt: '2026-12-09 08:00' }),
    expense({ id: 'EX-3', date: '2026-12-09', recordedAt: '2026-12-09 18:00' }),
  ]);
  assert.deepEqual(rows.map((item) => item.id), ['EX-3', 'EX-2', 'EX-1']);
  assert.equal(parseAmount('₹1,200.555'), 1200.56);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount('=100'), null);
  assert.equal(csvCell('=1,2'), '"\'=1,2"');
  assert.match(toCsv([['Item'], ['Milk, full']]), /"Milk, full"/);
  assert.match(ordersToCsv([order({ name: 'Asha, R' })]), /"Asha, R"/);
  assert.match(expensesToCsv([expense({ item: 'Milk, 2L' })]), /"Milk, 2L"/);
  assert.match(formatInr(-10), /10/);
});

test('the admin link must be a Google web app URL', () => {
  assert.equal(isScriptUrl('https://script.google.com/macros/s/ABC/exec'), true);
  assert.equal(isScriptUrl('http://script.google.com/macros/s/ABC/exec'), false);
  assert.equal(isScriptUrl('https://example.com/exec'), false);
  assert.equal(isScriptUrl('https://script.google.com/macros/s/ABC/dev'), false);
  assert.equal(isScriptUrl(''), false);
});
