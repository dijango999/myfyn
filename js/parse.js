// Pure parsing helpers for Phase 4: bank statement CSV and bill/receipt emails. No DOM, no network.

/** Parses CSV text (comma, semicolon or tab; quoted cells; "" escapes). Returns an array of rows. */
export function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const cnt = (ch) => (first.match(new RegExp(ch === '\t' ? '\t' : `\\${ch}`, 'g')) || []).length;
  const delim = [',', ';', '\t'].map((d) => [d, cnt(d)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell.trim()); if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
const okDate = (y, m, d) => y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
/** Date text → YYYY-MM-DD, or null. Slash dates are day-first (UAE/India) unless monthFirst is set. */
export function parseDate(s, { monthFirst = false } = {}) {
  s = String(s || '').trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return okDate(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
  if ((m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ,]+(\d{2,4})$/))) {
    const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; let y = +m[3]; if (y < 100) y += 2000;
    return mo && okDate(y, mo, +m[1]) ? `${y}-${pad(mo)}-${pad(m[1])}` : null;
  }
  if ((m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) {
    const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
    return mo && okDate(+m[3], mo, +m[2]) ? `${m[3]}-${pad(mo)}-${pad(m[2])}` : null;
  }
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
    let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
    let d = monthFirst ? b : a, mo = monthFirst ? a : b;
    if (!okDate(y, mo, d) && okDate(y, d, mo)) [d, mo] = [mo, d];
    return okDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  return null;
}

/** Amount text → number (signed), or null. Handles 1,234.56  (1,234.56)  1.234,56  12.50 Dr/Cr  -AED 5. */
export function parseAmount(s) {
  s = String(s ?? '').trim(); if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bdr\b/i.test(s) || /\bdebit\b/i.test(s);
  if (/\bcr\b/i.test(s) || /\bcredit\b/i.test(s)) neg = false;
  s = s.replace(/[A-Za-z]{2,3}\b/g, '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld) s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');   // 1.234,56 vs 1,234
  else s = s.replace(/,/g, '');
  const n = parseFloat(s); if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

const NAMES = {
  date: /^(transaction |trans\.? |posting |value |txn )?date|^posted|^dated?$/i,
  desc: /descr|narrat|particular|details|merchant|payee|remarks?|transaction$/i,
  debit: /^(debit|withdraw|dr\b|paid out|money out|amount out)|withdrawal/i,
  credit: /^(credit|deposit|cr\b|paid in|money in|amount in)|deposit/i,
  amount: /^(transaction )?amount|^value$/i,
  balance: /balance/i,
  ref: /ref|cheque|chq|utr|^id$/i,
};
/** Guess which column is which from the header row. */
export function guessMapping(headers) {
  const m = {};
  headers.forEach((h, i) => { for (const k of Object.keys(NAMES)) if (m[k] == null && NAMES[k].test(h.trim())) { m[k] = i; break; } });
  if (m.date == null) { const i = headers.findIndex((h) => /date/i.test(h)); if (i >= 0) m.date = i; }
  return m;
}
/** Finds the header row (first row that contains a date-like column name plus another known column). */
export function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) { const m = guessMapping(rows[i]); if (m.date != null && (m.desc != null || m.amount != null || m.debit != null)) return i; }
  return 0;
}

export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b\d{4,}\b/g, ' ').replace(/\s+/g, ' ').trim();
export const fingerprint = (date, amount, desc) => `${date}|${Math.round(amount * 100)}|${norm(desc).slice(0, 40)}`;

/** Turns CSV rows + a mapping into entries { date, desc, amount (signed: negative = money out), balance, ref, fp } and a skipped count. */
export function toEntries(rows, map, { header = 0, monthFirst = false } = {}) {
  const out = []; let skipped = 0;
  for (const r of rows.slice(header + 1)) {
    const date = parseDate(r[map.date], { monthFirst });
    let amt = null;
    if (map.debit != null || map.credit != null) {
      const d = parseAmount(r[map.debit]), c = parseAmount(r[map.credit]);
      if (d) amt = -Math.abs(d); else if (c) amt = Math.abs(c);
      else if (d === 0 || c === 0) amt = 0;
    } else if (map.amount != null) amt = parseAmount(r[map.amount]);
    if (!date || amt == null || amt === 0) { skipped++; continue; }
    const desc = (r[map.desc] || '').replace(/\s+/g, ' ').trim();
    out.push({ date, desc, amount: Math.round(amt * 100) / 100, balance: map.balance != null ? parseAmount(r[map.balance]) : null, ref: map.ref != null ? r[map.ref] : '', fp: fingerprint(date, amt, desc) });
  }
  return { entries: out, skipped };
}

