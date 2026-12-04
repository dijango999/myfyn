// The accounting engine. Pure functions only: same inputs, same answer, no storage, no screen.
// Double entry: every transaction becomes postings to accounts, plus income/expense "flows".
// The brief's rules (s13) fall out of the transaction types below.
import { convert, monthKey } from './money.js';

export const ACCOUNT_TYPES = {
  bank: { label: 'Bank account', group: 'cash', side: 'asset' },
  cash: { label: 'Cash', group: 'cash', side: 'asset' },
  wallet: { label: 'Wallet', group: 'cash', side: 'asset' },
  fd: { label: 'Fixed deposit', group: 'savings', side: 'asset' },
  savings: { label: 'Savings / investment', group: 'savings', side: 'asset' },
  receivable: { label: 'Money owed to me', group: 'owed', side: 'asset' },
  deposit: { label: 'Refundable deposit', group: 'owed', side: 'asset' },
  card: { label: 'Credit card', group: 'cards', side: 'liability' },
  loan: { label: 'Loan', group: 'loans', side: 'liability' },
  payable: { label: 'Money I owe', group: 'loans', side: 'liability' },
};
export const GROUPS = { cash: 'Bank & cash', savings: 'Savings & deposits', owed: 'Owed to me', cards: 'Credit cards', loans: 'Loans & money I owe' };
export const isLiability = (a) => ACCOUNT_TYPES[a?.type]?.side === 'liability';

export const TX_TYPES = {
  expense: { label: 'Expense', needs: ['account', 'category'] },
  income: { label: 'Income', needs: ['account', 'category'] },
  transfer: { label: 'Transfer', needs: ['account', 'toAccount'] },
  'card-payment': { label: 'Card payment', needs: ['account', 'toAccount'] },
  'loan-payment': { label: 'Loan / EMI payment', needs: ['account', 'toAccount'] },
  lend: { label: 'Lend money', needs: ['account', 'toAccount'] },
  borrow: { label: 'Borrow money', needs: ['account', 'toAccount'] },
  refund: { label: 'Refund', needs: ['account', 'category'] },
  company: { label: 'Company expense (to claim)', needs: ['account', 'toAccount'] },
  adjustment: { label: 'Balance adjustment', needs: ['account'] },
};

export const DEFAULT_CATEGORIES = {
  expense: ['Groceries', 'Restaurants', 'Household', 'Utilities', 'Internet & mobile', 'Fuel', 'Vehicle maintenance', 'Insurance', 'Education', 'Medical', 'Rent', 'Property', 'Construction', 'Taxes', 'Travel', 'Shopping', 'Subscriptions', 'Family', 'Gifts', 'Charity', 'Zakat', 'Loan interest', 'Bank charges', 'Miscellaneous'],
  income: ['Salary', 'Overtime', 'Bonus', 'Allowance', 'Freelance', 'Business', 'Rent received', 'Investment income', 'Interest', 'Gift received', 'Other income'],
};
export const SYS_CAT = { bankCharges: 'Bank charges', loanInterest: 'Loan interest', interest: 'Interest' };

/**
 * A transaction → { postings: [{account, amount}], flows: [{kind:'income'|'expense', category, amount, currency}] }.
 * amount values are minor units in the account's (or transaction's) currency.
 */
