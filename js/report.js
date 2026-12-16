import { toCsv } from './format.js';

function parts(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

function isoFromParts(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isIso(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const { year, month, day } = parts(value);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function addDays(iso, delta) {
  const { year, month, day } = parts(iso);
  const date = new Date(Date.UTC(year, month - 1, day + delta));
  return isoFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function monthStart(iso) {
  const { year, month } = parts(iso);
  return isoFromParts(year, month, 1);
}

function monthEnd(iso) {
  const { year, month } = parts(iso);
  const date = new Date(Date.UTC(year, month, 0));
  return isoFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function inclusiveDays(from, to) {
  const start = Date.UTC(parts(from).year, parts(from).month - 1, parts(from).day);
  const end = Date.UTC(parts(to).year, parts(to).month - 1, parts(to).day);
  return Math.round((end - start) / 86400000) + 1;
}

function eachDay(from, to) {
  const days = [];
  let cursor = from;
  const count = inclusiveDays(from, to);
  for (let i = 0; i < count; i += 1) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

function eachMonth(from, to) {
  const months = [];
  let cursor = monthStart(from);
  const end = monthStart(to);
  while (cursor <= end && months.length < 120) {
    months.push(cursor.slice(0, 7));
    cursor = monthStart(addDays(monthEnd(cursor), 1));
  }
  return months;
}

function roundMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

function isYes(value) {
  return value === true || String(value || '').trim().toLowerCase() === 'yes';
}

export function normalizeOrder(raw) {
  const source = raw || {};
  const deliveryDate = String(source.deliveryDate || '');
  return {
    societyKey: String(source.societyKey || ''),
    societyName: String(source.societyName || ''),
    orderId: String(source.orderId || ''),
    submittedAt: String(source.submittedAt || ''),
    deliveryDate: isIso(deliveryDate) ? deliveryDate : '',
    deliveryTime: String(source.deliveryTime || ''),
    name: String(source.name || ''),
    mobile: String(source.mobile || ''),
    flat: String(source.flat || ''),
    paneerType: String(source.paneerType || ''),
    grams: Number(source.grams) || 0,
    amount: roundMoney(source.amount),
    upiId: String(source.upiId || ''),
    residentPaid: isYes(source.residentPaid),
    delivered: isYes(source.delivered),
    paymentConfirmed: isYes(source.paymentConfirmed),
    statusUpdatedAt: String(source.statusUpdatedAt || ''),
  };
}

export function normalizeExpense(raw) {
  const source = raw || {};
  const date = String(source.date || '');
  return {
    id: String(source.id || ''),
    date: isIso(date) ? date : '',
    item: String(source.item || ''),
    amount: roundMoney(source.amount),
    paidBy: String(source.paidBy || ''),
    note: String(source.note || ''),
    recordedAt: String(source.recordedAt || ''),
  };
}

export function rangeForPreset(preset, today) {
  if (!isIso(today)) return null;
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'month') return { from: monthStart(today), to: monthEnd(today) };
  if (preset === 'lastMonth') {
    const end = addDays(monthStart(today), -1);
    return { from: monthStart(end), to: end };
  }
  if (preset === 'days7') return { from: addDays(today, -6), to: today };
  return null;
}

export function presetMatching(from, to, today) {
  for (const preset of ['today', 'month', 'lastMonth', 'days7']) {
    const range = rangeForPreset(preset, today);
    if (range && range.from === from && range.to === to) return preset;
  }
  return 'custom';
}

function inRange(iso, from, to) {
  return Boolean(iso) && iso >= from && iso <= to;
}

function sumAmounts(items) {
  return roundMoney(items.reduce((total, item) => total + item.amount, 0));
}

export function summarize(orders, expenses, from, to) {
  if (!isIso(from) || !isIso(to) || from > to) return null;
  const rangedOrders = orders.map(normalizeOrder).filter((order) => inRange(order.deliveryDate, from, to));
  const rangedExpenses = expenses.map(normalizeExpense).filter((expense) => inRange(expense.date, from, to));
  const paid = rangedOrders.filter((order) => order.paymentConfirmed);
  const unpaid = rangedOrders.filter((order) => !order.paymentConfirmed);
  const income = sumAmounts(paid);
  const spend = sumAmounts(rangedExpenses);
  const grain = inclusiveDays(from, to) <= 31 ? 'day' : 'month';
  const keys = grain === 'day' ? eachDay(from, to) : eachMonth(from, to);
  const bucket = (iso) => (grain === 'month' ? iso.slice(0, 7) : iso);
  return {
    from,
    to,
    grain,
    income,
    incomeCount: paid.length,
    toCollect: sumAmounts(unpaid),
    toCollectCount: unpaid.length,
    spend,
    spendCount: rangedExpenses.length,
    balance: roundMoney(income - spend),
    margin: income > 0 ? Math.round(((income - spend) / income) * 1000) / 10 : null,
    bySociety: groupBy(paid, (order) => order.societyKey || order.societyName || 'other', (order, key) => ({
      key,
      name: order.societyName || key,
    }), 'income'),
    byPayer: groupBy(rangedExpenses, (expense) => expense.paidBy || 'Not recorded', (expense, key) => ({
      key,
      name: key,
    }), 'spend'),
    series: keys.map((key) => ({
      key,
      income: sumAmounts(paid.filter((order) => bucket(order.deliveryDate) === key)),
      spend: sumAmounts(rangedExpenses.filter((expense) => bucket(expense.date) === key)),
      toCollect: sumAmounts(unpaid.filter((order) => bucket(order.deliveryDate) === key)),
    })),
    orders: rangedOrders,
    expenses: rangedExpenses,
  };
}

function groupBy(items, keyOf, seed, amountKey) {
  const map = new Map();
  items.forEach((item) => {
    const key = keyOf(item);
    const current = map.get(key) || { ...seed(item, key), [amountKey]: 0, count: 0 };
    current[amountKey] = roundMoney(current[amountKey] + item.amount);
    current.count += 1;
    map.set(key, current);
  });
  return [...map.values()].sort((a, b) => b[amountKey] - a[amountKey] || a.name.localeCompare(b.name));
}

export function filterOrders(orders, options = {}) {
  const societyKey = options.societyKey || 'all';
  const view = options.view || 'active';
  const query = String(options.query || '').trim().toLowerCase();
  return orders.map(normalizeOrder).filter((order) => {
    if (societyKey !== 'all' && order.societyKey !== societyKey) return false;
    const closed = order.delivered && order.paymentConfirmed;
    if (view === 'active' && closed) return false;
    if (view === 'completed' && !closed) return false;
    if (view === 'unpaid' && !(order.delivered && !order.paymentConfirmed)) return false;
    if (!query) return true;
    const haystack = [
      order.name,
      order.flat,
      order.mobile,
      order.orderId,
      order.paneerType,
      order.societyName,
    ].join(' ').toLowerCase();
    return haystack.includes(query);
  });
}

export function sortForView(orders) {
  const list = orders.map(normalizeOrder);
  list.sort((a, b) => {
    const left = a.submittedAt || '';
    const right = b.submittedAt || '';
    if (left !== right) {
      if (!left) return 1;
      if (!right) return -1;
      return right.localeCompare(left);
    }
    return a.orderId.localeCompare(b.orderId);
  });
  return list;
}

const PANEER_TYPES = ['Malai Paneer', 'Low Fat Paneer'];

function gramsOf(orders) {
  return orders.reduce((total, order) => total + (Number(order.grams) || 0), 0);
}

export function paneerTotals(orders) {
  const list = orders.map(normalizeOrder);
  return PANEER_TYPES.map((type) => {
    const matched = list.filter((order) => order.paneerType.toLowerCase() === type.toLowerCase());
    const delivered = matched.filter((order) => order.delivered);
    const pending = matched.filter((order) => !order.delivered);
    return {
      type,
      orders: matched.length,
      grams: gramsOf(matched),
      deliveredGrams: gramsOf(delivered),
      pendingGrams: gramsOf(pending),
      amount: sumAmounts(matched),
    };
  });
}

const SOCIETY_ORDER = ['elysian', 'nottinghill', 'sparkle'];
const SLOT_ORDER = ['08:00', '13:00', '19:00'];

function paneerLabel(value) {
  const text = String(value || '').trim();
  const known = PANEER_TYPES.find((type) => type.toLowerCase() === text.toLowerCase());
  return known || text || 'Paneer';
}

function paneerRows(orders) {
  const totals = new Map();
  orders.forEach((order) => {
    const type = paneerLabel(order.paneerType);
    totals.set(type, (totals.get(type) || 0) + (Number(order.grams) || 0));
  });
  const rows = [];
  PANEER_TYPES.forEach((type) => {
    const grams = totals.get(type) || 0;
    if (grams) rows.push({ type, grams });
    totals.delete(type);
  });
  [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([type, grams]) => {
      if (grams) rows.push({ type, grams });
    });
  return rows;
}

function slotKey(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || '').trim());
  if (!match) return '';
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
}

function societyRows(orders) {
  const societies = new Map();
  orders.forEach((order) => {
    const key = order.societyKey || 'other';
    if (!societies.has(key)) {
      societies.set(key, { key, name: order.societyName || key, orders: [] });
    }
    societies.get(key).orders.push(order);
  });
  return [...societies.values()]
    .map((row) => ({ key: row.key, name: row.name, types: paneerRows(row.orders) }))
    .filter((row) => row.types.length)
    .sort((a, b) => {
      const left = SOCIETY_ORDER.indexOf(a.key);
      const right = SOCIETY_ORDER.indexOf(b.key);
      const leftRank = left === -1 ? SOCIETY_ORDER.length : left;
      const rightRank = right === -1 ? SOCIETY_ORDER.length : right;
      return leftRank - rightRank || a.name.localeCompare(b.name);
    });
}

function slotRows(orders) {
  const slots = new Map();
  orders.forEach((order) => {
    const time = slotKey(order.deliveryTime);
    if (!slots.has(time)) slots.set(time, []);
    slots.get(time).push(order);
  });
  return [...slots.keys()]
    .sort((left, right) => {
      if (!left) return 1;
      if (!right) return -1;
      const leftRank = SLOT_ORDER.indexOf(left);
      const rightRank = SLOT_ORDER.indexOf(right);
      const leftOrder = leftRank === -1 ? SLOT_ORDER.length : leftRank;
      const rightOrder = rightRank === -1 ? SLOT_ORDER.length : rightRank;
      return leftOrder - rightOrder || left.localeCompare(right);
    })
    .map((time) => {
      const list = slots.get(time);
      return { time, types: paneerRows(list), societies: societyRows(list) };
    });
}

export function deliveryPlan(orders) {
  const pending = orders.map(normalizeOrder).filter((order) => !order.delivered && gramsOf([order]) > 0);
  const byDate = new Map();
  pending.forEach((order) => {
    const date = order.deliveryDate || '';
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(order);
  });
  return [...byDate.keys()]
    .sort((left, right) => {
      if (!left) return 1;
      if (!right) return -1;
      return left.localeCompare(right);
    })
    .map((date) => {
      const list = byDate.get(date);
      return {
        date,
        types: paneerRows(list),
        slots: slotRows(list),
      };
    });
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK_FROM_MONDAY = [1, 2, 3, 4, 5, 6, 0];

function utcWeekday(iso) {
  const { year, month, day } = parts(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function perDay(total, days, money) {
  if (!days) return null;
  return money ? roundMoney(total / days) : Math.round(total / days);
}

function salesBucket(orders, days) {
  return {
    days,
    orders: orders.length,
    grams: gramsOf(orders),
    amount: sumAmounts(orders),
    avgGramsPerDay: perDay(gramsOf(orders), days, false),
    avgSalesPerDay: perDay(sumAmounts(orders), days, true),
  };
}

function paneerSales(orders) {
  const totals = new Map();
  orders.forEach((order) => {
    const type = paneerLabel(order.paneerType);
    const current = totals.get(type) || { type, orders: 0, grams: 0, amount: 0 };
    current.orders += 1;
    current.grams += Number(order.grams) || 0;
    current.amount = roundMoney(current.amount + order.amount);
    totals.set(type, current);
  });
  const rows = [];
  PANEER_TYPES.forEach((type) => {
    if (!totals.has(type)) return;
    rows.push(totals.get(type));
    totals.delete(type);
  });
  [...totals.values()]
    .sort((a, b) => a.type.localeCompare(b.type))
    .forEach((row) => rows.push(row));
  return rows;
}

function societySales(orders) {
  const societies = new Map();
  orders.forEach((order) => {
    const key = order.societyKey || 'other';
    const current = societies.get(key) || {
      key,
      name: order.societyName || key,
      orders: 0,
      grams: 0,
      amount: 0,
    };
    current.orders += 1;
    current.grams += Number(order.grams) || 0;
    current.amount = roundMoney(current.amount + order.amount);
    societies.set(key, current);
  });
  return [...societies.values()].sort((a, b) => {
    const left = SOCIETY_ORDER.indexOf(a.key);
    const right = SOCIETY_ORDER.indexOf(b.key);
    const leftRank = left === -1 ? SOCIETY_ORDER.length : left;
    const rightRank = right === -1 ? SOCIETY_ORDER.length : right;
    return leftRank - rightRank || a.name.localeCompare(b.name);
  });
}

function slotSales(orders) {
  const slots = new Map();
  orders.forEach((order) => {
    const time = slotKey(order.deliveryTime);
    const current = slots.get(time) || { time, orders: 0, grams: 0, amount: 0 };
    current.orders += 1;
    current.grams += Number(order.grams) || 0;
    current.amount = roundMoney(current.amount + order.amount);
    slots.set(time, current);
  });
  return [...slots.values()].sort((a, b) => {
    if (!a.time) return 1;
    if (!b.time) return -1;
    const left = SLOT_ORDER.indexOf(a.time);
    const right = SLOT_ORDER.indexOf(b.time);
    const leftRank = left === -1 ? SLOT_ORDER.length : left;
    const rightRank = right === -1 ? SLOT_ORDER.length : right;
    return leftRank - rightRank || a.time.localeCompare(b.time);
  });
}

export function businessStats(orders, from, to) {
  if (!isIso(from) || !isIso(to) || from > to) return null;
  const ranged = orders.map(normalizeOrder).filter((order) => inRange(order.deliveryDate, from, to));
  const days = eachDay(from, to);
  const weekdayDays = days.filter((iso) => {
    const weekday = utcWeekday(iso);
    return weekday !== 0 && weekday !== 6;
  });
  const weekendDays = days.filter((iso) => !weekdayDays.includes(iso));
  const weekdayOrders = ranged.filter((order) => {
    const weekday = utcWeekday(order.deliveryDate);
    return weekday !== 0 && weekday !== 6;
  });
  const weekendOrders = ranged.filter((order) => !weekdayOrders.includes(order));
  const byWeekday = WEEK_FROM_MONDAY.map((weekday) => {
    const matchedDays = days.filter((iso) => utcWeekday(iso) === weekday);
    const matchedOrders = ranged.filter((order) => utcWeekday(order.deliveryDate) === weekday);
    return {
      label: WEEKDAY_NAMES[weekday],
      ...salesBucket(matchedOrders, matchedDays.length),
    };
  });
  const peak = byWeekday.reduce((best, row) => {
    if (!row.amount) return best;
    if (!best || row.amount > best.amount || (row.amount === best.amount && row.grams > best.grams)) return row;
    return best;
  }, null);
  const activeDays = new Set(ranged.map((order) => order.deliveryDate)).size;
  return {
    from,
    to,
    rangeDays: days.length,
    activeDays,
    orders: ranged.length,
    grams: gramsOf(ranged),
    amount: sumAmounts(ranged),
    avgGramsPerDay: perDay(gramsOf(ranged), days.length, false),
    avgSalesPerDay: perDay(sumAmounts(ranged), days.length, true),
    avgOrderGrams: ranged.length ? Math.round(gramsOf(ranged) / ranged.length) : null,
    avgOrderAmount: ranged.length ? roundMoney(sumAmounts(ranged) / ranged.length) : null,
    weekday: salesBucket(weekdayOrders, weekdayDays.length),
    weekend: salesBucket(weekendOrders, weekendDays.length),
    byWeekday,
    peakLabel: peak ? peak.label : '',
    byPaneer: paneerSales(ranged),
    bySociety: societySales(ranged),
    bySlot: slotSales(ranged),
  };
}

export function doneStats(orders) {
  const list = orders.map(normalizeOrder);
  return {
    done: list.length,
    deliveredGrams: gramsOf(list),
    collected: sumAmounts(list),
  };
}

export function activeStats(orders) {
  const active = orders.map(normalizeOrder).filter((order) => !(order.delivered && order.paymentConfirmed));
  const toCollect = active.filter((order) => !order.paymentConfirmed);
  return {
    active: active.length,
    toDeliver: active.filter((order) => !order.delivered).length,
    toCollect: sumAmounts(toCollect),
    toCollectCount: toCollect.length,
  };
}

export function sortExpenses(expenses) {
  return expenses.map(normalizeExpense).sort((a, b) => b.date.localeCompare(a.date)
    || b.recordedAt.localeCompare(a.recordedAt)
    || b.id.localeCompare(a.id));
}

export function ordersToCsv(orders) {
  const rows = [[
    'Society',
    'Order id',
    'Delivery date',
    'Delivery time',
    'Name',
    'Mobile',
    'Flat',
    'Paneer',
    'Grams',
    'Amount',
    'Resident marked paid',
    'Delivered',
    'Payment confirmed',
    'Submitted at',
  ]];
  orders.map(normalizeOrder).forEach((order) => {
    rows.push([
      order.societyName,
      order.orderId,
      order.deliveryDate,
      order.deliveryTime,
      order.name,
      order.mobile,
      order.flat,
      order.paneerType,
      order.grams,
      order.amount,
      order.residentPaid ? 'Yes' : 'No',
      order.delivered ? 'Yes' : 'No',
      order.paymentConfirmed ? 'Yes' : 'No',
      order.submittedAt,
    ]);
  });
  return toCsv(rows);
}

export function expensesToCsv(expenses) {
  const rows = [['Date', 'Item', 'Amount', 'Paid by', 'Note', 'Id']];
  expenses.map(normalizeExpense).forEach((expense) => {
    rows.push([expense.date, expense.item, expense.amount, expense.paidBy, expense.note, expense.id]);
  });
  return toCsv(rows);
}
