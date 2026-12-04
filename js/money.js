// Money is stored as whole numbers of the smallest unit (fils, paise, baisa) — never as floating point.
export const CURRENCIES = {
  AED: { name: 'UAE dirham', dp: 2, sym: 'AED' }, INR: { name: 'Indian rupee', dp: 2, sym: '₹' }, USD: { name: 'US dollar', dp: 2, sym: '$' },
  EUR: { name: 'Euro', dp: 2, sym: '€' }, GBP: { name: 'British pound', dp: 2, sym: '£' }, SAR: { name: 'Saudi riyal', dp: 2, sym: 'SAR' },
  QAR: { name: 'Qatari riyal', dp: 2, sym: 'QAR' }, OMR: { name: 'Omani rial', dp: 3, sym: 'OMR' }, KWD: { name: 'Kuwaiti dinar', dp: 3, sym: 'KWD' },
  BHD: { name: 'Bahraini dinar', dp: 3, sym: 'BHD' },
};
export const CURRENCY_CODES = Object.keys(CURRENCIES);
export const dp = (cur) => CURRENCIES[cur]?.dp ?? 2;
const pow = (cur) => 10 ** dp(cur);

/** "1,234.5" / "1234.50" → 123450 (minor units). Returns NaN for anything that isn't a plain amount. */
export function toMinor(input, cur) {
  const s = String(input ?? '').replace(/[,\s]/g, '').replace(/^\+/, '');
  if (!/^-?\d*(\.\d*)?$/.test(s) || s === '' || s === '.' || s === '-') return NaN;
  const neg = s.startsWith('-'), [i, f = ''] = s.replace('-', '').split('.');
  if (f.length > dp(cur)) return NaN;
  return (neg ? -1 : 1) * (Number(i || '0') * pow(cur) + Number((f + '000').slice(0, dp(cur)) || 0));
}
export const fromMinor = (minor, cur) => minor / pow(cur);
/** For an input box: 123450 → "1234.50" */
export const toInput = (minor, cur) => (minor == null || Number.isNaN(minor) ? '' : (minor / pow(cur)).toFixed(dp(cur)));

let NUMFMT = 'international';
export function setNumberFormat(f) { NUMFMT = f === 'indian' ? 'indian' : 'international'; }

/** 123450, 'AED' → "AED 1,234.50"; INR in Indian format → "₹12,34,567.00" */
export function fmt(minor, cur, { sign = false, short = false } = {}) {
  if (minor == null || Number.isNaN(minor)) return '—';
  const locale = NUMFMT === 'indian' ? 'en-IN' : 'en-US';
  const v = fromMinor(Math.abs(minor), cur);
  let body;
  if (short && v >= 1e5) {
    if (NUMFMT === 'indian' && v >= 1e5) body = v >= 1e7 ? `${(v / 1e7).toFixed(2)} Cr` : `${(v / 1e5).toFixed(2)} L`;
    else body = v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${(v / 1e3).toFixed(1)}K`;
  } else body = new Intl.NumberFormat(locale, { minimumFractionDigits: dp(cur), maximumFractionDigits: dp(cur) }).format(v);
  const sym = CURRENCIES[cur]?.sym || cur;
  const neg = minor < 0 ? '−' : sign && minor > 0 ? '+' : '';
  return sym.length === 1 ? `${neg}${sym}${body}` : `${neg}${sym} ${body}`;
}

/** Converts minor units between currencies using rates expressed as "1 unit = r AED". */
/** Same as fmt, as HTML with the decimals dimmed (the big-number style). */
export function fmtHTML(minor, cur, o) {
  const t = fmt(minor, cur, o), i = t.lastIndexOf('.');
  const e = (x) => x.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return i < 0 || o?.short ? e(t) : `${e(t.slice(0, i))}<span class="dec">${e(t.slice(i))}</span>`;
}

export function convert(minor, from, to, ratesToAED) {
  if (from === to) return minor;
  const a = ratesToAED[from], b = ratesToAED[to];
  if (!a || !b) return null;
  return Math.round((minor / pow(from)) * a / b * pow(to));
}

export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const monthKey = (iso) => iso.slice(0, 7);
export const monthLabel = (key, opts = { month: 'short', year: 'numeric' }) => new Date(`${key}-01T12:00:00`).toLocaleDateString(undefined, opts);
