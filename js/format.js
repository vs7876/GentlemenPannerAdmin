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
