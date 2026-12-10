export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function todayIso(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatInr(amount) {
  const value = Number(amount);
  const safe = Number.isFinite(value) ? value : 0;
  const fractionDigits = Number.isInteger(safe) ? 0 : 2;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatGrams(grams) {
  const value = Number(grams);
  const safe = Number.isFinite(value) ? value : 0;
  return `${new Intl.NumberFormat('en-IN').format(safe)} g`;
}

export function formatMobile(digits) {
  const text = String(digits || '');
  if (!/^[6-9]\d{9}$/.test(text)) return text;
  return `+91 ${text.slice(0, 5)} ${text.slice(5)}`;
}

export function formatDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '';
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

export function formatMonth(isoMonth) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(isoMonth || ''));
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, 1));
}

const SLOTS = {
  '08:00': '8-10 AM',
  '13:00': '1-3 PM',
  '19:00': '7-9 PM',
};

const PENDING_LATE_MINUTES = 12 * 60;

export function pendingFor(stamp, now = new Date()) {
  const minutes = pendingMinutes(stamp, now);
  if (minutes == null) return '';
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return countLabel(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return countLabel(hours, 'hour');
  const days = Math.floor(hours / 24);
  const leftover = hours % 24;
  const daysLabel = countLabel(days, 'day');
  return leftover ? `${daysLabel} ${countLabel(leftover, 'hour')}` : daysLabel;
}

export function pendingLong(stamp, now = new Date()) {
  const minutes = pendingMinutes(stamp, now);
  return minutes != null && minutes >= PENDING_LATE_MINUTES;
}

function pendingMinutes(stamp, now) {
  const marked = istStamp(stamp);
  if (!marked) return null;
  return Math.max(0, Math.floor((now.getTime() - marked.getTime()) / 60000));
}

function countLabel(value, unit) {
  return `${value} ${unit}${value === 1 ? '' : 's'}`;
}

function istStamp(stamp) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(stamp || '').trim());
  if (!match) return null;
  const utc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  ) - (330 * 60 * 1000);
  const date = new Date(utc);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTime(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || '').trim());
  if (!match) return '';
  const time = `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
  if (SLOTS[time]) return SLOTS[time];
  const hour = Number(match[1]);
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 || 12;
  return `${hour12}:${match[2]} ${period}`;
}

export function parseAmount(value) {
  const text = String(value ?? '').replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const amount = Math.round(Number(text) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return null;
  return amount;
}

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toCsv(rows) {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