export function postings(tx, catByName = {}) {
  const P = [], F = [];
  const amt = tx.amount | 0, fee = tx.fee | 0, cur = tx.currency;
  const to = tx.toAmount != null ? tx.toAmount | 0 : amt;
  const feeFlow = () => { if (fee) { P.push({ account: tx.account, amount: -fee }); F.push({ kind: 'expense', category: catByName[SYS_CAT.bankCharges] || SYS_CAT.bankCharges, amount: fee, currency: cur }); } };
  switch (tx.type) {
    case 'expense': P.push({ account: tx.account, amount: -amt }); F.push({ kind: 'expense', category: tx.category, amount: amt, currency: cur }); break;
    case 'income': P.push({ account: tx.account, amount: amt }); F.push({ kind: 'income', category: tx.category, amount: amt, currency: cur }); break;
    case 'refund': P.push({ account: tx.account, amount: amt }); F.push({ kind: 'expense', category: tx.category, amount: -amt, currency: cur }); break;
    // Moving money between your own accounts (incl. card repayments, lending, borrowing, FDs,
    // family transfers, loan disbursements): never income or expense — only the fee is an expense.
    case 'transfer': case 'card-payment': case 'lend': case 'borrow': case 'company':
      P.push({ account: tx.account, amount: -amt }, { account: tx.toAccount, amount: to }); feeFlow(); break;
    // EMI: principal reduces the loan, interest is an expense.
    case 'loan-payment': {
      const interest = tx.interest | 0, principal = tx.principal != null ? tx.principal | 0 : amt - interest;
      P.push({ account: tx.account, amount: -amt }, { account: tx.toAccount, amount: principal });
      if (interest) F.push({ kind: 'expense', category: catByName[SYS_CAT.loanInterest] || SYS_CAT.loanInterest, amount: interest, currency: cur });
      feeFlow(); break;
    }
    case 'adjustment': P.push({ account: tx.account, amount: amt }); break;
    default: break;
  }
  return { postings: P, flows: F };
}

/** Checks a transaction before it is saved. Returns an error message or null. */
export function validate(tx, accounts) {
  const t = TX_TYPES[tx.type]; if (!t) return 'Choose what kind of transaction this is.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.date || '')) return 'Choose a date.';
  if (!Number.isInteger(tx.amount) || (tx.type !== 'adjustment' && tx.amount <= 0)) return 'Enter an amount above zero.';
  if (tx.type === 'adjustment' && tx.amount === 0) return 'An adjustment of zero changes nothing.';
  if (!accounts[tx.account]) return 'Choose an account.';
  if (t.needs.includes('category') && !tx.category) return 'Choose a category.';
  if (t.needs.includes('toAccount')) {
    if (!accounts[tx.toAccount]) return 'Choose where the money goes.';
    if (tx.toAccount === tx.account) return 'The two accounts must be different.';
    const a = accounts[tx.account], b = accounts[tx.toAccount];
    if (tx.type !== 'loan-payment' && a.currency !== b.currency && !(tx.toAmount > 0)) return `Enter the amount received in ${b.currency}.`;
  }
  if (tx.type === 'loan-payment') {
    if (accounts[tx.account].currency !== accounts[tx.toAccount].currency) return 'Pay a loan from an account in the same currency (transfer the money there first).';
    const i = tx.interest | 0, p = tx.principal != null ? tx.principal | 0 : tx.amount - i;
    if (i < 0 || p < 0 || p + i !== tx.amount) return 'Principal and interest must add up to the payment.';
  }
  if ((tx.fee | 0) < 0) return 'The fee can\'t be negative.';
  return null;
}

/** Balance of every account in its own currency: opening balance + all postings up to `until` (inclusive). */
export function balances(accounts, txs, until = '9999-12-31') {
  const b = {}; for (const [id, a] of Object.entries(accounts)) b[id] = (a.openingDate || '0000') <= until ? (a.opening | 0) : 0;
  for (const tx of txs) {
    if (tx.date > until) continue;
    for (const p of postings(tx).postings) if (p.account in b) b[p.account] += p.amount;
  }
  return b;
}

/** Value of a flow/posting in the reporting currency, using the rate saved with the transaction. */
export function inReporting(amount, cur, tx, reporting, latest) {
  if (cur === reporting) return amount;
  const saved = tx?.rates;
  if (saved?.[cur] && saved?.[reporting]) return convert(amount, cur, reporting, saved);
  return convert(amount, cur, reporting, latest) ?? 0;
}

/** Totals for a set of transactions: income, expense, by category, in the reporting currency. */
export function summarise(txs, { reporting, latest, filter = () => true, catName = (c) => c }) {
  let income = 0, expense = 0; const byCat = {}, byCatIncome = {};
  for (const tx of txs) {
    if (!filter(tx)) continue;
    for (const f of postings(tx).flows) {
      const v = inReporting(f.amount, f.currency, tx, reporting, latest);
      if (f.kind === 'income') { income += v; byCatIncome[catName(f.category)] = (byCatIncome[catName(f.category)] || 0) + v; }
      else { expense += v; byCat[catName(f.category)] = (byCat[catName(f.category)] || 0) + v; }
    }
  }
  return { income, expense, net: income - expense, byCat, byCatIncome };
}

