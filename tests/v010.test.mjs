// 0.10.0: PDF statements, Reno App and My Gold links, month-end email helpers, insurance reminders. Synthetic data only.
import './_env.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as ST from '../js/statement.js';
import { summarise } from '../js/renolink.js';
import { check } from '../js/goldlink.js';
import { lastMonth } from '../js/monthmail.js';
import { build } from '../js/ics.js';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { if (c) pass++; else { fail++; console.log('FAIL', n, x); } };

// statement text parsing
const bank = ['Opening Balance   10,000.00', '02/11/2026   CARREFOUR MOE   250.50   9,749.50', '   POS 1234', '05/11/2026   SALARY NOV   20,000.00   29,749.50', 'Closing Balance   29,749.50'];
let r = ST.rowsFromLines(bank);
ok('bank rows', r.rows.length === 2);
ok('bank debit by balance', r.rows[0].debit === 250.5 && r.rows[0].desc === 'CARREFOUR MOE POS 1234');
ok('bank credit by balance', r.rows[1].credit === 20000);
ok('closing', r.closing === 29749.5 && r.opening === 10000);
r = ST.rowsFromLines(['Citibank statement 2026', '03 Nov   AMAZON.AE   1,299.00', '10 Nov   PAYMENT - THANK YOU   5,000.00 Cr', '15-Nov-26   NOON.COM   350.25']);
ok('card rows', r.rows.length === 3 && r.rows[0].debit === 1299 && r.rows[1].credit === 5000 && r.rows[2].date === '2026-11-15');
r = ST.rowsFromLines(['01-Nov-2026 01-Nov-2026 UPI/CR/1234/RAHUL 5,000.00 55,000.00', '02-Nov-2026 02-Nov-2026 ATM WDL 2,000.00 53,000.00']);
ok('indian two dates + UPI credit', r.rows.length === 2 && r.rows[0].credit === 5000 && r.rows[1].debit === 2000);
ok('csv header', ST.toCSV(r.rows).startsWith('Date,Description,Debit,Credit,Balance\n2026-11-01,'));
ok('mask', ST.mask('A/c 10012345678901 card 4111 1111 1111 1234') === 'A/c XXXX8901 card XXXX1234');

// real PDF with a password (pdf.js, as in the app)
const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
pdfjs.GlobalWorkerOptions.workerSrc = here('../vendor/pdfjs/pdf.worker.min.mjs');
const bytes = new Uint8Array(readFileSync(here('./fixtures/statement-locked.pdf')));
try { await ST.pdfLines(bytes.slice(), null); ok('needs password', false); } catch (e) { ok('needs password', e instanceof ST.PasswordNeeded && e.code === 'need', e.message); }
try { await ST.pdfLines(bytes.slice(), 'wrong'); ok('wrong password', false); } catch (e) { ok('wrong password', e instanceof ST.PasswordNeeded && e.code === 'wrong', e.message); }
const res = await ST.pdfToCSV(bytes.slice(), 'TEST1990');
ok('pdf rows', res.rows === 4, `${res.rows}\n${res.lines.join('\n')}`);
ok('pdf csv', /2026-11-01,UPI\/CR\/631234\/RAHUL K,,5000\.00,55000\.00/.test(res.csv) && /2026-11-02,ATM WDL KOCHI,2000\.00,,53000\.00/.test(res.csv) && /INTEREST PAID,,312\.40/.test(res.csv), res.csv);
ok('pdf closing', res.closing === 40812.4);

// Reno App summary
const s = summarise({ totalBudget: 1500000, payments: [{ amount: 400000, status: 'Paid' }, { amount: '250000' }, { amount: 50000, status: 'Pending' }], categories: [] });
ok('reno paid', s.paid === 650000 && s.pending === 50000 && s.remaining === 850000 && s.cur === 'INR');
ok('reno planned budget', summarise({ totalBudget: 0, payments: [], categories: [{ quoted: 100000, contingency: 0.1 }] }).budget === 110000);
ok('reno overspent', summarise({ totalBudget: 100, payments: [{ amount: 150 }] }).remaining === 0);

// My Gold value
const g = check({ kind: 'zakat-summary', app: 'my-gold', amounts: { AED: 1000, INR: 23000 }, value: { AED: 40000, INR: 920000, bad: 5, USD: -1 } });
ok('gold value', g.value.AED === 40000 && g.value.INR === 920000 && !('bad' in g.value) && !('USD' in g.value));
ok('gold old file', Object.keys(check({ kind: 'zakat-summary', app: 'my-gold', amounts: { AED: 1 } }).value).length === 0);

// month-end
ok('last month', lastMonth('2026-12-05') === '2026-11' && lastMonth('2026-01-02') === '2025-12');

// insurance: extra calendar reminder 30 days before
const ics = build([{ key: 'bill:x', date: '2027-03-01', title: 'Parents health insurance due', every: 12, remind: 30 }], { remind: [1], now: new Date('2026-12-05T00:00:00Z') });
ok('ics 30 day alarm', /TRIGGER:-P29DT15H/.test(ics) && /TRIGGER:-PT15H/.test(ics) && /RRULE:FREQ=YEARLY/.test(ics), ics);

console.log(fail ? `${fail} failed, ${pass} passed` : `${pass}/${pass} passed`);
process.exit(fail ? 1 : 0);
