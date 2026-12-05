// PDF statements (0.10.0). Opens a bank or card statement PDF on this device, including ones locked with a password,
// and turns its transaction lines into the same rows the importer already shows for review. The PDF and its text stay
// on this device; nothing is sent anywhere unless you choose "Read with Gemini" for a layout MyFin can't follow.
import * as P from './parse.js';

let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import('../vendor/pdfjs/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  }
  return lib;
}
export class PasswordNeeded extends Error {
  constructor(wrong) { super(wrong ? 'That password did not open the statement.' : 'This statement is locked with a password.'); this.code = wrong ? 'wrong' : 'need'; }
}

/** Text lines of a PDF (top to bottom, page by page). Throws PasswordNeeded when a password is missing or wrong. */
export async function pdfLines(data, password) {
  const L = await pdfjs();
  let doc;
  try { doc = await L.getDocument({ data: data instanceof Uint8Array ? data : new Uint8Array(data), password: password || undefined, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise; }
  catch (e) { if (e?.name === 'PasswordException') throw new PasswordNeeded(e.code === 2); throw new Error('That PDF could not be read.'); }
  const lines = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 60); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      const rows = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = it.transform[5], x = it.transform[4];
        let r = rows.find((q) => Math.abs(q.y - y) <= 2.5);
        if (!r) { r = { y, cells: [] }; rows.push(r); }
        r.cells.push({ x, s: it.str, w: it.width || 0 });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) {
        r.cells.sort((a, b) => a.x - b.x);
        let t = '', end = null;
        for (const c of r.cells) { if (end != null) t += c.x - end > 6 ? '   ' : c.x - end > 0.8 && !/\s$/.test(t) ? ' ' : ''; t += c.s; end = c.x + c.w; }
        if (t.trim()) lines.push(t.replace(/\s+$/, ''));
      }
    }
  } finally { doc.destroy(); }
  return lines;
}

const MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const DATE_RE = new RegExp(`^\\s*(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}[ \\-](?:${MON})[a-z]*[ ,\\-]+\\d{2,4}|\\d{1,2}[ \\-](?:${MON})[a-z]*(?=\\s))`, 'i');
const AMT_RE = /(?:^|\s)(\(?-?(?:AED|INR|Rs\.?|₹)?\s?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})|\(?-?(?:AED|INR|Rs\.?|₹)?\s?\d+\.\d{2})\)?(?:\s?(Cr|CR|Dr|DR|cr|dr)\b)?\s*$/;
const SKIP = /opening balance|closing balance|balance (?:brought|carried) forward|b\/f|c\/f|total (?:debits?|credits?|amount)|statement (?:date|period)|page \d+ of/i;