/** Income and expense per month for the last n months ending at `endMonth` (YYYY-MM). */
export function monthly(txs, n, endMonth, opts) {
  const keys = []; let [y, m] = endMonth.split('-').map(Number);
  for (let i = 0; i < n; i++) { keys.unshift(`${y}-${String(m).padStart(2, '0')}`); if (--m === 0) { m = 12; y--; } }
  return keys.map((k) => ({ month: k, ...summarise(txs, { ...opts, filter: (t) => monthKey(t.date) === k && (opts.filter ? opts.filter(t) : true) }) }));
}

/** Net worth and its parts in the reporting currency (latest rates for balances). */
export function netWorth(accounts, bal, reporting, latest, filter = () => true) {
  const out = { assets: 0, liabilities: 0, cash: 0, cards: 0, loans: 0, owed: 0, savings: 0, missingRate: [] };
  for (const [id, a] of Object.entries(accounts)) {
    if (a.archived || !filter(a)) continue;
    const v = convert(bal[id] || 0, a.currency, reporting, latest);
    if (v == null) { out.missingRate.push(a.currency); continue; }
    const g = ACCOUNT_TYPES[a.type]?.group;
    if (isLiability(a)) out.liabilities += -v; else out.assets += v;
    if (g === 'cash') out.cash += v; else if (g === 'cards') out.cards += -v; else if (g === 'loans') out.loans += -v; else if (g === 'owed') out.owed += v; else if (g === 'savings') out.savings += v;
  }
  out.net = out.assets - out.liabilities;
  return out;
}

// ------------------------------------------------------------------ loans
/** Monthly instalment for principal P (minor), annual rate %, n months. */
export function emi(P, ratePct, n, method = 'reducing') {
  if (!(n > 0)) return 0;
  if (!ratePct || method === 'zero') return Math.round(P / n);
  if (method === 'flat') return Math.round((P + P * ratePct / 100 * n / 12) / n);
  const r = ratePct / 1200, f = (1 + r) ** n;
  return Math.round(P * r * f / (f - 1));
}

/** Full schedule: [{n, date, payment, interest, principal, balance}]. The last row absorbs rounding. */
export function schedule({ principal, ratePct = 0, months, method = 'reducing', start, payment }) {
  const rows = []; let bal = principal | 0; const pay = payment || emi(principal, ratePct, months, method);
  const flatInt = method === 'flat' ? Math.round(principal * ratePct / 100 * months / 12 / months) : 0;
  let [y, m, d] = (start || '2026-01-01').split('-').map(Number);
  for (let i = 1; i <= months && bal > 0; i++) {
    const interest = method === 'reducing' && ratePct ? Math.round(bal * ratePct / 1200) : method === 'flat' ? flatInt : 0;
    let principalPart = pay - interest;
    if (i === months || principalPart > bal) principalPart = bal;
    bal -= principalPart;
    const date = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, 28)).padStart(2, '0')}`;
    rows.push({ n: i, date, payment: principalPart + interest, interest, principal: principalPart, balance: bal });
    if (++m === 13) { m = 1; y++; }
  }
  return rows;
}

/** Suggested split for the next EMI given what is actually still owed. */
export function nextSplit(loan, outstanding) {
  const pay = loan.emi || emi(loan.principal, loan.ratePct, loan.months, loan.method);
  let interest = 0;
  if (loan.method === 'reducing' && loan.ratePct) interest = Math.round(outstanding * loan.ratePct / 1200);
  else if (loan.method === 'flat' && loan.ratePct) interest = Math.round(loan.principal * loan.ratePct / 100 / 12);
  const principal = Math.min(outstanding, Math.max(0, pay - interest));
  return { payment: principal + interest, principal, interest };
}

/** Remaining months and interest if paid as scheduled from `outstanding`; with an optional prepayment. */
export function payoff(loan, outstanding, prepay = 0) {
  const P = Math.max(0, outstanding - prepay), pay = loan.emi || emi(loan.principal, loan.ratePct, loan.months, loan.method);
  if (!P) return { months: 0, interest: 0 };
  if (loan.method !== 'reducing' || !loan.ratePct) {
    const months = Math.ceil(P / Math.max(1, pay - (loan.method === 'flat' ? Math.round(loan.principal * loan.ratePct / 1200) : 0)));
    return { months, interest: loan.method === 'flat' ? months * Math.round(loan.principal * loan.ratePct / 1200) : 0 };
  }
  let bal = P, months = 0, interest = 0;
  while (bal > 0 && months < 600) { const i = Math.round(bal * loan.ratePct / 1200); if (pay <= i) return { months: Infinity, interest: Infinity }; interest += i; bal -= pay - i; months++; }
  return { months, interest };
}

// ------------------------------------------------------------------ dates for cards and EMIs
export function nextDate(day, from) {
  if (!day) return null;
  const f = new Date(`${from}T12:00:00`); let y = f.getFullYear(), m = f.getMonth();
  const make = (yy, mm) => { const last = new Date(yy, mm + 1, 0).getDate(); return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`; };
  let d = make(y, m); if (d < from) { m++; if (m === 12) { m = 0; y++; } d = make(y, m); }
  return d;
}
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 864e5);