/** Marks entries that already exist. existing = [{date, amount(number, signed), desc, fp}] for the same account. */
export function markDuplicates(entries, existing) {
  const fps = new Set(existing.map((e) => e.fp).filter(Boolean));
  const byKey = new Map(); for (const e of existing) { const k = `${e.date}|${Math.round(e.amount * 100)}`; byKey.set(k, (byKey.get(k) || 0) + 1); }
  const seen = new Map();
  return entries.map((e) => {
    if (e.fp && fps.has(e.fp)) return { ...e, dup: 'imported' };
    const k = `${e.date}|${Math.round(e.amount * 100)}`, n = (seen.get(k) || 0) + 1; seen.set(k, n);
    if ((byKey.get(k) || 0) >= n) return { ...e, dup: 'maybe' };       // same day and amount already recorded by hand
    return e;
  });
}

const RULES = [
  [/careem|uber|rta|salik|nol |taxi|parking|enoc|adnoc|eppco|petrol|fuel/i, 'transport'],
  [/carrefour|lulu|spinneys|union coop|choithrams|waitrose|noon minutes|grocer|supermarket|nesto|big basket|bigbasket|dmart|reliance fresh/i, 'groceries'],
  [/talabat|deliveroo|zomato|swiggy|restaurant|cafe|coffee|starbucks|mcdonald|kfc|pizza/i, 'dining'],
  [/dewa|sewa|fewa|addc|aadc|kseb|electric|water bill|utility/i, 'utilities'],
  [/etisalat|e&|\bdu\b|vi |vodafone|airtel|jio|bsnl|telecom|mobile recharge|broadband/i, 'telecom'],
  [/netflix|spotify|apple\.com|google \*|youtube|amazon prime|disney|anghami|icloud|openai|chatgpt|subscription/i, 'subscriptions'],
  [/insurance|policy|premium|lic /i, 'insurance'],
  [/school|tuition|college|university|fees/i, 'education'],
  [/salary|payroll|wages/i, 'salary'],
  [/pharmacy|hospital|clinic|medical|aster|nmc|apollo/i, 'health'],
  [/amazon|noon\.com|shein|flipkart|myntra|ikea|mall|retail/i, 'shopping'],
];
/** Rough category family for a description; the app maps this to the user's own category names. */
export function guessFamily(desc) { for (const [re, f] of RULES) if (re.test(desc)) return f; return ''; }

