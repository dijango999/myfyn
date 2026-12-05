// Phase 3 (part 1): bills, taxes & subscriptions, company claims, Zakat, connected services.
// Payments are ordinary ledger transactions linked to the bill (t.link), so nothing is counted twice.
import * as L from './ledger.js';
import * as M from './money.js';
import * as AU from './auth.js';
import * as GL from './goldlink.js';
import { install as installAssets } from './assets.js';
import { install as installImports } from './imports.js';
import { install as installConnect } from './connect.js';
import { install as installFamily } from './family.js';
import { ICONS as SICON } from './sections.js';
import { makeKit, addMonths, uid, COUNTRY_OPTS, CUR_OPTS, today, daysTo, when, tone, sum } from './lifekit.js';

const BILL_CATS = {
  telecom: ['Mobile & telecom', 'Internet & mobile'], electricity: ['Electricity', 'Utilities'], water: ['Water', 'Utilities'], broadband: ['Broadband', 'Internet & mobile'],
  gas: ['Gas / LPG', 'Utilities'], insurance: ['Insurance', 'Insurance'], tax: ['Government / property tax', 'Taxes'], vehicle: ['Vehicle renewal', 'Vehicle maintenance'],
  education: ['Education', 'Education'], subscription: ['Subscription', 'Subscriptions'], rent: ['Rent', 'Rent'], other: ['Other', 'Household'],
};
const GROUPS = { all: null, sub: ['subscription'], util: ['telecom', 'electricity', 'water', 'broadband', 'gas', 'rent'], ren: ['insurance', 'tax', 'vehicle', 'education'] };
const CYCLES = [[1, 'Monthly'], [3, 'Every 3 months'], [6, 'Every 6 months'], [12, 'Yearly'], [0, 'One-off']];
const CLAIM_STATUS = [['draft', 'Not submitted'], ['submitted', 'Submitted'], ['approved', 'Approved'], ['reimbursed', 'Reimbursed']];
const CASHLIKE = ['bank', 'cash', 'wallet', 'savings', 'fd'];

