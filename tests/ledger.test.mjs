// Accounting rule tests (s13, s54) — synthetic data only. Run: node tests/ledger.test.mjs
import * as L from '../js/ledger.js';
import * as M from '../js/money.js';
let pass = 0, fail = 0;
const t = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra); } };
const acc = {
  aed: { type: 'bank', currency: 'AED', opening: 1000000, name: 'ENBD' },        // AED 10,000
  inr: { type: 'bank', currency: 'INR', opening: 0, name: 'Federal' },
  card: { type: 'card', currency: 'AED', opening: 0, limit: 2000000, dueDay: 15, minPct: 5, name: 'Card' },
  loan: { type: 'loan', currency: 'AED', opening: -6000000, principal: 6000000, ratePct: 6, months: 60, method: 'reducing', emiDay: 5, name: 'Car loan' },
  friend: { type: 'receivable', currency: 'AED', opening: 0, name: 'Ali' },
  claims: { type: 'receivable', currency: 'AED', opening: 0, name: 'Choppershoot claims' },
  fd: { type: 'fd', currency: 'AED', opening: 0, name: 'FD' },
};
const rates = { AED: 1, INR: 0.0435, USD: 3.6725 };
const tx = [
  { date: '2026-11-01', type: 'income', account: 'aed', amount: 2000000, currency: 'AED', category: 'Salary' },
  { date: '2026-11-02', type: 'expense', account: 'card', amount: 50000, currency: 'AED', category: 'Groceries' },
  { date: '2026-11-10', type: 'card-payment', account: 'aed', toAccount: 'card', amount: 50000, currency: 'AED' },
  { date: '2026-11-03', type: 'transfer', account: 'aed', toAccount: 'inr', amount: 230000, toAmount: 5000000, fee: 2500, currency: 'AED', rates: { AED: 1, INR: 0.046 } },
  { date: '2026-11-05', type: 'loan-payment', account: 'aed', toAccount: 'loan', amount: 116000, principal: 86000, interest: 30000, currency: 'AED' },
  { date: '2026-11-06', type: 'lend', account: 'aed', toAccount: 'friend', amount: 100000, currency: 'AED' },
  { date: '2026-11-20', type: 'transfer', account: 'friend', toAccount: 'aed', amount: 40000, currency: 'AED' },
  { date: '2026-11-07', type: 'company', account: 'card', toAccount: 'claims', amount: 30000, currency: 'AED' },
  { date: '2026-11-08', type: 'refund', account: 'card', amount: 10000, currency: 'AED', category: 'Groceries' },
  { date: '2026-11-09', type: 'transfer', account: 'aed', toAccount: 'fd', amount: 300000, currency: 'AED' },
  { date: '2026-11-11', type: 'expense', account: 'inr', amount: 3200000, currency: 'INR', category: 'Household', country: 'IN' },
];
const b = L.balances(acc, tx);
t('salary raises bank', b.aed === 1000000 + 2000000 - 50000 - 232500 - 116000 - 100000 + 40000 - 300000, b.aed);
t('cross-currency transfer: INR received, fee from AED side', b.inr === 5000000 - 3200000, b.inr);
t('card purchase then repayment leaves card owing only the company expense less refund', b.card === -50000 + 50000 - 30000 + 10000, b.card);
t('EMI principal reduces loan', b.loan === -6000000 + 86000, b.loan);
t('lending creates receivable, part repaid', b.friend === 60000, b.friend);
t('company expense is a receivable, not an expense', b.claims === 30000);
t('FD transfer is an asset move', b.fd === 300000);
const s = L.summarise(tx, { reporting: 'AED', latest: rates });
t('income = salary only', s.income === 2000000, s.income);
t('expenses = groceries − refund + fee + interest + household(INR→AED)', s.expense === 50000 - 10000 + 2500 + 30000 + Math.round(32000 * 0.0435 * 100), s.expense + ' ' + JSON.stringify(s.byCat));
t('card repayment is not a second expense', !('Card' in s.byCat) && s.byCat.Groceries === 40000);
t('transfers, lending and FD are not expenses', Object.keys(s.byCat).sort().join() === ['Bank charges', 'Groceries', 'Household', 'Loan interest'].join(), Object.keys(s.byCat));
const nw = L.netWorth(acc, b, 'AED', rates);
t('net worth = assets − liabilities', nw.net === nw.assets - nw.liabilities);
t('saved transaction rate is used, not today\'s', L.inReporting(5000000, 'INR', tx[3], 'AED', rates) === Math.round(50000 * 0.046 * 100));
t('validation: same account refused', L.validate({ type: 'transfer', date: '2026-01-01', amount: 1, account: 'aed', toAccount: 'aed' }, acc) !== null);
t('validation: cross-currency needs received amount', /received in INR/.test(L.validate({ type: 'transfer', date: '2026-01-01', amount: 100, account: 'aed', toAccount: 'inr' }, acc) || ''));
t('validation: EMI parts must add up', /add up/.test(L.validate({ type: 'loan-payment', date: '2026-01-01', amount: 100, principal: 50, interest: 40, account: 'aed', toAccount: 'loan' }, acc) || ''));
// loans
const e = L.emi(6000000, 6, 60, 'reducing');
t('reducing EMI matches formula (AED 60,000, 6%, 60m ≈ AED 1,159.97)', e === 115997, e);
const sch = L.schedule({ principal: 6000000, ratePct: 6, months: 60, method: 'reducing', start: '2026-01-05' });
t('schedule ends at zero', sch.at(-1).balance === 0 && sch.length === 60);
t('schedule principal sums to loan', sch.reduce((a, r) => a + r.principal, 0) === 6000000);
t('flat EMI', L.emi(1200000, 10, 12, 'flat') === 110000);
t('interest-free EMI', L.emi(1200000, 0, 12, 'zero') === 100000);
const sp = L.nextSplit(acc.loan, 6000000);
t('first EMI split: interest 300.00', sp.interest === 30000 && sp.principal === e - 30000);
const po = L.payoff(acc.loan, 6000000), po2 = L.payoff(acc.loan, 6000000, 1000000);
t('prepayment shortens loan and saves interest', po2.months < po.months && po2.interest < po.interest, JSON.stringify([po, po2]));
// upcoming
const up = L.upcoming(acc, b, '2026-11-25');
t('card due shows next 15th with minimum', up.some((u) => u.kind === 'card' && u.date === '2026-12-15' && u.min === 1000));
t('EMI due next 5th', up.some((u) => u.kind === 'emi' && u.date === '2026-12-05'));
t('next date clamps to month end', L.nextDate(31, '2026-02-10') === '2026-02-28');
// budgets / goals
const bu = L.budgetUse({ g: { category: 'Groceries', amount: 100000, currency: 'AED' } }, tx, '2026-11', { latest: rates });
t('budget spent counts refund', bu[0].spent === 40000 && bu[0].left === 60000);
const gp = L.goalProgress({ target: 1000000, currency: 'AED', accounts: ['fd'] }, acc, b, rates);
t('goal uses real FD balance', gp.saved === 300000 && Math.abs(gp.pct - 0.3) < 1e-9);
// money
t('toMinor parses', M.toMinor('1,234.5', 'AED') === 123450 && M.toMinor('0.125', 'KWD') === 125 && Number.isNaN(M.toMinor('1.234', 'AED')) && Number.isNaN(M.toMinor('abc', 'AED')));
M.setNumberFormat('indian'); t('Indian format', M.fmt(123456789, 'INR') === '₹12,34,567.89', M.fmt(123456789, 'INR'));
M.setNumberFormat('international'); t('International format', M.fmt(123456789, 'AED') === 'AED 1,234,567.89');
t('convert via AED', M.convert(100000, 'USD', 'AED', rates) === 367250);
const mo = L.monthly(tx, 3, '2026-11', { reporting: 'AED', latest: rates });
t('monthly gives 3 months, last has data', mo.length === 3 && mo[2].income === 2000000 && mo[0].income === 0);
console.log(`${pass}/${pass + fail} ledger tests passed`); process.exit(fail ? 1 : 0);