function amountsAtEnd(s) {
  const out = []; let rest = s;
  for (let k = 0; k < 4; k++) {
    const m = rest.match(AMT_RE); if (!m) break;
    const v = P.parseAmount(m[1].replace(/[()]/g, '')); if (v == null) break;
    out.unshift({ v: Math.abs(v), neg: /^\(|^-/.test(m[1].trim()) || /dr/i.test(m[2] || ''), cr: /cr/i.test(m[2] || ''), mark: !!m[2] });
    rest = rest.slice(0, m.index);
  }
  return { nums: out, rest };
}

/**
 * Transaction rows from statement text lines. Uses the running balance where the statement has one to tell money in
 * from money out, otherwise Cr/Dr marks (credit card statements: unmarked = spent).
 * Returns { rows: [{ date, desc, debit, credit, balance }], opening, closing, year }.
 */
export function rowsFromLines(lines, { monthFirst = false, year = null } = {}) {
  const rows = []; let prevBal = null, opening = null, closing = null, last = null;
  const yearGuess = year || (() => { for (const l of lines) { const m = l.match(/\b(20\d{2})\b/); if (m) return +m[1]; } return new Date().getFullYear(); })();
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim(); if (!line) continue;
    if (/opening balance|balance brought forward|previous balance/i.test(line)) { const a = amountsAtEnd(line).nums; if (a.length) { const b = a[a.length - 1]; opening = prevBal = b.neg ? -b.v : b.v; } continue; }
    if (/closing balance|balance carried forward/i.test(line)) { const a = amountsAtEnd(line).nums; if (a.length) { const b = a[a.length - 1]; closing = b.neg ? -b.v : b.v; } continue; }
    const dm = line.match(DATE_RE);
    if (!dm) { if (last && !SKIP.test(line) && !amountsAtEnd(line).nums.length && line.length < 80 && last.desc.length < 120) last.desc = `${last.desc} ${line}`.trim(); continue; }
    if (SKIP.test(line)) continue;
    let ds = dm[1]; if (!/\d{2,4}\s*$/.test(ds.replace(/[a-z]+$/i, '').trim()) || new RegExp(`^\\d{1,2}[ \\-](?:${MON})[a-z]*$`, 'i').test(ds.trim())) ds = `${ds.trim()} ${yearGuess}`;
    const date = P.parseDate(ds.replace(/[ ,]+/g, ' ').replace(/(\d)\s+([A-Za-z])/, '$1 $2'), { monthFirst }) || P.parseDate(dm[1], { monthFirst });
    if (!date) continue;
    let body = line.slice(dm[0].length).trim().replace(DATE_RE, '').trim();     // a second (value) date
    const { nums, rest } = amountsAtEnd(body);
    if (!nums.length) continue;
    const desc = rest.replace(/\s{2,}/g, ' ').trim();
    // 1 number: the amount. 2: amount + balance. 3+: debit, credit, balance (one of the first two is usually 0).
    let amt = nums[0], bal = null, col = null;
    if (nums.length >= 2) { const b = nums[nums.length - 1]; bal = b.neg ? -b.v : b.v; }
    if (nums.length >= 3) { const d = nums[nums.length - 3], c = nums[nums.length - 2]; if (d.v && !c.v) { amt = d; col = true; } else if (c.v && !d.v) { amt = c; col = false; } else amt = d; }
    if (!(amt.v > 0)) continue;
    let out;
    if (bal != null && prevBal != null && Math.abs(Math.abs(bal - prevBal) - amt.v) < 0.02) out = bal < prevBal;
    else if (amt.mark) out = !amt.cr;
    else if (col != null) out = col;
    else out = !/(salary|credit|deposit|refund|reversal|cashback|received|inward|thank you|interest paid|(?:^|[\s/:-])(?:cr|by)(?=[\s/:-]|$))/i.test(desc);
    if (bal != null) prevBal = bal;
    last = { date, desc: desc || '(no description)', debit: out ? amt.v : null, credit: out ? null : amt.v, balance: bal };
    rows.push(last);
  }
  if (closing == null && rows.length && rows[rows.length - 1].balance != null) closing = rows[rows.length - 1].balance;
  return { rows, opening, closing };
}

const q = (s) => (/[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
/** CSV text the existing importer reads (one header line, ISO dates, positive debit/credit columns). */
export function toCSV(rows) {
  const out = ['Date,Description,Debit,Credit,Balance'];
  for (const r of rows) out.push([r.date, q(r.desc), r.debit != null ? r.debit.toFixed(2) : '', r.credit != null ? r.credit.toFixed(2) : '', r.balance != null ? r.balance.toFixed(2) : ''].join(','));
  return out.join('\n');
}
/** Account and card numbers hidden (all but the last 4 digits) before any text is shown to Gemini. */
export const mask = (t) => String(t).replace(/\b(\d[\d -]{7,}\d)\b/g, (m) => { const d = m.replace(/\D/g, ''); return d.length >= 9 ? `XXXX${d.slice(-4)}` : m; });

/** A PDF's bytes → CSV text for the importer. password is optional. Returns { csv, rows, closing, lines }. */
export async function pdfToCSV(data, password, opts) {
  const lines = await pdfLines(data, password);
  const r = rowsFromLines(lines, opts);
  return { csv: r.rows.length ? toCSV(r.rows) : '', rows: r.rows.length, closing: r.closing, lines };
}