/** Upcoming card dues and EMIs in the next `days` days. */
export function upcoming(accounts, bal, today, days = 45) {
  const out = [];
  for (const [id, a] of Object.entries(accounts)) {
    if (a.archived) continue;
    if (a.type === 'card' && a.dueDay && (bal[id] || 0) < 0) { const d = nextDate(a.dueDay, today); out.push({ kind: 'card', account: id, date: d, amount: -bal[id], currency: a.currency, label: `${a.name} payment due`, min: a.minPct ? Math.round(-bal[id] * a.minPct / 100) : null }); }
    if (a.type === 'loan' && a.emiDay && (bal[id] || 0) < 0) { const d = nextDate(a.emiDay, today); out.push({ kind: 'emi', account: id, date: d, amount: Math.min(-bal[id], a.emi || emi(a.principal, a.ratePct, a.months, a.method)), currency: a.currency, label: `${a.name} EMI` }); }
    if (a.type === 'receivable' && a.dueDate && (bal[id] || 0) > 0) out.push({ kind: 'receivable', account: id, date: a.dueDate, amount: bal[id], currency: a.currency, label: `${a.name} to repay you` });
    if (a.type === 'payable' && a.dueDate && (bal[id] || 0) < 0) out.push({ kind: 'payable', account: id, date: a.dueDate, amount: -bal[id], currency: a.currency, label: `Repay ${a.name}` });
  }
  return out.filter((u) => u.date && daysBetween(today, u.date) <= days).sort((x, y) => (x.date < y.date ? -1 : 1));
}

/** Budget use for a month: [{budget, spent, left, pct}] in each budget's currency. */
export function budgetUse(budgets, txs, month, { latest, catName = (c) => c }) {
  return Object.entries(budgets).map(([id, b]) => {
    const s = summarise(txs, { reporting: b.currency, latest, catName, filter: (t) => monthKey(t.date) === month && (!b.country || t.country === b.country) });
    const spent = b.category ? (s.byCat[catName(b.category)] || 0) : s.expense;
    return { id, budget: b, spent, left: b.amount - spent, pct: b.amount ? spent / b.amount : 0 };
  }).sort((a, c) => c.pct - a.pct);
}

/** Goal progress from the real balances of its linked accounts (not counted again as assets). */
export function goalProgress(goal, accounts, bal, latest) {
  let saved = 0; for (const id of goal.accounts || []) if (accounts[id]) saved += convert(bal[id] || 0, accounts[id].currency, goal.currency, latest) || 0;
  saved += goal.extra | 0;
  return { saved, pct: goal.target ? Math.min(1, saved / goal.target) : 0, left: Math.max(0, goal.target - saved) };
}