// ------------------------------------------------------------------ emails
const CUR_WORDS = { aed: 'AED', dhs: 'AED', dh: 'AED', 'د.إ': 'AED', inr: 'INR', rs: 'INR', '₹': 'INR', usd: 'USD', us$: 'USD', '$': 'USD', eur: 'EUR', '€': 'EUR', gbp: 'GBP', '£': 'GBP', sar: 'SAR' };
const CUR = String.raw`AED|DHS?|د\.إ|INR|Rs|USD|US\$|EUR|GBP|SAR|₹|\$|€|£`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const MONEY_RE = new RegExp(String.raw`(?:^|[^A-Za-z])(${CUR})\.?\s*(${NUM})|(${NUM})\s*(AED|DHS?|INR|USD|EUR|GBP|SAR|د\.إ)(?![A-Za-z])`, 'gi');
// Words that usually sit next to the amount actually paid or owed.
const KEY_RE = /((?<!sub)total|amount(?: due| charged| paid)?|grand total|you(?:'ll| will)? (?:be )?(?:paid|charged|pay)|charged|price|payable|outstanding|balance due|plan)\W{0,40}$/i;
/** All money amounts in a text, in order: [{amount, cur, at, key}]; key = labelled as a total/amount. */
export function allMoney(text) {
  const t = String(text || '').replace(/[  ]/g, ' '), out = [];
  for (const m of t.matchAll(MONEY_RE)) {
    const c = (m[1] || m[4]).toLowerCase(), cur = CUR_WORDS[c] || (/^rs/.test(c) ? 'INR' : /^dh/.test(c) ? 'AED' : c.toUpperCase());
    const n = parseFloat((m[2] || m[3]).replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0) out.push({ amount: n, cur, at: m.index, key: KEY_RE.test(t.slice(Math.max(0, m.index - 60), m.index + 1)) });
  }
  return out;
}
/** The amount that matters in a text: the first one labelled Total/Amount/Charged…, else the first one. "AED 1,234.50", "Rs. 899", "₹1,200", "Dhs. 39", "US$9.99". */
export function findMoney(text) {
  const all = allMoney(text); if (!all.length) return null;
  const totals = all.filter((x) => x.key);
  const near = (x, re) => re.test(String(text).replace(/[\u00a0\u202f]/g, ' ').slice(Math.max(0, x.at - 60), x.at + 1)),
    pick = totals.find((x) => near(x, /grand total|amount (?:due|charged|paid)/i)) || totals.find((x) => near(x, /(?<!sub)total/i)) || totals[0] || all[0];
  return { amount: pick.amount, cur: pick.cur };
}
/** Due date near words like "due", "pay by", "expires". */
export function findDue(text, { monthFirst = false } = {}) {
  const t = String(text || '');
  const m = t.match(/(?:(?:next )?billing date|next (?:payment|charge)(?: date)?|renewal date|due(?: date| on| by)?|pay(?:ment)? by|before|expires?(?: on)?|renews? on|valid (?:till|until))\s*[:\-]?\s*(\d{1,2}[-/. ][A-Za-z]{3,9}[-/. ,]+\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2})/i);
  return m ? parseDate(m[1], { monthFirst }) : null;
}
const BILLER = [
  [/dewa/i, 'DEWA', 'electricity'], [/sewa/i, 'SEWA', 'electricity'], [/fewa/i, 'FEWA', 'electricity'], [/addc|aadc/i, 'ADDC / AADC', 'electricity'],
  [/etisalat|e&/i, 'Etisalat (e&)', 'telecom'], [/\bdu\b|emirates integrated/i, 'du', 'telecom'], [/airtel/i, 'Airtel', 'telecom'], [/vodafone|\bvi\b/i, 'Vi', 'telecom'], [/jio/i, 'Jio', 'telecom'],
  [/kseb/i, 'KSEB', 'electricity'], [/netflix/i, 'Netflix', 'subscription'], [/spotify/i, 'Spotify', 'subscription'], [/apple/i, 'Apple', 'subscription'], [/google/i, 'Google', 'subscription'],
  [/insurance|policy/i, 'Insurance', 'insurance'], [/school|tuition/i, 'School', 'education'],
];
/**
 * Classifies an email from its sender, subject and snippet. Returns null when it does not look financial.
 * kind: 'bill' (something to pay), 'receipt' (already paid), 'renewal'.
 */
export function readMail({ from = '', subject = '', snippet = '', body = '', date = '' }, opts = {}) {
  const text = `${subject}. ${snippet}`, low = text.toLowerCase();
  const money = findMoney(text) || findMoney(body), due = findDue(text, opts) || findDue(body, opts);
  const isReceipt = /receipt|payment (?:received|successful|confirmation)|thank you for your payment|paid|invoice paid|order confirm|you(?:'ve| have) paid|debited|charged|spent|was used|purchase|transaction (?:alert|of)/.test(low);
  const isBill = /\bbill\b|invoice|statement is ready|amount due|payment due|due date|outstanding|pay now|reminder/.test(low);
  const isRenew = /renew|expir|will be charged|auto-?renew|subscription|membership/.test(low);
  if (!money && !due && !isBill && !isReceipt && !isRenew) return null;
  if (!isBill && !isReceipt && !isRenew) return null;
  const kind = isReceipt && !/amount due|payment due|pay now/.test(low) ? 'receipt' : isRenew && !isBill ? 'renewal' : 'bill';
  const who = BILLER.find(([re]) => re.test(`${from} ${subject}`));
  const sender = (from.match(/^"?([^"<]+?)"?\s*</) || [])[1] || (from.match(/@([\w.-]+)/) || [])[1] || from;
  // Card and bank alerts ("…used for AED 45.00 at CARREFOUR on …"): the shop is after "at", not the bank's name.
  const bank = /bank|enbd|emirates nbd|\bfab\b|adcb|mashreq|rakbank|\bcbd\b|dib\b|adib|hsbc|citi|hdfc|icici|\bsbi\b|axis|kotak|federal bank|south indian bank|amex|american express/i.test(from);
  const at = bank ? (`${subject}. ${snippet} ${body.slice(0, 2000)}`.match(/\b(?:at|to|towards|merchant[:\s]+)\s+([A-Za-z0-9][\w&'*.\- ]{2,40}?)(?=\s+(?:on|dated|via|using|for|with|ref)\b|[.,;]|\s*$)/i) || [])[1] : '';
  if (at && !who) return { kind, merchant: at.trim(), cat: 'other', amount: money?.amount ?? null, cur: money?.cur ?? null, due: due || null, date: parseDate(date) || (date ? String(date).slice(0, 10) : ''), subject: subject.slice(0, 120), alert: true };
  return { kind, merchant: who ? who[1] : sender.trim().slice(0, 40), cat: who ? who[2] : 'other', amount: money?.amount ?? null, cur: money?.cur ?? null, due: due || null, date: parseDate(date) || (date ? String(date).slice(0, 10) : ''), subject: subject.slice(0, 120) };
}