export function install(ctx, fin) {
  const { V, show, openSheet, closeSheet, toast, esc, ICON, ask, back } = ctx;
  const { form } = makeKit({ openSheet, closeSheet, esc });
  const S = {}, B = {}, UIs = { grp: 'all' };

  // ------------------------------------------------------------------ shared data helpers
  const rows = () => Object.entries(V.records('life')).map(([id, r]) => ({ ...r, id }));
  const of = (kind) => rows().filter((r) => r.kind === kind);
  const get = (id) => V.records('life')[id] ? { ...V.records('life')[id], id } : null;
  const put = (id, rec) => V.mutate('life', (r) => { r[id] = rec; });
  const del = (id) => V.mutate('life', (r) => { delete r[id]; });
  const patch = (id, p) => V.mutate('life', (r) => { if (r[id]) r[id] = { ...r[id], ...p }; });
  const money = (v, cur, o) => `<span class="amt">${esc(M.fmt(v, cur, o))}</span>`;
  const toRep = (D, v, cur) => M.convert(v, cur, D.rep, D.rates);
  const linked = (D, id) => D.tx.filter((t) => t.link === id);
  // A Zakat payment counts at what was actually given: in the given currency when it matches, else at the rate saved with it.
  const paidOn = (D, id, cur) => sum(linked(D, id).filter((t) => t.type === 'expense').map((t) => (t.given?.currency === cur ? t.given.amount : L.inReporting(t.amount, t.currency, t, cur, D.rates) || 0)));
  const alsoIn = (D, v, cur, to = 'INR') => (cur === to || !v ? '' : (() => { const x = M.convert(v, cur, to, D.rates); return x == null ? '' : ` (≈ ${M.fmt(x, to)})`; })());
  const payAccts = (D) => Object.entries(D.acc).filter(([, a]) => !a.archived && !['loan', 'payable', 'receivable', 'deposit'].includes(a.type)).sort((x, y) => x[1].name.localeCompare(y[1].name));
  const acctOpts = (D, list = payAccts(D)) => list.map(([id, a]) => [id, `${a.name} · ${a.currency}`]);
  async function catId(name, kind = 'expense') {
    const cats = V.records('categories'), hit = Object.entries(cats).find(([, c]) => c.name === name && c.kind === kind);
    if (hit) return hit[0];
    const id = uid('c'); await V.mutate('categories', (r) => { r[id] = { name, kind }; }); return id;
  }
  const txRow = (D, t) => `<button class="row" data-tx="${esc(t.id)}" data-doc="${esc(t._doc)}"><span class="ic">${t.type === 'income' ? '↙' : '↗'}</span><span><b>${esc(t.merchant || D.cats[t.category]?.name || 'Payment')}</b><span class="s">${esc(t.date)} · ${esc(D.acc[t.account]?.name || '')}${t.notes ? ` · ${esc(t.notes)}` : ''}</span></span><span class="end">${money(t.type === 'income' ? t.amount : -t.amount, t.currency, { sign: true })}</span></button>`;
  const bindTx = (root) => root.querySelectorAll('[data-tx]').forEach((b) => b.addEventListener('click', () => show('tx', { id: b.dataset.tx, doc: b.dataset.doc })));
  const crumb = (label) => `<p class="crumb"><button class="link" data-back>‹ ${esc(label)}</button></p>`;
  const chipRow = (name, opts, sel) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" aria-pressed="${String(sel) === String(v)}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const bindChips = (root, name, fn) => root.querySelector(`[data-seg="${name}"]`)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) fn(b.dataset.v); });
  const linkOpts = () => [['', 'None'], ...rows().filter((r) => r.kind === 'property' || r.kind === 'vehicle').map((r) => [r.id, `${r.kind === 'property' ? 'Property' : 'Vehicle'} · ${r.name}`])];
  const K = { V, show, openSheet, closeSheet, toast, esc, ICON, ask, back, form, rows, of, get, put, del, patch, money, toRep, linked, paidOn, payAccts, acctOpts, catId, txRow, bindTx, crumb, chipRow, bindChips, fin, linkOpts, S, B };

  // ------------------------------------------------------------------ due dates across the app
  function vehicleDates(v) {
    return [['insuranceExp', 'insurance'], ['regExp', 'registration'], ['warrantyExp', 'warranty ends'], ['serviceDate', 'service']].filter(([k]) => v[k]).map(([k, l]) => ({ date: v[k], label: `${v.name} · ${l}` }));
  }
  function dueItems(D) {
    const out = [];
    for (const b of of('bill')) {
      if (b.status === 'cancelled') continue;
      const d = b.status === 'trial' && b.trialEnd ? b.trialEnd : b.due; if (!d) continue;
      out.push({ screen: 'bill', id: b.id, date: d, label: `${b.nick || b.provider}${b.status === 'trial' ? ' · trial ends' : ''}`, amount: b.amount, cur: b.cur, est: b.fixed === false, auto: b.autopay, every: b.status === 'trial' ? 0 : Number(b.cycle) || 0, lead: Number(b.remindDays) || 0 });
    }
    for (const v of of('vehicle')) if (v.status !== 'sold') for (const x of vehicleDates(v)) out.push({ screen: 'vehicle', id: v.id, ...x });
    for (const f of of('fee')) {
      const left = (f.amount || 0) - (f.discount || 0) - paidOn(D, f.id, f.cur);
      const c = get(f.child); if (left > 0 && f.due && c) out.push({ screen: 'child', id: f.child, date: f.due, label: `${c.name} · ${f.ftype}`, amount: left, cur: f.cur });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  const dueRow = (u) => `<button class="row" data-due="${u.screen}" data-id="${esc(u.id)}"><span class="ic ${tone(u.date)}">${ICON.history}</span><span><b>${esc(u.label)}</b><span class="s">${esc(when(u.date))}${u.auto ? ' · autopay' : ''}${u.est ? ' · estimate' : ''}</span></span><span class="end">${u.amount ? money(u.amount, u.cur) : ''}</span></button>`;
  // Notification center: what is due, budgets over their limit, and things that don't add up.
  fin.setNotify((D, catName) => {
    const out = [], month = today().slice(0, 7);
    for (const u of dueItems(D)) {
      const n = daysTo(u.date); if (n > Math.max(7, u.lead || 0)) continue;
      out.push({ tone: n < 0 ? 'bad' : n <= 2 ? 'warn' : 'info', group: 'Due', title: `${u.label}${u.amount ? ` · ${M.fmt(u.amount, u.cur)}` : ''}`, text: n < 0 ? `Overdue since ${when(u.date)}` : `Due ${when(u.date)}${u.auto ? ' · autopay' : ''}`, go: u.screen, params: { id: u.id } });
    }
    for (const c of L.upcoming(D.acc, D.bal, today(), 7)) out.push({ tone: daysTo(c.date) <= 2 ? 'warn' : 'info', group: 'Due', title: `${c.label} · ${M.fmt(c.amount, c.currency)}`, text: `Due ${when(c.date)}`, go: 'account', params: { id: c.account } });
    for (const b of L.budgetUse(V.records('budgets'), D.tx, month, { latest: D.rates, catName: catName(D) })) {
      if (b.pct <= 0.85) continue;
      const name = b.budget.category ? catName(D)(b.budget.category) : 'All spending';
      out.push({ tone: b.pct > 1 ? 'bad' : 'warn', group: 'Spending', title: b.pct > 1 ? `Over budget: ${name}` : `Close to budget: ${name}`, text: `${M.fmt(b.spent, b.budget.currency)} of ${M.fmt(b.budget.amount, b.budget.currency)} this month (${Math.round(b.pct * 100)}%)`, go: 'plan' });
    }
    // Mismatches: a receipt in Gmail with no matching transaction (same amount within 3 days)
    const near = (x) => D.tx.some((t) => t.type !== 'income' && Math.abs(L.daysBetween(t.date, x.date || t.date)) <= 3 && x.cur === t.currency && Math.abs(t.amount - Math.round(x.amount * 10 ** M.dp(x.cur))) <= 1);
    for (const x of Object.values(V.records('inbox'))) {
      if (x.kind !== 'receipt' || x.amount == null || !x.cur || x.status === 'skip' || daysTo(x.date || today()) < -45) continue;
      if (!near(x)) out.push({ tone: 'warn', group: 'Mismatch', title: `Not in your records: ${x.merchant} · ${M.fmt(Math.round(x.amount * 10 ** M.dp(x.cur)), x.cur)}`, text: `Gmail receipt from ${x.date || 'recently'} has no matching transaction`, go: 'inbox' });
    }
    for (const [id, a] of Object.entries(D.acc)) {
      if (a.archived || !['bank', 'cash', 'wallet', 'savings'].includes(a.type) || (D.bal[id] || 0) >= 0) continue;
      out.push({ tone: 'bad', group: 'Mismatch', title: `${a.name} is below zero`, text: `${M.fmt(D.bal[id], a.currency)}: a deposit or transfer may be missing`, go: 'account', params: { id } });
    }
    const fresh = Object.values(V.records('inbox')).filter((x) => x.status === 'new').length;
    if (fresh) out.push({ tone: 'info', group: 'Gmail', title: `${fresh} new from Gmail`, text: 'Bills and receipts to review', go: 'inbox' });
    if (V.damaged().length) out.push({ tone: 'bad', group: 'Mismatch', title: 'Some data could not be opened', text: 'Restore a backup in Security', go: 'health' });
    const rank = { bad: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
  });
  // Home: everything to pay in the next 30 days (bills, renewals, fees, card payments, EMIs), in one figure.
  fin.setDueBlock((D, cards = []) => {
    const list = [];
    for (const u of dueItems(D)) {
      let d = u.date, n = 0;
      while (d && daysTo(d) <= 30 && n++ < 40) { list.push({ ...u, date: d, late: daysTo(d) < 0 }); if (!u.every) break; d = addMonths(d, u.every); }
    }
    for (const c of cards) if (daysTo(c.date) <= 30) list.push({ label: c.label, date: c.date, amount: c.amount, cur: c.currency, card: true, late: daysTo(c.date) < 0 });
    if (!list.length && !of('bill').length && !cards.length) return '';
    let total = 0, bills = 0, cardsT = 0, noAmt = 0; const other = {};
    for (const x of list) {
      if (!x.amount) { noAmt++; continue; }
      const v = M.convert(x.amount, x.cur || D.rep, D.rep, D.rates);
      if (v == null) { other[x.cur] = (other[x.cur] || 0) + x.amount; continue; }
      total += v; if (x.card) cardsT += v; else bills += v;
    }
    const late = list.filter((x) => x.late).length, next = list.filter((x) => !x.late).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    const parts = [`${list.length} payment${list.length === 1 ? '' : 's'}`, bills ? `bills ${M.fmt(bills, D.rep)}` : '', cardsT ? `cards & EMIs ${M.fmt(cardsT, D.rep)}` : ''].filter(Boolean).join(' · ');
    return `<button class="card due-card" data-go="bills"><small>To pay in the next 30 days</small><b class="due-big">${money(total, D.rep)}</b>
      <span class="s">${esc(parts)}${Object.entries(other).map(([c, a]) => ` · plus ${esc(M.fmt(a, c))}`).join('')}</span>
      ${next ? `<span class="s">Next: ${esc(next.label)}, ${esc(when(next.date))}</span>` : ''}
      ${late ? `<span class="s due-late">${late} overdue, included above</span>` : ''}${noAmt ? `<span class="s">${noAmt} without an amount yet</span>` : ''}</button>`;
  });
  // Home's second column: bills and renewals, Zakat, and the family companion. Each block says what to do when empty.
  fin.setLifeBlock((D) => {
    const items = dueItems(D).filter((u) => daysTo(u.date) <= 21).slice(0, 5), bills = of('bill').filter((b) => b.status !== 'cancelled');
    const billsHtml = `<h2 class="gh"><span>Bills & renewals</span><button class="link" data-go="bills">${bills.length ? 'All' : 'Add'}</button></h2>${items.length ? `<div class="card list">${items.map(dueRow).join('')}</div>`
      : `<div class="card empty"><p class="small">${bills.length ? 'Nothing due in the next 3 weeks.' : 'Add DEWA, rent, school fees, insurance and subscriptions once; MyFin then tracks every due date.'}</p>${bills.length ? '' : '<button class="btn sm" data-go="bills">Add a bill</button>'}</div>`}`;
    const z = of('zakat').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    let zakatHtml;
    if (z) {
      const nd = new Date(`${z.date}T12:00:00Z`); nd.setUTCDate(nd.getUTCDate() + 354); const nIso = nd.toISOString().slice(0, 10);
      const paid = paidOn(D, z.id, z.rep), left = Math.max(0, (z.total || 0) - paid);
      zakatHtml = `<button class="card side-card" data-go="zakat"><span class="sc-ic">${SICON.zakat}</span><span><small>Zakat ${esc(z.hijriYear || z.date.slice(0, 4))}</small><b>${left ? `${esc(M.fmt(left, z.rep))} still to pay` : 'Paid in full'}</b>${left && alsoIn(D, left, z.rep) ? `<span class="s">${esc(alsoIn(D, left, z.rep).slice(2, -1))} in rupees</span>` : ''}<span class="s">Next Zakat year ${esc(when(nIso))}</span></span></button>`;
    } else zakatHtml = `<button class="card side-card" data-go="zakat"><span class="sc-ic">${SICON.zakat}</span><span><small>Zakat</small><b>Work it out once</b><span class="s">From your accounts, with your gold from My Gold</span></span></button>`;
    const fc = V.records('family').cfg, fa = fc && D.acc[fc.acct];
    let famHtml = '';
    if (fa) {
      const month = today().slice(0, 7), spent = sum(D.tx.filter((t) => t.account === fc.acct && t.type === 'expense' && t.date.startsWith(month)).map((t) => t.amount));
      famHtml = `<button class="card side-card" data-go="family"><span class="sc-ic">${SICON.family}</span><span><small>${esc(fc.name)} · this month</small><b>${esc(M.fmt(spent, fa.currency))} spent</b><span class="s">${esc(M.fmt(D.bal[fc.acct] || 0, fa.currency))} left in their account</span></span></button>`;
    }
    return `${billsHtml}<h2>Zakat & family</h2>${zakatHtml}${famHtml || `<button class="card side-card" data-go="family"><span class="sc-ic">${SICON.family}</span><span><small>Family companion</small><b>Track the India household</b><span class="s">A family member records spending on their phone</span></span></button>`}`;
  });
  const bindDue = (root) => root.querySelectorAll('[data-due]').forEach((b) => b.addEventListener('click', () => show(b.dataset.due, { id: b.dataset.id })));

  // ------------------------------------------------------------------ bills
  const monthlyOf = (b) => (b.cycle ? (b.amount || 0) / b.cycle : 0);
  function detect(D) {
    const known = of('bill').map((b) => `${b.provider} ${b.nick || ''}`.toLowerCase());
    const by = {};
    for (const t of D.tx) if (t.type === 'expense' && t.merchant && !t.link) (by[t.merchant.trim().toLowerCase()] ||= []).push(t);
    const out = [];
    for (const [m, ts] of Object.entries(by)) {
      if (ts.length < 3 || known.some((k) => k.includes(m))) continue;
      const s = [...ts].sort((a, b) => (a.date < b.date ? -1 : 1)), gaps = s.slice(1).map((t, i) => L.daysBetween(s[i].date, t.date)).sort((a, b) => a - b);
      const g = gaps[Math.floor(gaps.length / 2)], amts = s.map((t) => t.amount).sort((a, b) => a - b), med = amts[Math.floor(amts.length / 2)];
      const cycle = g >= 26 && g <= 35 ? 1 : g >= 85 && g <= 95 ? 3 : g >= 355 && g <= 375 ? 12 : 0;
      if (!cycle || amts.some((a) => Math.abs(a - med) > med * 0.15)) continue;
      const last = s[s.length - 1];
      out.push({ merchant: ts[0].merchant.trim(), cycle, amount: last.amount, cur: last.currency, due: addMonths(last.date, cycle), acct: last.account, country: last.country });
    }
    return out.slice(0, 4);
  }
  const billFields = (D) => [
    { k: 'provider', label: 'Provider', t: 'text', req: true, ph: 'e.g. DEWA, du, KSEB, Netflix' },
    { k: 'nick', label: 'Nickname', t: 'text', ph: 'e.g. Marina flat electricity' },
    { k: 'cat', label: 'Type', t: 'sel', opts: Object.entries(BILL_CATS).map(([k, v]) => [k, v[0]]) },
    { k: 'country', label: 'Country', t: 'sel', opts: COUNTRY_OPTS },
    { k: 'cur', label: 'Currency', t: 'sel', opts: CUR_OPTS },
    { k: 'amount', label: 'Usual amount', t: 'money' },
    { k: 'fixed', t: 'chk', label: 'Same amount every time (untick if it varies; it is then shown as an estimate)' },
    { k: 'cycle', label: 'Repeats', t: 'sel', opts: CYCLES },
    { k: 'due', label: 'Next due date', t: 'date' },
    { k: 'status', label: 'Status', t: 'sel', opts: [['active', 'Active'], ['trial', 'Free trial'], ['cancelled', 'Cancelled']] },
    { k: 'trialEnd', label: 'Trial ends on', t: 'date', hint: 'Only for a free trial: you are reminded before it turns into a charge.' },
    { k: 'autopay', t: 'chk', label: 'Paid automatically (autopay)' },
    { k: 'link', label: 'Belongs to', t: 'sel', opts: linkOpts() },
    { k: 'acct', label: 'Usually paid from', t: 'sel', opts: [['', '—'], ...acctOpts(D)] },
    { k: 'ref', label: 'Customer / consumer / policy number', t: 'text', hint: 'Stored encrypted in your vault. Never type a password here.' },
    { k: 'insured', label: 'Who is covered (insurance)', t: 'text', ph: 'e.g. Me, wife, 2 children' },
    { k: 'cover', label: 'Sum insured (insurance)', t: 'money' },
    { k: 'remindDays', label: 'Remind me this many days before', t: 'num', hint: 'Insurance: 30 gives time to compare and renew. Leave empty for the usual week.' },
    { k: 'portal', label: 'Official website (optional)', t: 'text', ph: 'https://…' },
    { k: 'notes', label: 'Notes', t: 'text' },
  ];
  function billSheet(id, preset = {}, after) {
    const D = fin.load(), cur = id ? get(id) : null;
    const v = cur || { kind: 'bill', fixed: true, cycle: 1, status: 'active', country: 'AE', cur: D.rep, cat: 'other', due: today(), ...preset };
    form({
      title: id ? 'Edit bill' : 'New bill or subscription', fields: billFields(D), values: v,
      onDelete: id ? async () => { if (!await ask({ title: 'Delete this bill?', text: 'Its past payments stay in your transactions.', ok: 'Delete', danger: true })) throw new Error('Not deleted.'); await del(id); show('bills'); } : null,
      onSave: async (o) => {
        if (o.portal && !/^https:\/\//i.test(o.portal)) throw new Error('The website must start with https://');
        if (o.cycle != null) o.cycle = Number(o.cycle);
        if (o.remindDays != null && o.remindDays !== '') { o.remindDays = Math.round(Number(o.remindDays)); if (!(o.remindDays >= 0 && o.remindDays <= 120)) throw new Error('Remind between 0 and 120 days before.'); } else o.remindDays = null;
        await put(id || uid('b'), { ...(cur || {}), ...v, ...o, kind: 'bill', cycle: o.cycle });
        if (after) await after();
        show(id ? 'bill' : 'bills', id ? { id } : {});
      },
    });
  }
  function paySheet(id) {
    const D = fin.load(), b = get(id), accts = payAccts(D);
    const recent = D.tx.filter((t) => t.type === 'expense' && !t.link && L.daysBetween(t.date, today()) <= 60).slice(0, 25);
    if (!accts.length) { toast('Add an account first.'); return; }
    form({
      title: 'Mark as paid', lead: `${b.nick || b.provider} · expected ${M.fmt(b.amount || 0, b.cur)}`, saveText: 'Save payment', values: { date: today(), acct: b.acct && D.acc[b.acct] ? b.acct : accts[0][0], amount: b.amount != null ? M.toInput(b.amount, b.cur) : '' },
      fields: [
        { k: 'attach', label: 'Already recorded?', t: 'sel', opts: [['', 'No, record a new payment'], ...recent.map((t) => [t.id, `${t.date} · ${M.fmt(t.amount, t.currency)} · ${t.merchant || D.cats[t.category]?.name || ''}`])], hint: 'Pick an existing transaction to attach it instead of creating a second expense.' },
        { k: 'date', label: 'Paid on', t: 'date', req: true },
        { k: 'acct', label: 'Paid from', t: 'sel', opts: acctOpts(D) },
        { k: 'amount', label: "Actual amount (in the account's currency)", t: 'num' },
      ],
      onSave: async (o) => {
        let paidAmt, paidCur, paidDate = o.date;
        if (o.attach) {
          const t = recent.find((x) => x.id === o.attach);
          await V.mutate(t._doc, (r) => { r[t.id] = { ...r[t.id], link: id }; });
          paidAmt = t.amount; paidCur = t.currency; paidDate = t.date;
        } else {
          const a = D.acc[o.acct]; const amt = M.toMinor(String(o.amount ?? ''), a.currency);
          if (Number.isNaN(amt) || amt <= 0) throw new Error(`Enter the amount in ${a.currency}.`);
          await fin.saveTx({ type: 'expense', date: o.date, account: o.acct, amount: amt, currency: a.currency, category: await catId(BILL_CATS[b.cat]?.[1] || (b.cat && !BILL_CATS[b.cat] && b.cat !== 'other' ? b.cat : 'Household')), merchant: b.provider, notes: b.nick || '', country: b.country, link: id });
          paidAmt = amt; paidCur = a.currency;
        }
        const p = { lastPaid: paidDate, lastAmount: paidAmt, lastCur: paidCur };
        if (paidCur === b.cur && b.fixed === false) p.amount = paidAmt;                 // the verified bill becomes the next estimate
        if (b.status === 'trial') p.status = 'active';
        if (b.cycle) { let n = addMonths(b.due || paidDate, b.cycle), g = 0; while (n <= paidDate && g++ < 36) n = addMonths(n, b.cycle); p.due = n; } else { p.due = ''; p.status = 'cancelled'; p.notes = `${b.notes || ''} (one-off, paid)`.trim(); }
        await patch(id, p); toast('Payment saved'); show('bill', { id });
      },
    });
  }
  S.bills = async () => {
    await fin.ready(); const D = fin.load(), T = today();
    const all = of('bill'), g = GROUPS[UIs.grp];
    const shown = all.filter((b) => !g || g.includes(b.cat)).sort((a, b) => ((a.status === 'cancelled') - (b.status === 'cancelled')) || ((a.due || '9') < (b.due || '9') ? -1 : 1));
    const live = all.filter((b) => b.status !== 'cancelled');
    const overdue = live.filter((b) => b.due && b.due < T).length;
    const next30 = sum(live.filter((b) => b.due && daysTo(b.due) >= 0 && daysTo(b.due) <= 30).map((b) => toRep(D, b.amount || 0, b.cur) || 0));
    const subs = sum(live.filter((b) => b.cat === 'subscription').map((b) => toRep(D, monthlyOf(b), b.cur) || 0));
    const others = dueItems(D).filter((u) => u.screen !== 'bill' && daysTo(u.date) <= 60);
    const sug = detect(D);
    return `<p class="crumb"><button class="link" data-back>‹ More</button></p><h1>Bills & subscriptions</h1>
    <p class="lead">Due dates for utilities, taxes, insurance, rent and subscriptions. Payments you mark here become normal expenses, counted once.</p>
    <div class="tiles"><div class="tile"><small>Overdue</small><b class="${overdue ? 'bad' : ''}">${overdue}</b></div><div class="tile"><small>Due in 30 days</small><b>${money(next30, D.rep, { short: true })}</b></div><div class="tile"><small>Subscriptions / month</small><b>${money(Math.round(subs), D.rep, { short: true })}</b></div></div>
    <div class="btn-row"><button class="btn primary wide" id="add">${ICON.plus} Add bill or subscription</button></div>
    ${all.some((b) => b.cat === 'insurance') ? '' : '<div class="card pad"><b>Insurance renewals</b><p class="small">Add each yearly policy once: MyFin reminds you a month before it renews and records the premium when you pay.</p><div class="btn-row"><button class="btn sm" data-ins="family">Family health insurance (India)</button><button class="btn sm" data-ins="parents">Parents\' health insurance (India)</button><button class="btn sm" data-ins="other">Other insurance</button></div></div>'}
    ${others.length ? `<h2>Other dates</h2><div class="card list">${others.map(dueRow).join('')}</div>` : ''}
    ${chipRow('grp', [['all', 'All'], ['sub', 'Subs'], ['util', 'Utilities'], ['ren', 'Renewals']], UIs.grp)}
    ${shown.length ? `<div class="card list">${shown.map((b) => `<button class="row" data-due="bill" data-id="${esc(b.id)}" ${b.status === 'cancelled' ? 'style="opacity:.55"' : ''}><span class="ic ${b.status === 'cancelled' ? '' : b.due ? tone(b.due) : ''}">${ICON.history}</span><span><b>${esc(b.nick || b.provider)}</b><span class="s">${esc(BILL_CATS[b.cat]?.[0] || b.cat || '')} · ${b.status === 'cancelled' ? 'Cancelled' : esc(when(b.due))}${b.autopay ? ' · autopay' : ''}${b.fixed === false ? ' · estimate' : ''}${b.status === 'trial' ? ' · trial' : ''}</span></span><span class="end">${b.amount ? money(b.amount, b.cur) : ''}</span></button>`).join('')}</div>` : '<div class="card"><p class="small">Nothing here yet. Add the bills you pay, even ones you pay automatically, to see what is due and what it costs each month.</p></div>'}
    ${sug.length ? `<h2>Looks like a regular payment</h2><div class="card list">${sug.map((s, i) => `<button class="row" data-sug="${i}"><span class="ic">${ICON.spark}</span><span><b>${esc(s.merchant)}</b><span class="s">${s.cycle === 1 ? 'Monthly' : s.cycle === 3 ? 'Every 3 months' : 'Yearly'} · tap to add as a bill</span></span><span class="end">${money(s.amount, s.cur)}</span></button>`).join('')}</div><p class="small">Found from your own transactions. It only suggests; nothing is added until you save it.</p>` : ''}`;
  };
  B.bills = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    root.querySelector('#add').addEventListener('click', () => billSheet());
    const INS = { family: { provider: '', nick: 'Family health insurance', insured: 'Me and family' }, parents: { provider: '', nick: 'Parents\' health insurance', insured: 'Father and mother' }, other: { provider: '', nick: '' } };
    root.querySelectorAll('[data-ins]').forEach((b) => b.addEventListener('click', () => billSheet(null, { ...INS[b.dataset.ins], cat: 'insurance', cycle: 12, country: b.dataset.ins === 'other' ? 'AE' : 'IN', cur: b.dataset.ins === 'other' ? 'AED' : 'INR', remindDays: 30, fixed: false })));
    bindDue(root); bindChips(root, 'grp', (v) => { UIs.grp = v; show('bills'); });
    const sug = detect(fin.load());
    root.querySelectorAll('[data-sug]').forEach((b) => b.addEventListener('click', () => { const s = sug[+b.dataset.sug]; billSheet(null, { provider: s.merchant, amount: s.amount, cur: s.cur, cycle: s.cycle, due: s.due, acct: s.acct, country: s.country || 'AE', cat: 'subscription' }); }));
  };
  S.bill = async ({ id }) => {
    await fin.ready(); const D = fin.load(), b = get(id);
    if (!b) return '<p class="pad">That bill no longer exists.</p>';
    const hist = linked(D, id).slice(0, 40), prop = b.link ? get(b.link) : null;
    return `${crumb('Bills')}<h1>${esc(b.nick || b.provider)}</h1><p class="lead">${esc([b.provider !== b.nick ? b.provider : '', BILL_CATS[b.cat]?.[0] || b.cat, b.country === 'IN' ? 'India' : b.country === 'AE' ? 'UAE' : '', prop ? prop.name : ''].filter(Boolean).join(' · '))}</p>
    <div class="hero"><small>${b.status === 'cancelled' ? 'Cancelled' : b.status === 'trial' ? 'Free trial' : 'Next payment'}</small><span class="big amt">${b.amount ? M.fmtHTML(b.amount, b.cur) : '—'}</span><span class="pill">${esc(b.status === 'cancelled' ? (b.notes || '') : when(b.status === 'trial' && b.trialEnd ? b.trialEnd : b.due))}${b.fixed === false ? ' · estimate' : ''}</span></div>
    <div class="acts3"><button class="btn primary" id="paid">Mark paid</button><button class="btn" id="edit">Edit</button><button class="btn" id="tog">${b.status === 'cancelled' ? 'Resume' : 'Cancel'}</button></div>
    <div class="card">
      <div class="kv"><span>Repeats</span><b>${esc((CYCLES.find(([c]) => c === Number(b.cycle)) || [0, 'One-off'])[1])}</b></div>
      ${b.cycle && b.amount ? `<div class="kv"><span>Per month</span><b>${money(Math.round(monthlyOf(b)), b.cur)}</b></div>` : ''}
      <div class="kv"><span>Autopay</span><b>${b.autopay ? 'On' : 'Off'}</b></div>
      ${b.ref ? `<div class="kv"><span>Customer number</span><b>${esc(b.ref)}</b></div>` : ''}
      ${b.lastPaid ? `<div class="kv"><span>Last paid</span><b>${esc(b.lastPaid)}${b.lastAmount ? ` · ${esc(M.fmt(b.lastAmount, b.lastCur || b.cur))}` : ''}</b></div>` : ''}
      ${b.portal ? `<div class="kv"><span>Official site</span><b><a href="${esc(b.portal)}" target="_blank" rel="noopener noreferrer">Open</a></b></div>` : ''}
      <div class="kv"><span>Connection</span><b>Manual (no live link)</b></div></div>
    <h2>Payment history</h2><div class="card list">${hist.length ? hist.map((t) => txRow(D, t)).join('') : '<p class="small">No payments recorded yet.</p>'}</div>`;
  };
  B.bill = (root, { id }) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('bills'));
    root.querySelector('#paid').addEventListener('click', () => paySheet(id));
    root.querySelector('#edit').addEventListener('click', () => billSheet(id));
    root.querySelector('#tog').addEventListener('click', async () => {
      const b = get(id);
      if (b.status === 'cancelled') { await patch(id, { status: 'active' }); toast('Resumed'); }
      else { if (!await ask({ title: 'Cancel this bill?', text: 'It stops appearing in what is due. Past payments stay. This does not cancel anything with the provider.', ok: 'Mark cancelled' })) return; await patch(id, { status: 'cancelled', notes: `Cancelled ${today()}` }); }
      show('bill', { id });
    });
    bindTx(root);
  };

  // ------------------------------------------------------------------ company claims
  const claimOf = (t) => get(`cl-${t.id}`) || { status: 'draft' };
  S.claims = async () => {
    await fin.ready(); const D = fin.load();
    const co = D.tx.filter((t) => t.type === 'company'), byAcc = {};
    for (const t of co) (byAcc[t.toAccount] ||= []).push(t);
    const accs = Object.entries(D.acc).filter(([id, a]) => a.type === 'receivable' && (byAcc[id] || a.company));
    const out = sum(accs.map(([id, a]) => toRep(D, Math.max(0, D.bal[id] || 0), a.currency) || 0));
    const stCount = Object.fromEntries(CLAIM_STATUS.map(([k]) => [k, 0])); co.forEach((t) => { stCount[claimOf(t).status] += 1; });
    return `${crumb('More')}<h1>Company claims</h1><p class="lead">Expenses you paid for a company and will get back. They are money owed to you, not spending. Reimbursements settle that balance, never salary.</p>
    <div class="tiles"><div class="tile"><small>Still to receive</small><b>${money(out, D.rep, { short: true })}</b></div><div class="tile"><small>Submitted</small><b>${stCount.submitted}</b></div><div class="tile"><small>Approved</small><b>${stCount.approved}</b></div></div>
    ${accs.length ? accs.map(([id, a]) => `<h2 class="gh"><span>${esc(a.name)}</span><button class="link" data-reimb="${esc(id)}">Record reimbursement</button></h2>
      <div class="card"><div class="kv"><span>Outstanding</span><b>${money(Math.max(0, D.bal[id] || 0), a.currency)}</b></div></div>
      <div class="card list">${(byAcc[id] || []).map((t) => { const c = claimOf(t), st = CLAIM_STATUS.find(([k]) => k === c.status)[1]; return `<button class="row" data-claim="${esc(t.id)}"><span class="ic ${c.status === 'reimbursed' ? 'ok' : c.status === 'draft' ? 'warn' : ''}">${ICON.history}</span><span><b>${esc(t.merchant || t.notes || 'Expense')}</b><span class="s">${esc(t.date)}${t.project ? ` · ${esc(t.project)}` : ''}${c.ref ? ` · ref ${esc(c.ref)}` : ''} · ${esc(st)}</span></span><span class="end">${money(t.amount, t.currency)}</span></button>`; }).join('') || '<p class="small">No claims yet.</p>'}</div>`).join('') : '<div class="card"><p class="small">Nothing to claim. When you pay a company expense, choose “Company expense (to claim)” in Add, and it appears here.</p></div>'}`;
  };
  B.claims = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    const D = fin.load();
    root.querySelectorAll('[data-claim]').forEach((b) => b.addEventListener('click', () => {
      const t = D.tx.find((x) => x.id === b.dataset.claim), c = claimOf(t);
      form({ title: t.merchant || 'Claim', lead: `${M.fmt(t.amount, t.currency)} · ${t.date}${t.project ? ` · ${t.project}` : ''}`, values: c,
        fields: [{ k: 'status', label: 'Status', t: 'sel', opts: CLAIM_STATUS }, { k: 'ref', label: 'Claim reference', t: 'text' }, { k: 'submitted', label: 'Submitted on', t: 'date' }, { k: 'company', label: 'Company / client', t: 'text' }],
        onSave: async (o) => { await put(`cl-${t.id}`, { ...c, ...o, kind: 'claim', tx: t.id }); show('claims'); } });
    }));
    root.querySelectorAll('[data-reimb]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.reimb, a = D.acc[id], bank = Object.entries(D.acc).filter(([, x]) => !x.archived && CASHLIKE.includes(x.type));
      if (!bank.length) { toast('Add a bank account first.'); return; }
      const owedNow = Math.max(0, D.bal[id] || 0);
      form({ title: 'Record reimbursement', lead: `${a.name} · outstanding ${M.fmt(owedNow, a.currency)}`, saveText: 'Record', values: { date: today(), amount: M.toInput(owedNow, a.currency), bank: bank[0][0], mark: true },
        fields: [{ k: 'amount', label: `Amount received (${a.currency})`, t: 'num', req: true, hint: 'A part payment is fine.' }, { k: 'date', label: 'Received on', t: 'date', req: true }, { k: 'bank', label: 'Received into', t: 'sel', opts: acctOpts(D, bank) },
          { k: 'got', label: 'Amount received, if the account is in another currency', t: 'num' }, { k: 'mark', t: 'chk', label: 'Mark approved claims as reimbursed' }],
        onSave: async (o) => {
          const amt = M.toMinor(String(o.amount), a.currency); if (Number.isNaN(amt) || amt <= 0) throw new Error('Enter the amount.');
          if (amt > owedNow) throw new Error(`That is more than the outstanding ${M.fmt(owedNow, a.currency)}.`);
          const to = D.acc[o.bank], t = { type: 'transfer', date: o.date, account: id, toAccount: o.bank, amount: amt, currency: a.currency, notes: 'Reimbursement', country: a.country };
          if (to.currency !== a.currency) { const g = M.toMinor(String(o.got || ''), to.currency); if (Number.isNaN(g) || g <= 0) throw new Error(`Enter the amount received in ${to.currency}.`); t.toAmount = g; }
          const bad = L.validate(t, D.acc); if (bad) throw new Error(bad);
          await fin.saveTx(t);
          if (o.mark) for (const x of D.tx.filter((y) => y.type === 'company' && y.toAccount === id)) { const c = claimOf(x); if (c.status === 'approved') await put(`cl-${x.id}`, { ...c, kind: 'claim', tx: x.id, status: 'reimbursed' }); }
          toast('Reimbursement recorded'); show('claims');
        } });
    }));
  };

  // ------------------------------------------------------------------ Zakat
  const hijri = (iso) => { try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00`)); } catch { return ''; } };
  const hijriYear = (iso) => { try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { year: 'numeric' }).format(new Date(`${iso}T12:00:00`)).replace(/\D/g, ''); } catch { return ''; } };
  const ZCFG = 'zcfg';
  const zcfg = () => get(ZCFG) || { kind: 'zcfg', rate: 2.5, nisab: null, inc: {}, ded: {}, manual: [], gold: null };
  const incOn = (cfg, id, a) => (id in cfg.inc ? cfg.inc[id] : ['bank', 'cash', 'wallet', 'fd', 'savings', 'receivable'].includes(a.type));
  function zcalc(D, cfg) {
    const lines = [], ded = [];
    for (const [id, a] of Object.entries(D.acc)) {
      if (a.archived) continue; const bal = D.bal[id] || 0;
      if (!L.isLiability(a) && incOn(cfg, id, a) && bal > 0) lines.push({ label: a.name, amount: toRep(D, bal, a.currency) || 0, note: a.currency !== D.rep ? M.fmt(bal, a.currency) : '' });
      if (L.isLiability(a) && cfg.ded[id] && bal < 0) ded.push({ label: a.name, amount: toRep(D, -bal, a.currency) || 0 });
    }
    for (const m of cfg.manual || []) lines.push({ label: `${m.label} (manual)`, amount: m.amount, note: m.note || '' });
    const eligible = sum(lines.map((l) => l.amount)), deductions = sum(ded.map((l) => l.amount)), base = Math.max(0, eligible - deductions);
    const nisab = cfg.nisab || 0, rate = cfg.rate || 2.5, due = nisab > 0 && base >= nisab ? Math.round(base * rate / 100) : 0;
    const gold = cfg.gold?.amount ? toRep(D, cfg.gold.amount, cfg.gold.cur) || 0 : 0;
    return { lines, ded, eligible, deductions, base, nisab, rate, due, gold, total: due + gold };
  }
  S.zakat = async () => {
    await fin.ready(); const D = fin.load(), cfg = zcfg(), c = zcalc(D, cfg), snaps = of('zakat').sort((a, b) => (a.date < b.date ? 1 : -1));
    const T = today(), rep = D.rep;
    return `${crumb('More')}<h1>Zakat</h1><p class="lead">A worked calculation you can check, with every assumption shown. MyFin is not a religious authority; confirm the rules you follow with your scholar.</p>
    <div class="hero"><small>Zakat due today · ${esc(hijri(T))}</small><span class="big amt">${M.fmtHTML(c.total, rep)}</span>${(() => { const o = rep === 'INR' ? 'AED' : 'INR', x = c.total ? M.convert(c.total, rep, o, D.rates) : 0; return x != null ? `<span class="also-amt">${o === 'INR' ? 'In rupees' : 'In dirhams'}: <b>${esc(M.fmt(x, o))}</b> at today's rate</span>` : ''; })()}<span class="pill">${!cfg.nisab ? 'Set the nisab to calculate' : c.base >= c.nisab ? `${cfg.rate || 2.5}% of ${M.fmt(c.base, rep)}${c.gold ? ' + gold Zakat' : ''}` : 'Below the nisab: no Zakat on money assets'}</span></div>
    <div class="acts3"><button class="btn" id="setup">Nisab & rate</button><button class="btn" id="accs">Accounts</button><button class="btn primary" id="save">Save record</button></div>
    <h2>How this was worked out</h2>
    <div class="card"><b>Eligible assets</b>${c.lines.length ? c.lines.map((l) => `<div class="kv"><span>${esc(l.label)}${l.note ? ` <span class="small">${esc(l.note)}</span>` : ''}</span><b>${money(l.amount, rep)}</b></div>`).join('') : '<p class="small">No accounts are included yet.</p>'}
      <div class="kv"><span><b>Total eligible</b></span><b>${money(c.eligible, rep)}</b></div>
      ${c.ded.length ? `<b>Deductions you chose</b>${c.ded.map((l) => `<div class="kv"><span>${esc(l.label)}</span><b>−${money(l.amount, rep)}</b></div>`).join('')}` : '<p class="small">No liabilities are deducted. In the Shafi\'i approach MyFin follows by default, loans are not subtracted automatically. You can choose some under Accounts if your rule allows.</p>'}
      <div class="kv"><span>Zakatable amount</span><b>${money(c.base, rep)}</b></div>
      <div class="kv"><span>Nisab used</span><b>${cfg.nisab ? money(cfg.nisab, rep) : 'Not set'}</b></div>
      <div class="kv"><span>Zakat on money assets</span><b>${money(c.due, rep)}</b></div>
      <div class="kv"><span>Gold Zakat (from My Gold)</span><b>${cfg.gold?.amount ? money(c.gold, rep) : 'Not entered'}</b></div></div>
    <div class="card pad"><b>My Gold</b><p class="small">Gold stays in My Gold. Only its final gold Zakat amount comes here, never the items, weights or photos. Do not also put gold inside an account, or it would be counted twice. ${cfg.gold ? `${cfg.gold.auto ? 'Read from My Gold' : 'Entered by hand'}: ${esc(M.fmt(cfg.gold.amount, cfg.gold.cur))} for ${esc(cfg.gold.date || '')}${cfg.gold.ref ? `, ${esc(cfg.gold.ref)}` : ''}, updated ${esc(cfg.gold.updated || '')}.` : ''}</p><p class="err" id="gerr"></p><div class="btn-row">${AU.goldGranted() ? '<button class="btn primary wide" id="gget">Get amount from My Gold</button>' : '<button class="btn primary wide" id="gconn">Connect My Gold (read-only)</button>'}<button class="btn wide" id="gold">${cfg.gold ? 'Edit' : 'Enter'} by hand</button></div>${AU.goldGranted() ? '' : '<p class="small">Connecting asks Microsoft once for read-only access to your OneDrive files. MyFin uses it to read one small file written by My Gold, and nothing else. You can also enter the amount by hand.</p>'}</div>
    <h2 class="gh"><span>Manual adjustments</span><button class="link" id="madd">+ Add</button></h2>
    <div class="card list">${(cfg.manual || []).map((m, i) => `<button class="row" data-m="${i}"><span class="ic">${ICON.plus}</span><span><b>${esc(m.label)}</b><span class="s">${esc(m.note || 'No explanation')}</span></span><span class="end">${money(m.amount, rep)}</span></button>`).join('') || '<p class="small">Other eligible assets (for example money held outside MyFin). Each needs a reason.</p>'}</div>
    <h2>Saved calculations</h2>
    <div class="card list">${snaps.map((z) => { const paid = paidOn(D, z.id, z.rep), left = Math.max(0, z.total - paid); return `<button class="row" data-z="${esc(z.id)}"><span class="ic ${left ? 'warn' : 'ok'}">${ICON.check}</span><span><b>${esc(z.date)}${z.hijri ? ` · ${esc(z.hijri)}` : ''}</b><span class="s">Due ${esc(M.fmt(z.total, z.rep))} · paid ${esc(M.fmt(paid, z.rep))} · ${left ? `${esc(M.fmt(left, z.rep))} left` : 'settled'}</span></span><span class="end">${ICON.chev}</span></button>`; }).join('') || '<p class="small">Nothing saved yet. Save a record on your Zakat date to keep the figures, then record payments against it.</p>'}</div>
    <div class="card"><b>Assumptions</b><p class="small">Rate ${cfg.rate || 2.5}% on eligible money held for a lunar year. The nisab is the figure you enter; MyFin does not fetch metal prices. Receivables are included only if you tick them and expect repayment. Property you live in, vehicles and personal items are not included. Foreign-currency balances use the latest rate MyFin has.</p></div>`;
  };
  B.zakat = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    const D = fin.load(), cfg = zcfg(), save = (p) => put(ZCFG, { ...cfg, ...p, kind: 'zcfg' }).then(() => show('zakat'));
    root.querySelector('#setup').addEventListener('click', () => form({ title: 'Nisab & rate', lead: `Amounts in ${D.rep}.`, values: { cur: D.rep, nisab: cfg.nisab, rate: cfg.rate || 2.5 },
      fields: [{ k: 'nisab', label: 'Nisab', t: 'money', cur: 'cur', hint: 'The current value of the nisab you follow, for example 85 g of gold or 595 g of silver at today\'s price.' }, { k: 'rate', label: 'Rate (%)', t: 'num' }],
      onSave: async (o) => { await save({ nisab: o.nisab, rate: o.rate || 2.5 }); } }));
    root.querySelector('#accs').addEventListener('click', () => {
      const list = Object.entries(D.acc).filter(([, a]) => !a.archived).sort((x, y) => x[1].name.localeCompare(y[1].name)), vals = {}, fields = [];
      for (const [id, a] of list) { if (L.isLiability(a)) { fields.push({ k: `d_${id}`, t: 'chk', label: `Deduct: ${a.name} (${a.currency})` }); vals[`d_${id}`] = !!cfg.ded[id]; } else { fields.push({ k: `i_${id}`, t: 'chk', label: `Include: ${a.name} (${a.currency})` }); vals[`i_${id}`] = incOn(cfg, id, a); } }
      form({ title: 'Accounts in the calculation', lead: 'Tick what counts as Zakatable money. Deduct a liability only if your selected rule allows it.', fields, values: vals,
        onSave: async (o) => { const inc = {}, ded = {}; for (const [k, v] of Object.entries(o)) (k[0] === 'i' ? inc : ded)[k.slice(2)] = v; await save({ inc, ded }); } });
    });
    const manual = (i) => { const m = i == null ? { label: '', amount: null, note: '' } : cfg.manual[i]; form({ title: i == null ? 'Add an adjustment' : 'Edit adjustment', values: { ...m, cur: D.rep },
      fields: [{ k: 'label', label: 'What is it?', t: 'text', req: true }, { k: 'amount', label: `Amount (${D.rep})`, t: 'money', cur: 'cur', req: true }, { k: 'note', label: 'Why is it included?', t: 'text', req: true, hint: 'Needed, so a later reader can follow the reasoning.' }],
      onDelete: i == null ? null : async () => { await save({ manual: cfg.manual.filter((_, j) => j !== i) }); },
      onSave: async (o) => { const list = [...(cfg.manual || [])]; const rec = { label: o.label, amount: o.amount, note: o.note }; if (i == null) list.push(rec); else list[i] = rec; await save({ manual: list }); } }); };
    root.querySelector('#madd').addEventListener('click', () => manual(null));
    root.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => manual(+b.dataset.m)));
    const fetchGold = async (quiet) => {
      const err = root.querySelector('#gerr'); if (err && !quiet) err.textContent = 'Reading My Gold…';
      try {
        const s = await GL.fetchSummary(), cur = s.amounts[D.rep] != null ? D.rep : Object.keys(s.amounts)[0], amount = M.toMinor(s.amounts[cur].toFixed(M.dp(cur)), cur);
        const prev = cfg.gold;
        if (prev?.auto && prev.amount === amount && prev.cur === cur && prev.date === s.zakatDate) { if (err) err.textContent = ''; if (!quiet) toast('Already up to date'); return; }
        await save({ gold: { amount, cur, date: s.zakatDate, ref: s.hijri ? `My Gold, ${s.hijri}` : 'My Gold', updated: today(), auto: true, src: s.updated } });
        if (!quiet) toast('Gold Zakat updated from My Gold');
      } catch (e) { if (err && !quiet) err.textContent = e.message; }
    };
    root.querySelector('#gconn')?.addEventListener('click', async () => { try { sessionStorage.setItem('myfyn.back', 'zakat'); await AU.signIn({ extra: 'Files.Read' }); } catch (e) { root.querySelector('#gerr').textContent = e.message; } });
    root.querySelector('#gget')?.addEventListener('click', () => fetchGold(false));
    if (AU.goldGranted() && Date.now() - (UIs.goldAt || 0) > 30 * 60e3) { UIs.goldAt = Date.now(); fetchGold(true); }
    root.querySelector('#gold').addEventListener('click', () => form({ title: 'Gold Zakat from My Gold', lead: 'Read-only copy of the final figure.', values: { cur: cfg.gold?.cur || D.rep, ...(cfg.gold || {}), date: cfg.gold?.date || today() },
      fields: [{ k: 'amount', label: 'Final gold Zakat amount', t: 'money', req: true }, { k: 'cur', label: 'Currency', t: 'sel', opts: CUR_OPTS }, { k: 'date', label: 'Calculation date', t: 'date' }, { k: 'ref', label: 'Reference / year', t: 'text' }],
      onDelete: cfg.gold ? async () => { await save({ gold: null }); } : null,
      onSave: async (o) => { await save({ gold: { amount: o.amount, cur: o.cur, date: o.date, ref: o.ref, updated: today() } }); } }));
    root.querySelector('#save').addEventListener('click', async () => {
      const c = zcalc(D, cfg); if (!cfg.nisab) { toast('Set the nisab first.'); return; }
      const T = today(); if (!await ask({ title: 'Save this calculation?', text: `${M.fmt(c.total, D.rep)} due on ${T}. You can then record payments against it.`, ok: 'Save' })) return;
      await put(uid('z'), { kind: 'zakat', date: T, hijri: hijri(T), hijriYear: hijriYear(T), rep: D.rep, nisab: c.nisab, rate: c.rate, lines: c.lines, ded: c.ded, eligible: c.eligible, deductions: c.deductions, base: c.base, due: c.due, gold: c.gold, total: c.total });
      toast('Saved'); show('zakat');
    });
    root.querySelectorAll('[data-z]').forEach((b) => b.addEventListener('click', () => show('zrec', { id: b.dataset.z })));
  };
  S.zrec = async ({ id }) => {
    await fin.ready(); const D = fin.load(), z = get(id); if (!z) return '<p class="pad">That record no longer exists.</p>';
    const pays = linked(D, id), paid = paidOn(D, id, z.rep), left = Math.max(0, z.total - paid);
    return `${crumb('Zakat')}<h1>Zakat · ${esc(z.date)}</h1><p class="lead">${esc(z.hijri || '')}</p>
    <div class="hero"><small>Still to pay</small><span class="big amt">${M.fmtHTML(left, z.rep)}</span><span class="pill">Due ${esc(M.fmt(z.total, z.rep))} · paid ${esc(M.fmt(paid, z.rep))}</span>${alsoIn(D, left, z.rep) ? `<span class="pill">${esc(alsoIn(D, left, z.rep).slice(2, -1))} at today's rate</span>` : ''}</div>
    <div class="acts3"><button class="btn primary" id="pay">Record payment</button><button class="btn" id="del">Delete</button></div>
    <div class="card"><div class="kv"><span>Eligible assets</span><b>${money(z.eligible, z.rep)}</b></div><div class="kv"><span>Deductions</span><b>${money(z.deductions, z.rep)}</b></div><div class="kv"><span>Nisab used</span><b>${money(z.nisab, z.rep)}</b></div><div class="kv"><span>Rate</span><b>${z.rate}%</b></div><div class="kv"><span>Money assets Zakat</span><b>${money(z.due, z.rep)}</b></div><div class="kv"><span>Gold Zakat (My Gold)</span><b>${money(z.gold, z.rep)}</b></div></div>
    <h2>Breakdown at the time</h2><div class="card">${z.lines.map((l) => `<div class="kv"><span>${esc(l.label)}</span><b>${money(l.amount, z.rep)}</b></div>`).join('')}${z.ded.map((l) => `<div class="kv"><span>Deducted: ${esc(l.label)}</span><b>−${money(l.amount, z.rep)}</b></div>`).join('')}</div>
    <h2>Payments</h2><div class="card list">${pays.length ? pays.map((t) => txRow(D, t)).join('') : '<p class="small">No payments recorded.</p>'}</div>`;
  };
  B.zrec = (root, { id }) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('zakat')); bindTx(root);
    const D = fin.load(), z = get(id);
    root.querySelector('#del').addEventListener('click', async () => {
      if (linked(D, id).length) { toast('Payments are recorded against it, so it can\'t be deleted.'); return; }
      if (await ask({ title: 'Delete this record?', text: 'The saved calculation is removed.', ok: 'Delete', danger: true })) { await del(id); show('zakat'); }
    });
    root.querySelector('#pay').addEventListener('click', () => {
      const accts = payAccts(D); if (!accts.length) { toast('Add an account first.'); return; }
      const curs = [...new Set(['INR', 'AED', ...accts.map(([, a]) => a.currency)])];
      form({ title: 'Record Zakat payment', values: { date: today(), acct: accts[0][0], gcur: D.acc[accts[0][0]].currency === 'AED' ? 'INR' : D.acc[accts[0][0]].currency }, saveText: 'Record',
        fields: [{ k: 'acct', label: 'Paid from', t: 'sel', opts: acctOpts(D, accts) }, { k: 'gcur', label: 'Given in', t: 'sel', opts: curs.map((c) => [c, c]) }, { k: 'given', label: 'Amount given (in that currency)', t: 'num', req: true },
          { k: 'sent', label: 'Amount that left the account, in its currency (only if different; blank = today\'s rate)', t: 'num' }, { k: 'date', label: 'Paid on', t: 'date', req: true }, { k: 'who', label: 'Recipient (optional)', t: 'text' }],
        onSave: async (o) => {
          const a = D.acc[o.acct], gc = o.gcur || a.currency, given = M.toMinor(String(o.given), gc);
          if (Number.isNaN(given) || given <= 0) throw new Error(`Enter the amount given in ${gc}.`);
          let amt = given, rates;
          if (gc !== a.currency) {
            amt = String(o.sent ?? '').trim() ? M.toMinor(String(o.sent), a.currency) : M.convert(given, gc, a.currency, D.rates);
            if (amt == null || Number.isNaN(amt) || amt <= 0) throw new Error(`Enter how much ${a.currency} left the account.`);
            // the real rate of this payment: 1 unit of each currency in AED terms
            const g = given / 10 ** M.dp(gc), s2 = amt / 10 ** M.dp(a.currency), base = D.rates[a.currency] || 1;
            rates = { [a.currency]: base, [gc]: (s2 / g) * base };
          }
          const note = [gc !== a.currency ? `Given ${M.fmt(given, gc)}` : '', o.who || ''].filter(Boolean).join(' · ');
          await fin.saveTx({ type: 'expense', date: o.date, account: o.acct, amount: amt, currency: a.currency, category: await catId('Zakat'), merchant: 'Zakat', notes: note, country: gc === 'INR' ? 'IN' : a.country, link: id, given: { amount: given, currency: gc }, ...(rates ? { rates } : {}) });
          toast('Payment recorded'); show('zrec', { id });
        } });
    });
  };

  // ------------------------------------------------------------------ assets (property, vehicles, education)
  const A = installAssets(K);
  const I = installImports(ctx, fin, { billSheet });
  Object.assign(K, { dueItems, upcoming: (D) => L.upcoming(D.acc, D.bal, today(), 60) });
  const C = installConnect(K), F = installFamily(K);
  return { screens: { ...S, ...A.screens, ...I.screens, ...C.screens, ...F.screens }, binds: { ...B, ...A.binds, ...I.binds, ...C.binds, ...F.binds } };
}
