// Phase 2 screens: dashboard, accounts, transactions, loans, budgets, goals, reports.
import * as L from './ledger.js';
import * as M from './money.js';
import * as FX from './fx.js';
import * as SEC from './sections.js';
import * as AI from './ai.js';
import * as G from './gmail.js';
import * as Q from './quick.js';
import * as AU from './auth.js';
import * as GL from './goldlink.js';
import * as RL from './renolink.js';

const COUNTRIES = { AE: 'UAE', IN: 'India', OT: 'Other' };
const TYPE_ICON = { expense: '↗', income: '↙', transfer: '⇄', 'card-payment': '▭', 'loan-payment': '⌂', lend: '→', borrow: '←', refund: '↺', company: '◷', adjustment: '±' };

const LINK_LABEL = (r) => ({ bill: `Bill · ${r.nick || r.provider}`, vehicle: `Vehicle · ${r.name}`, property: `Property · ${r.name}` }[r.kind]);
export function install(ctx) {
  const { V, show, openSheet, closeSheet, toast, esc, ICON, ask, UI } = ctx;
  let lifeBlock = null, dueBlock = null, notifySrc = null;
  const F = { rates: null, country: 'all', month: M.todayISO().slice(0, 7), type: '', q: '', period: 1, draft: null };

  // ------------------------------------------------------------------ data
  async function ready() {
    if (!V.docNames().includes('categories')) {
      await V.mutate('categories', (r) => {
        for (const [kind, names] of Object.entries(L.DEFAULT_CATEGORIES)) names.forEach((name, i) => { r[`${kind[0]}${String(i).padStart(2, '0')}`] = { name, kind }; });
      });
    }
    if (!F.rates) {
      const saved = V.records('fx').latest?.v || null;
      F.rates = await FX.latest(saved);
      if (F.rates && F.rates._date !== saved?._date) V.mutate('fx', (r) => { r.latest = { v: F.rates }; }).catch(() => {});
    }
  }
  function load() {
    const acc = V.records('accounts'), cats = V.records('categories'), s = V.settings();
    const tx = V.docNames().filter((n) => /^tx-\d{4}$/.test(n)).flatMap((n) => Object.entries(V.records(n)).map(([id, t]) => ({ ...t, id, _doc: n })))
      .sort((a, b) => (a.date === b.date ? (a._c || '') < (b._c || '') ? 1 : -1 : a.date < b.date ? 1 : -1));
    const bal = L.balances(acc, tx);
    return { acc, cats, tx, bal, rep: s.primaryCurrency || 'AED', sec: s.secondaryCurrency || 'INR', rates: F.rates || { AED: 1, USD: 3.6725 } };
  }
  const catName = (D) => (id) => D.cats[id]?.name || id;
  const money = (v, cur, o) => `<span class="amt">${esc(M.fmt(v, cur, o))}</span>`;
  const countryOK = (D) => (a) => F.country === 'all' || a.country === F.country;
  const txCountry = (D, t) => t.country || D.acc[t.account]?.country;
  const owed = (a, b) => (L.isLiability(a) ? -b : b);
  const opt = (v, label, sel) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
  const acctOpts = (D, filter, sel, blank = 'Choose…') => `${blank ? opt('', blank, sel) : ''}${Object.entries(D.acc).filter(([id, a]) => !a.archived && filter(a)).sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([id, a]) => opt(id, `${a.name} · ${a.currency}`, sel)).join('')}`;
  const catOpts = (D, kind, sel) => opt('', 'Choose a category…', sel) + Object.entries(D.cats).filter(([, c]) => c.kind === kind && !c.hidden).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, c]) => opt(id, c.name, sel)).join('');
  const seg = (name, opts, sel) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" aria-pressed="${String(sel) === String(v)}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const bindSeg = (root, name, fn) => root.querySelector(`[data-seg="${name}"]`)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; root.querySelectorAll(`[data-seg="${name}"] button`).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); fn(b.dataset.v); });
  const dayLabel = (iso) => { const t = M.todayISO(); if (iso === t) return 'Today'; if (L.daysBetween(iso, t) === 1) return 'Yesterday'; return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: iso.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric' }); };

  function txLine(D, t) {
    const a = D.acc[t.account], b = D.acc[t.toAccount], cn = catName(D);
    const title = t.merchant || (['expense', 'income', 'refund'].includes(t.type) ? cn(t.category) : t.type === 'adjustment' ? 'Balance adjustment' : `${a?.name || '?'} → ${b?.name || '?'}`);
    const sub = [L.TX_TYPES[t.type]?.label, ['expense', 'income', 'refund'].includes(t.type) && t.merchant ? cn(t.category) : '', a && !['transfer', 'card-payment', 'loan-payment', 'lend', 'borrow', 'company'].includes(t.type) ? a.name : '', t.source === 'gmail' ? (t.unconfirmed ? 'from Gmail, not confirmed' : 'from Gmail, confirmed') : ''].filter(Boolean).join(' · ');
    const sign = ['income', 'refund'].includes(t.type) ? 1 : t.type === 'expense' ? -1 : t.type === 'adjustment' ? Math.sign(t.amount) : 0;
    return `<button class="row" data-tx="${esc(t.id)}" data-doc="${esc(t._doc)}"><span class="ic ${sign > 0 ? 'ok' : ''}" style="font-size:17px">${TYPE_ICON[t.type] || '•'}</span><span><b>${esc(title)}</b><span class="s">${esc(sub)}</span></span><span class="end ${sign > 0 ? 'ok' : ''}" style="color:${sign > 0 ? '' : 'var(--ink)'}">${money(sign < 0 ? -Math.abs(t.amount) : t.amount, t.currency, { sign: sign > 0 })}</span></button>`;
  }
  const bindTxRows = (root) => root.querySelectorAll('[data-tx]').forEach((r) => r.addEventListener('click', () => show('tx', { id: r.dataset.tx, doc: r.dataset.doc })));

  // ------------------------------------------------------------------ charts (inline SVG, drawn at real size)
  // Smooth "wave" lines with glowing end points, in the AION style.
  function barChart(rows, cur) {
    const W = 340, H = 170, L0 = 8, R0 = 8, T0 = 18, B0 = 26, max = Math.max(1, ...rows.flatMap((r) => [r.income, r.expense]));
    const x = (i) => L0 + (i * (W - L0 - R0)) / Math.max(1, rows.length - 1), y = (v) => T0 + (1 - v / max) * (H - T0 - B0);
    const path = (key) => { const p = rows.map((r, i) => [x(i), y(r[key])]); if (p.length < 2) return ''; let d = `M${p[0][0]},${p[0][1]}`; for (let i = 0; i < p.length - 1; i++) { const p0 = p[i - 1] || p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] || p2; d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`; } return d; };
    const last = rows.length - 1;
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Income and spending by month">
      <defs><linearGradient id="gIn" x1="0" x2="1"><stop offset="0" stop-color="#F3F7FD" stop-opacity=".35"/><stop offset="1" stop-color="#FFE4D4"/></linearGradient>
      <linearGradient id="gOut" x1="0" x2="1"><stop offset="0" stop-color="#CF5321" stop-opacity=".35"/><stop offset="1" stop-color="#FF7A1F"/></linearGradient>
      <filter id="glow"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      ${rows.map((r, i) => `<line x1="${x(i)}" x2="${x(i)}" y1="${T0}" y2="${H - B0}" stroke="var(--line)" stroke-dasharray="2 4"/><text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--soft)">${esc(M.monthLabel(r.month, { month: 'short' }))}</text>`).join('')}
      <path d="${path('income')}" fill="none" stroke="url(#gIn)" stroke-width="2.4" stroke-linecap="round"/>
      <path d="${path('expense')}" fill="none" stroke="url(#gOut)" stroke-width="2.4" stroke-linecap="round"/>
      ${rows.length ? `<circle cx="${x(last)}" cy="${y(rows[last].income)}" r="4.5" fill="#9DB6FF" filter="url(#glow)"/><circle cx="${x(last)}" cy="${y(rows[last].expense)}" r="4.5" fill="#F7C27B" filter="url(#glow)"/>` : ''}
      <text x="${L0}" y="11" font-size="10" fill="var(--soft)">${esc(M.fmt(max, cur, { short: true }))}</text></svg>
      <div class="legend"><span><i style="background:#FFE4D4"></i>Income</span><span><i style="background:#FF7A1F"></i>Spending</span></div>`;
  }
  const hbars = (pairs, cur, color = 'linear-gradient(90deg, rgba(207,83,33,.5), #FF7A1F)') => {
    const max = Math.max(1, ...pairs.map((p) => p[1]));
    return `<div class="hbars">${pairs.map(([k, v]) => `<div class="hb"><span class="k">${esc(k)}</span><span class="v">${money(v, cur)}</span><span class="track"><i style="width:${Math.max(2, (v / max) * 100)}%;background:${color}"></i></span></div>`).join('')}</div>`;
  };

  // ------------------------------------------------------------------ screens
  const S = {}, B = {};

  // ------------------------------------------------------------------ debt check (0.10.0)
  // Money you have (accounts + gold from My Gold) against everything you owe (cards, loans, money you owe, and what is
  // still to pay on the renovation in Reno App). Gold counts in All; the renovation counts in All and India.
  const links = () => V.records('links') || {};
  function debtParts(D, nw) {
    const lk = links(), conv = (v, c) => (v == null ? null : M.convert(M.toMinor(Number(v).toFixed(M.dp(c)), c), c, D.rep, D.rates));
    const gold = F.country === 'all' && lk.gold?.value ? (() => { const c = lk.gold.value[D.rep] != null ? D.rep : Object.keys(lk.gold.value)[0]; return c ? conv(lk.gold.value[c], c) : null; })() : null;
    const reno = (F.country === 'all' || F.country === 'IN') && lk.reno ? conv(lk.reno.remaining, lk.reno.cur || 'INR') : null;
    const have = nw.cash + nw.savings + nw.owed + (gold || 0), owe = nw.cards + nw.loans + (reno || 0);
    return { gold, reno, have, owe, left: owe - have };
  }
  function debtCard(D, nw) {
    const p = debtParts(D, nw), lk = links(), granted = AU.goldGranted();
    const line = (l, v, cls = '', go = '') => `<div class="dl"${go ? ` data-go="${go}" role="button"` : ''}><span>${esc(l)}</span><span class="${cls}">${v == null ? '<span class="small">not linked</span>' : money(v, D.rep)}</span></div>`;
    const head = p.left > 0 ? `<b class="bad amt">${esc(M.fmt(p.left, D.rep))}</b><span class="small"> debt left after using everything you have</span>` : `<b class="ok amt">${esc(M.fmt(-p.left, D.rep))}</b><span class="small"> left over after clearing all debt</span>`;
    const linkNote = !granted ? '<p class="small">Link My Gold and Reno App so gold counts as money you have and the renovation still to pay counts as debt.</p><div class="btn-row"><button class="btn sm primary" id="lkconn">Link My Gold & Reno App</button></div>'
      : `<p class="small" id="lkmsg">${esc([lk.gold?.at ? `Gold ${when(lk.gold.at)}` : '', lk.reno?.at ? `Renovation ${when(lk.reno.at)}` : ''].filter(Boolean).join(' · ') || 'Reading My Gold and Reno App…')}${lk.gold && !lk.gold.value ? ' · update My Gold to share its value' : ''}</p>`;
    return `<div class="card pad debt"><div class="gh"><b>Debt check${F.country !== 'all' ? ` · ${COUNTRIES[F.country]}` : ''}</b><button class="link small" id="lkre" ${granted ? '' : 'hidden'}>Refresh</button></div>
      <p style="margin:4px 0 8px">${head}</p>
      <div class="dlist">${line('Bank, cash & savings', nw.cash + nw.savings, '', 'accounts')}${nw.owed ? line('Owed to you', nw.owed, '', 'accounts') : ''}${F.country === 'all' ? line('Gold (My Gold, today)', p.gold, 'ok') : ''}
      ${line('Credit cards', nw.cards, 'bad', 'accounts')}${line('Loans & money you owe', nw.loans, 'bad', 'accounts')}${F.country !== 'AE' ? line(`Renovation still to pay${lk.reno ? ` (of ${M.fmt(M.toMinor(String(lk.reno.budget), 'INR'), 'INR', { short: true })})` : ''}`, p.reno, 'bad') : ''}</div>${linkNote}</div>`;
  }
  async function refreshLinks(force) {
    if (!AU.goldGranted()) return false;
    const lk = links(); if (!force && Date.now() - (F.linkAt || 0) < 30 * 60e3) return false; F.linkAt = Date.now();
    const out = {}, errs = [];
    try { const s = await GL.fetchSummary(); if (Object.keys(s.value).length) out.gold = { value: s.value, at: today, src: s.updated }; else out.gold = { value: null, at: today }; } catch (e) { errs.push(`My Gold: ${e.message}`); }
    try { const r = await RL.fetchReno(); out.reno = { ...r, at: today }; } catch (e) { errs.push(`Reno App: ${e.message}`); }
    const same = JSON.stringify({ g: lk.gold?.value, r: lk.reno?.remaining, b: lk.reno?.budget }) === JSON.stringify({ g: out.gold?.value ?? lk.gold?.value, r: out.reno?.remaining ?? lk.reno?.remaining, b: out.reno?.budget ?? lk.reno?.budget });
    if (!same || (out.gold && lk.gold?.at !== today) || (out.reno && lk.reno?.at !== today)) await V.mutate('links', (r) => { if (out.gold) r.gold = out.gold; if (out.reno) r.reno = out.reno; });
    if (errs.length) F.linkErr = errs.join(' · '); else F.linkErr = '';
    return true;
  }
  const today = M.todayISO();
  const when = (d) => (d === M.todayISO() ? 'updated today' : `updated ${d}`);
  S.home = async () => {
    await ready(); const D = load();
    // A country view shows its own currency: India in INR, UAE in AED (the other one is the small ≈ figure).
    if (F.country === 'IN' || F.country === 'AE') { const own = F.country === 'IN' ? 'INR' : 'AED'; if (own !== D.rep) { D.sec = D.rep; D.rep = own; } else if (D.sec === own) D.sec = own === 'INR' ? 'AED' : 'INR'; }
    const bad = V.damaged();
    const fa = countryOK(D);
    const nw = L.netWorth(D.acc, D.bal, D.rep, D.rates, fa);
    const nwSec = L.netWorth(D.acc, D.bal, D.sec, D.rates, fa);
    const month = M.todayISO().slice(0, 7);
    const sm = L.summarise(D.tx, { reporting: D.rep, latest: D.rates, catName: catName(D), filter: (t) => M.monthKey(t.date) === month && (F.country === 'all' || txCountry(D, t) === F.country) });
    const up = L.upcoming(Object.fromEntries(Object.entries(D.acc).filter(([, a]) => fa(a))), D.bal, M.todayISO(), 40).slice(0, 5);
    const bud = L.budgetUse(V.records('budgets'), D.tx.filter((t) => F.country === 'all' || txCountry(D, t) === F.country), month, { latest: D.rates, catName: catName(D) }).slice(0, 3);
    const none = !Object.keys(D.acc).length;
    const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const first = (ctx.who()?.name || '').split(' ')[0];
    const life = Object.values(V.records('life')), st = V.settings();
    const steps = [
      [!none, 'Add your accounts', 'Banks, cash, cards and loans with today\'s balances', 'acct-edit'],
      [D.tx.length > 0, 'Record or import transactions', 'Tap + after you pay, or import a bank statement', 'import'],
      [life.some((r) => r.kind === 'bill'), 'Add your bills', 'DEWA, rent, school fees, insurance, subscriptions', 'bills'],
      [Object.keys(V.records('budgets')).length > 0, 'Set a monthly budget', 'A limit for all spending or one category', 'plan'],
      [life.some((r) => r.kind === 'zakat'), 'Work out your Zakat', 'Once a year, with gold from My Gold', 'zakat'],
      [!!V.records('family').cfg, 'Set up the family companion', 'Track the India household\'s spending', 'family'],
      [(() => { try { return !!localStorage.getItem('myfyn.cal.done'); } catch { return false; } })(), 'Add reminders to Calendar', 'Due dates remind you even when MyFin is closed', 'calendar'],
    ];
    const doneN = steps.filter((x) => x[0]).length, showSetup = doneN < steps.length && !st.homeSetupHidden;
    const setup = showSetup ? `<div class="card setup"><div class="gh"><b>Get started</b><span class="small">${doneN} of ${steps.length} done</span></div><span class="track"><i style="width:${(doneN / steps.length) * 100}%;background:var(--amber)"></i></span>
      <div class="list">${steps.filter((x) => !x[0]).slice(0, 4).map(([, t, d, go]) => `<button class="row" data-go="${go}"><span class="ic">${SEC.ICONS[go] || ICON.plus}</span><span><b>${esc(t)}</b><span class="s">${esc(d)}</span></span><span class="end">${ICON.chev}</span></button>`).join('')}</div>
      <button class="link small" id="hideSetup">Hide this</button></div>` : '';
    const sc = (Array.isArray(st.shortcuts) ? st.shortcuts : SEC.DEFAULT_SHORTCUTS).filter((k) => SEC.SHORT[k]);
    const shortcuts = `<div class="shortcuts"><h2 class="gh"><span>Shortcuts</span><button class="link" id="editSc">Edit</button></h2><div class="sc-grid">${sc.map((k) => `<button class="sc" data-go="${k}">${SEC.ICONS[k]}<span>${esc(SEC.SHORT[k])}</span></button>`).join('')}<button class="sc" data-go="more">${ICON.plus}<span>More</span></button></div></div>`;
    const upHtml = `<h2>Card payments & EMIs</h2>${up.length ? `<div class="card list">${up.map((u) => `<button class="row" data-acct="${esc(u.account)}"><span class="ic ${L.daysBetween(M.todayISO(), u.date) <= 3 ? 'bad' : 'warn'}">${ICON.history}</span><span><b>${esc(u.label)}</b><span class="s">${esc(dayLabel(u.date))}${u.min ? ` · minimum ${esc(M.fmt(u.min, u.currency))}` : ''}</span></span><span class="end">${money(u.amount, u.currency)}</span></button>`).join('')}</div>`
      : `<div class="card empty"><p class="small">${Object.values(D.acc).some((a) => a.type === 'card' || a.type === 'loan') ? 'Nothing due in the next 40 days.' : 'Add a credit card with its due day, or a loan with its EMI day, and the dates appear here.'}</p></div>`}`;
    const budHtml = `<h2 class="gh"><span>Budgets this month</span><button class="link" data-go="plan">${bud.length ? 'All' : 'Set one'}</button></h2>${bud.length ? `<div class="card">${bud.map((b) => `<div class="bud"><div class="r"><b>${esc(b.budget.category ? catName(D)(b.budget.category) : 'All spending')}</b><span class="${b.pct > 1 ? 'bad' : b.pct > 0.85 ? 'warn' : 'small'}">${money(b.spent, b.budget.currency)} of ${money(b.budget.amount, b.budget.currency)}</span></div><span class="track"><i style="width:${Math.min(100, b.pct * 100)}%;background:${b.pct > 1 ? 'var(--red)' : b.pct > 0.85 ? 'var(--gold)' : 'var(--emerald)'}"></i></span></div>`).join('')}</div>`
      : '<div class="card empty"><p class="small">A monthly limit shows how much is left, here, every day.</p></div>'}`;
    const recentHtml = `<h2 class="gh"><span>Recent</span>${D.tx.length ? '<button class="link" data-go="activity">All</button>' : ''}</h2>${D.tx.length ? `<div class="card list">${D.tx.slice(0, 7).map((t) => txLine(D, t)).join('')}</div>`
      : `<div class="card empty"><p class="small">No transactions yet. Add one with + or import a bank statement.</p><div class="btn-row"><button class="btn sm primary" data-go="tx">Add transaction</button><button class="btn sm" data-go="import">Import statement</button></div></div>`}`;
    return `
    <div class="home-head"><h1>${greet}${first ? `, ${esc(first)}` : ''}</h1><p class="lead">${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</p></div>
    ${bad.length ? `<div class="card" style="border-color:var(--red)"><b class="bad">Some data couldn't be opened</b><p class="small">${bad.map(esc).join(', ')} — restore a backup in Security. Nothing was overwritten.</p></div>` : ''}
    <div class="home-grid"><div class="home-main">
    ${seg('country', [['all', 'All'], ['AE', 'UAE'], ['IN', 'India']], F.country)}
    <div class="hero">
      <small>Net worth${F.country !== 'all' ? ` · ${COUNTRIES[F.country]}` : ''}</small>
      <span class="big amt" data-roll="${nw.net}" data-cur="${D.rep}">${M.fmtHTML(nw.net, D.rep)}</span>
      <span class="pill amt">≈ ${esc(M.fmt(nwSec.net, D.sec, { short: true }))}</span>
      ${nw.missingRate.length ? `<p class="small" style="color:#fff;opacity:.7">No rate yet for ${esc([...new Set(nw.missingRate)].join(', '))}; those accounts are left out.</p>` : ''}
    </div>
    <div class="tiles">
      <button class="tile" data-go="accounts"><small>Available cash</small><b>${money(nw.cash, D.rep, { short: true })}</b></button>
      <button class="tile" data-go="activity"><small>Spent in ${esc(M.monthLabel(month, { month: 'long' }))}</small><b>${money(sm.expense, D.rep, { short: true })}</b><span class="s">of ${money(sm.income, D.rep, { short: true })} in</span></button>
      <button class="tile" data-go="accounts"><small>Cards owed</small><b>${money(nw.cards, D.rep, { short: true })}</b></button>
      <button class="tile" data-go="accounts"><small>Loans left</small><b>${money(nw.loans, D.rep, { short: true })}</b></button>
      ${nw.owed ? `<button class="tile" data-go="accounts"><small>Owed to you</small><b>${money(nw.owed, D.rep, { short: true })}</b></button>` : ''}
      ${nw.savings ? `<button class="tile" data-go="accounts"><small>Savings & deposits</small><b>${money(nw.savings, D.rep, { short: true })}</b></button>` : ''}
    </div>
    ${debtCard(D, nw)}
    ${(() => {
      const fresh = Object.values(V.records('inbox')).filter((x) => x.status === 'new').length, cid = st.gmailClientId;
      if (cid && !G.connected()) return `<div class="card gmail-nudge"><span class="small">${fresh ? `${fresh} suggestion${fresh > 1 ? 's' : ''} from Gmail waiting. ` : ''}Gmail isn't connected, so new bills and spending aren't being picked up.</span><span class="btn-row"><button class="btn sm primary" id="gmRe">Reconnect Gmail</button>${fresh ? '<button class="btn sm" data-go="inbox">Open inbox</button>' : ''}</span></div>`;
      return fresh ? `<button class="card gmail-nudge" data-go="inbox"><span class="small"><b>${fresh} new from Gmail</b> · bills and receipts to review</span></button>` : '';
    })()}
    ${dueBlock?.(D, up) || ''}${shortcuts}${setup}
    ${upHtml}${recentHtml}
    </div><div class="home-side">${lifeBlock?.(D) || ''}${budHtml}</div></div>`;
  };
  B.home = (root) => {
    root.querySelector('#gmRe')?.addEventListener('click', async () => { try { await G.loadFromDrive(); await G.connect(V.settings().gmailClientId, 'home'); } catch (e) { toast(e.message); } });
    root.querySelector('#hideSetup')?.addEventListener('click', async () => { await V.setSetting('homeSetupHidden', true); show('home', {}, { push: false }); });
    root.querySelector('#editSc')?.addEventListener('click', () => {
      const cur = Array.isArray(V.settings().shortcuts) ? V.settings().shortcuts : SEC.DEFAULT_SHORTCUTS;
      openSheet(`<h2>Shortcuts on Home</h2><p class="lead">Pick up to 7. Everything else stays under More.</p><div class="list">${SEC.ALL.map(([k, t]) => `<label class="check"><input type="checkbox" value="${k}" ${cur.includes(k) ? 'checked' : ''}> <span>${esc(t)}</span></label>`).join('')}</div><p class="err" id="scerr"></p>
        <div class="btn-row"><button class="btn primary wide" id="scok">Save</button><button class="btn wide" id="scx">Cancel</button></div>`, (b) => {
        b.querySelector('#scx').addEventListener('click', closeSheet);
        b.querySelector('#scok').addEventListener('click', async () => {
          const pick = [...b.querySelectorAll('input:checked')].map((x) => x.value);
          if (pick.length > 7) { b.querySelector('#scerr').textContent = 'Choose 7 or fewer.'; return; }
          await V.setSetting('shortcuts', pick); closeSheet(); show('home', {}, { push: false });
        });
      });
    });
    bindSeg(root, 'country', (v) => { F.country = v; show('home'); });
    root.querySelector('#lkconn')?.addEventListener('click', async () => { try { sessionStorage.setItem('myfyn.back', 'home'); await AU.signIn({ extra: 'Files.Read' }); } catch (e) { toast(e.message); } });
    const lkRun = async (force) => { const m = root.querySelector('#lkmsg'); if (force && m) m.textContent = 'Reading My Gold and Reno App…'; try { const changed = await refreshLinks(force); if (F.linkErr) { if (m) m.textContent = F.linkErr; if (force) toast(F.linkErr); } else if (changed && root.isConnected) show('home', {}, { push: false }); } catch (e) { if (m) m.textContent = e.message; } };
    root.querySelector('#lkre')?.addEventListener('click', () => { F.linkAt = 0; lkRun(true); });
    if (AU.goldGranted() && Date.now() - (F.linkAt || 0) > 30 * 60e3) lkRun(false);
    root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
    root.querySelectorAll('[data-due]').forEach((b) => b.addEventListener('click', () => show(b.dataset.due, { id: b.dataset.id })));
    root.querySelectorAll('[data-acct]').forEach((b) => b.addEventListener('click', () => show('account', { id: b.dataset.acct })));
    bindTxRows(root);
    ctx.roll(root.querySelector('[data-roll]'));
  };

  // ---- accounts
  S.accounts = async () => {
    await ready(); const D = load();
    const groups = {};
    for (const [id, a] of Object.entries(D.acc)) { if (a.archived) continue; (groups[L.ACCOUNT_TYPES[a.type]?.group || 'cash'] ||= []).push([id, a]); }
    const archived = Object.entries(D.acc).filter(([, a]) => a.archived);
    return `<h1>Accounts</h1>
    <div class="btn-row" style="margin:0 0 6px"><button class="btn primary wide" id="add">${ICON.plus} Add account</button></div>
    ${Object.entries(L.GROUPS).filter(([g]) => groups[g]).map(([g, label]) => {
      const tot = groups[g].reduce((s, [id, a]) => s + (M.convert(owed(a, D.bal[id]), a.currency, D.rep, D.rates) || 0), 0);
      return `<h2 class="gh"><span>${esc(label)}</span><span class="small amt">${esc(M.fmt(tot, D.rep))}</span></h2><div class="card list">${groups[g].sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([id, a]) => {
        const v = owed(a, D.bal[id]); const ver = a.verified && a.verified.amount === D.bal[id] ? `verified ${esc(a.verified.date)}` : 'calculated';
        return `<button class="row" data-acct="${esc(id)}"><span class="ic">${esc(COUNTRIES[a.country] ? a.country : '•')}</span><span><b>${esc(a.name)}</b><span class="s">${esc([a.institution, L.ACCOUNT_TYPES[a.type]?.label, a.last4 ? `••${a.last4}` : ''].filter(Boolean).join(' · '))}</span></span><span class="end" style="text-align:right">${money(v, a.currency)}<span class="s" style="display:block;font-size:11.5px">${L.isLiability(a) ? 'owed · ' : ''}${ver}</span></span></button>`;
      }).join('')}</div>`;
    }).join('')}
    ${!Object.keys(groups).length ? '<p class="small">No accounts yet. Add your bank accounts, cash, cards, loans and money lent or borrowed.</p>' : ''}
    ${archived.length ? `<h2>Archived</h2><div class="card list">${archived.map(([id, a]) => `<button class="row" data-acct="${esc(id)}"><span class="ic">•</span><span><b>${esc(a.name)}</b><span class="s">Archived — history kept</span></span><span class="end">${ICON.chev}</span></button>`).join('')}</div>` : ''}`;
  };
  B.accounts = (root) => {
    root.querySelector('#add').addEventListener('click', () => show('acct-edit'));
    root.querySelectorAll('[data-acct]').forEach((b) => b.addEventListener('click', () => show('account', { id: b.dataset.acct })));
  };

  S.account = async ({ id }) => {
    await ready(); const D = load(); const a = D.acc[id];
    if (!a) return '<p class="pad">That account no longer exists.</p>';
    const b = D.bal[id], v = owed(a, b), mine = D.tx.filter((t) => t.account === id || t.toAccount === id);
    let extra = '';
    if (a.type === 'card') {
      const util = a.limit ? v / a.limit : 0, due = L.nextDate(a.dueDay, M.todayISO());
      extra = `<div class="card"><div class="bud"><div class="r"><b>Used ${Math.round(util * 100)}%</b><span class="small">limit ${money(a.limit || 0, a.currency)}</span></div><span class="track"><i style="width:${Math.min(100, util * 100)}%;background:${util > 0.7 ? 'var(--red)' : util > 0.3 ? 'var(--gold)' : 'var(--emerald)'}"></i></span></div>
        <div class="kv"><span>Available</span><b>${money(Math.max(0, (a.limit || 0) - v), a.currency)}</b></div>
        ${due ? `<div class="kv"><span>Next due date</span><b>${esc(dayLabel(due))}</b></div>` : ''}
        ${a.minPct && v > 0 ? `<div class="kv"><span>Minimum (${a.minPct}%)</span><b>${money(Math.round(v * a.minPct / 100), a.currency)}</b></div>` : ''}
        ${a.statementDay ? `<div class="kv"><span>Statement day</span><b>${a.statementDay}</b></div>` : ''}</div>`;
    }
    if (a.type === 'loan') {
      const sp = L.nextSplit(a, v), po = L.payoff(a, v);
      extra = `<div class="card">
        <div class="kv"><span>Original loan</span><b>${money(a.principal || 0, a.currency)}</b></div>
        <div class="kv"><span>Rate</span><b>${a.ratePct || 0}% ${esc(a.method || 'reducing')}</b></div>
        <div class="kv"><span>EMI</span><b>${money(a.emi || L.emi(a.principal, a.ratePct, a.months, a.method), a.currency)}${a.emiDay ? ` on day ${a.emiDay}` : ''}</b></div>
        <div class="kv"><span>Next EMI split</span><b>${money(sp.principal, a.currency)} principal · ${money(sp.interest, a.currency)} interest</b></div>
        <div class="kv"><span>If paid as scheduled</span><b>${Number.isFinite(po.months) ? `${po.months} months · ${esc(M.fmt(po.interest, a.currency))} interest` : 'EMI is below the interest'}</b></div>
        <div class="btn-row"><button class="btn wide" id="sched">Schedule and prepayment</button></div></div>`;
    }
    if (['receivable', 'payable'].includes(a.type) && (a.dueDate || a.terms)) extra = `<div class="card">${a.dueDate ? `<div class="kv"><span>Expected repayment</span><b>${esc(a.dueDate)}</b></div>` : ''}${a.terms ? `<p class="small">${esc(a.terms)}</p>` : ''}</div>`;
    return `<p class="crumb"><button class="link" data-back>‹ Accounts</button></p>
    <h1>${esc(a.name)}</h1>
    <p class="lead">${esc([a.institution, L.ACCOUNT_TYPES[a.type]?.label, COUNTRIES[a.country], a.currency, a.last4 ? `••${a.last4}` : ''].filter(Boolean).join(' · '))}${a.archived ? ' · archived' : ''}</p>
    <div class="hero"><small>${L.isLiability(a) ? 'Owed' : a.type === 'receivable' ? 'Owed to you' : 'Balance'}</small><span class="big amt">${M.fmtHTML(v, a.currency)}</span>
      <span class="pill">${a.verified ? `${a.verified.amount === b ? 'Matches' : 'Differs from'} what you confirmed on ${esc(a.verified.date)}` : 'Calculated from your entries'}</span></div>
    <div class="acts3"><button class="btn" id="addtx">${ICON.plus} Add</button><button class="btn" id="rec">Check balance</button><button class="btn" id="edit">Edit</button></div>
    ${extra}
    <h2>Transactions</h2>
    <div class="card list">${mine.length ? mine.slice(0, 60).map((t) => txLine(D, t)).join('') : '<p class="small">Nothing recorded yet.</p>'}</div>`;
  };
  B.account = (root, { id }) => {
    root.querySelector('[data-back]')?.addEventListener('click', () => show('accounts'));
    bindTxRows(root);
    root.querySelector('#edit')?.addEventListener('click', () => show('acct-edit', { id }));
    root.querySelector('#sched')?.addEventListener('click', () => show('loan', { id }));
    root.querySelector('#addtx')?.addEventListener('click', () => {
      const a = V.records('accounts')[id];
      const type = a.type === 'card' ? 'expense' : a.type === 'loan' ? 'loan-payment' : a.type === 'receivable' ? 'transfer' : 'expense';
      show('tx', type === 'loan-payment' ? { type, toAccount: id } : { type, account: id });
    });
    root.querySelector('#rec')?.addEventListener('click', () => reconcile(id));
  };

  function reconcile(id) {
    const D = load(), a = D.acc[id], liab = L.isLiability(a);
    openSheet(`<h2>Check ${esc(a.name)}</h2><p class="lead">What does your bank or statement show right now? MyFin calculates ${money(owed(a, D.bal[id]), a.currency)}.</p>
      <div class="field"><label for="rv">${liab ? 'Amount owed' : 'Balance'} (${esc(a.currency)})</label><input id="rv" inputmode="decimal" value="${M.toInput(owed(a, D.bal[id]), a.currency)}"></div>
      <p class="small">If it differs, MyFin records a balance adjustment so the two match, and marks the balance as verified today.</p>
      <p class="err" id="rerr"></p><div class="btn-row"><button class="btn primary wide" id="do">Save</button><button class="btn wide" id="x">Cancel</button></div>`, (b) => {
      b.querySelector('#x').addEventListener('click', closeSheet);
      b.querySelector('#do').addEventListener('click', async () => {
        const v = M.toMinor(b.querySelector('#rv').value, a.currency); if (Number.isNaN(v)) { b.querySelector('#rerr').textContent = 'Enter an amount.'; return; }
        const target = liab ? -v : v, diff = target - D.bal[id], today = M.todayISO();
        try {
          if (diff) await saveTx({ type: 'adjustment', date: today, account: id, amount: diff, currency: a.currency, country: a.country, notes: 'Balance check' });
          await V.mutate('accounts', (r) => { r[id] = { ...r[id], verified: { date: today, amount: target } }; });
          closeSheet(); toast(diff ? `Adjusted by ${M.fmt(diff, a.currency, { sign: true })}` : 'Balance matches'); show('account', { id });
        } catch (e) { b.querySelector('#rerr').textContent = e.message; }
      });
    });
  }

  // ---- account editor
  S['acct-edit'] = async ({ id, type: presetType } = {}) => {
    await ready(); const D = load(); const a = id ? D.acc[id] : { type: presetType || 'bank', country: 'AE', currency: 'AED', openingDate: M.todayISO() };
    const v = (k) => esc(a[k] ?? '');
    const mon = (k, neg) => (a[k] != null ? M.toInput(neg ? -a[k] : a[k], a.currency) : '');
    return `<p class="crumb"><button class="link" data-back>‹ Back</button></p>
    <h1>${id ? 'Edit account' : 'Add account'}</h1>
    <div class="field"><label for="f-type">Type</label><select id="f-type">${Object.entries(L.ACCOUNT_TYPES).map(([k, t]) => opt(k, t.label, a.type)).join('')}</select></div>
    <div class="field"><label for="f-name" id="l-name">Name</label><input id="f-name" value="${v('name')}" placeholder="e.g. ENBD salary account" autocomplete="off"></div>
    <div class="field" data-for="bank cash wallet fd savings card loan"><label for="f-inst">Bank or provider</label><input id="f-inst" value="${v('institution')}" autocomplete="off"></div>
    <div class="grid2"><div class="field"><label for="f-country">Country</label><select id="f-country">${Object.entries(COUNTRIES).map(([k, l]) => opt(k, l, a.country)).join('')}</select></div>
    <div class="field"><label for="f-cur">Currency</label><select id="f-cur" ${id && D.tx.some((t) => t.account === id || t.toAccount === id) ? 'disabled' : ''}>${M.CURRENCY_CODES.map((c) => opt(c, c, a.currency)).join('')}</select></div></div>
    <div class="grid2"><div class="field"><label for="f-open" id="l-open">Balance today</label><input id="f-open" inputmode="decimal" value="${mon('opening', L.isLiability(a))}" placeholder="0.00"></div>
    <div class="field"><label for="f-odate">As of</label><input id="f-odate" type="date" value="${v('openingDate')}"></div></div>
    <div class="field" data-for="bank card wallet fd savings"><label for="f-last4">Last 4 digits (optional)</label><input id="f-last4" inputmode="numeric" maxlength="4" value="${v('last4')}" autocomplete="off"><span class="hint">Full account numbers will go in the encrypted documents vault in a later phase.</span></div>
    <div data-for="card"><div class="grid2"><div class="field"><label for="f-limit">Credit limit</label><input id="f-limit" inputmode="decimal" value="${mon('limit')}"></div><div class="field"><label for="f-minpct">Minimum payment %</label><input id="f-minpct" inputmode="decimal" value="${v('minPct')}" placeholder="5"></div></div>
      <div class="grid2"><div class="field"><label for="f-stmt">Statement day</label><input id="f-stmt" inputmode="numeric" value="${v('statementDay')}" placeholder="1–31"></div><div class="field"><label for="f-due">Due day</label><input id="f-due" inputmode="numeric" value="${v('dueDay')}" placeholder="1–31"></div></div></div>
    <div data-for="loan"><div class="grid2"><div class="field"><label for="f-princ">Original amount</label><input id="f-princ" inputmode="decimal" value="${mon('principal')}"></div><div class="field"><label for="f-rate">Interest % a year</label><input id="f-rate" inputmode="decimal" value="${v('ratePct')}" placeholder="0"></div></div>
      <div class="grid2"><div class="field"><label for="f-months">Tenure (months)</label><input id="f-months" inputmode="numeric" value="${v('months')}"></div><div class="field"><label for="f-method">Interest method</label><select id="f-method">${opt('reducing', 'Reducing balance', a.method)}${opt('flat', 'Flat', a.method)}${opt('zero', 'Interest-free', a.method)}</select></div></div>
      <div class="grid2"><div class="field"><label for="f-emi">EMI</label><input id="f-emi" inputmode="decimal" value="${mon('emi')}" placeholder="worked out"></div><div class="field"><label for="f-emiday">EMI day</label><input id="f-emiday" inputmode="numeric" value="${v('emiDay')}" placeholder="1–31"></div></div>
      <div class="field"><label for="f-start">First EMI date</label><input id="f-start" type="date" value="${v('startDate')}"></div></div>
    <div data-for="receivable payable deposit"><div class="field"><label for="f-duedate">Expected repayment date</label><input id="f-duedate" type="date" value="${v('dueDate')}"></div>
      <div class="field"><label for="f-terms">Terms / notes</label><input id="f-terms" value="${v('terms')}" placeholder="e.g. interest-free, monthly"></div></div>
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="save">Save account</button>${id ? `<button class="btn wide" id="arch">${a.archived ? 'Restore from archive' : 'Archive (keeps history)'}</button><button class="btn wide danger" id="delacct">Delete account</button>` : ''}</div>`;
  };
  B['acct-edit'] = (root, { id } = {}) => {
    const $ = (s) => root.querySelector(s);
    $('[data-back]').addEventListener('click', () => (id ? show('account', { id }) : show('accounts')));
    const sync = () => {
      const t = $('#f-type').value, liab = L.ACCOUNT_TYPES[t].side === 'liability';
      root.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(t); });
      $('#l-open').textContent = t === 'loan' ? 'Still owed today' : liab ? 'Owed today' : t === 'receivable' ? 'Owed to you today' : 'Balance today';
      $('#l-name').textContent = ['receivable', 'payable'].includes(t) ? 'Person or company' : 'Name';
    };
    $('#f-type').addEventListener('change', sync); sync();
    const auto = () => { const cur = $('#f-cur').value, P = M.toMinor($('#f-princ').value, cur), n = +$('#f-months').value; if (P > 0 && n > 0) $('#f-emi').placeholder = M.toInput(L.emi(P, +$('#f-rate').value || 0, n, $('#f-method').value), cur); };
    ['#f-princ', '#f-rate', '#f-months', '#f-method'].forEach((s) => $(s).addEventListener('input', auto)); auto();
    $('#arch')?.addEventListener('click', async () => {
      const a = V.records('accounts')[id];
      if (!a.archived && !await ask({ title: 'Archive this account?', text: 'It disappears from lists and totals, but every transaction stays in your history. You can restore it later.', ok: 'Archive' })) return;
      try { await V.mutate('accounts', (r) => { r[id] = { ...r[id], archived: !a.archived }; }); show('accounts'); } catch (e) { $('#err').textContent = e.message; }
    });
    $('#delacct')?.addEventListener('click', async () => {
      const a = V.records('accounts')[id], used = load().tx.filter((t) => t.account === id || t.toAccount === id);
      const text = used.length
        ? `Its ${used.length} transaction${used.length === 1 ? ' is' : 's are'} deleted too, and balances and reports change. A backup made earlier still has them. To keep the history, use Archive instead.`
        : 'It has no transactions. A backup made earlier still has it.';
      if (!await ask({ title: `Delete ${a.name}?`, text, ok: used.length ? `Delete account and ${used.length} transaction${used.length === 1 ? '' : 's'}` : 'Delete', danger: true })) return;
      try {
        if (used.length) await saveTxBatch(used.map((t) => ({ remove: { id: t.id, doc: t._doc } })));
        await V.mutate('accounts', (r) => { delete r[id]; });
        const s = V.settings(), ga = s.gmailAccounts;
        if (ga && Object.values(ga).includes(id)) await V.setSetting('gmailAccounts', Object.fromEntries(Object.entries(ga).filter(([, v]) => v !== id)));
        toast('Account deleted'); show('accounts');
      } catch (e) { $('#err').textContent = e.message; }
    });
    $('#save').addEventListener('click', async () => {
      const t = $('#f-type').value, cur = $('#f-cur').value, liab = L.ACCOUNT_TYPES[t].side === 'liability';
      const name = $('#f-name').value.trim(); if (!name) { $('#err').textContent = 'Give the account a name.'; return; }
      const num = (sel) => { const s = $(sel).value.trim(); if (!s) return null; const m = M.toMinor(s, cur); if (Number.isNaN(m)) throw new Error(`Check the amount "${s}".`); return m; };
      const int = (sel, lo, hi) => { const s = $(sel).value.trim(); if (!s) return null; const n = Number(s); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`Use a whole number from ${lo} to ${hi}.`); return n; };
      try {
        const opening = num('#f-open') ?? 0;
        if (opening < 0) throw new Error(liab ? 'Enter the amount owed as a positive number.' : 'For an overdrawn account, enter a negative balance as a balance adjustment later.');
        const rec = { type: t, name, institution: $('#f-inst').value.trim() || null, country: $('#f-country').value, currency: cur, opening: liab ? -opening : opening, openingDate: $('#f-odate').value || M.todayISO() };
        const l4 = $('#f-last4').value.trim(); if (l4 && !/^\d{4}$/.test(l4)) throw new Error('Last 4 digits: exactly 4 numbers.'); rec.last4 = l4 || null;
        if (t === 'card') Object.assign(rec, { limit: num('#f-limit'), minPct: $('#f-minpct').value ? Number($('#f-minpct').value) : null, statementDay: int('#f-stmt', 1, 31), dueDay: int('#f-due', 1, 31) });
        if (t === 'loan') {
          const principal = num('#f-princ') ?? opening, months = int('#f-months', 1, 600), ratePct = Number($('#f-rate').value || 0), method = $('#f-method').value;
          if (!(ratePct >= 0 && ratePct < 100)) throw new Error('Interest rate looks wrong.');
          Object.assign(rec, { principal, months, ratePct, method, emi: num('#f-emi') ?? (months ? L.emi(principal, ratePct, months, method) : null), emiDay: int('#f-emiday', 1, 31), startDate: $('#f-start').value || null });
        }
        if (['receivable', 'payable', 'deposit'].includes(t)) Object.assign(rec, { dueDate: $('#f-duedate').value || null, terms: $('#f-terms').value.trim() || null });
        const nid = id || `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        await V.mutate('accounts', (r) => { r[nid] = { ...(r[nid] || {}), ...rec }; });
        toast(id ? 'Account saved' : 'Account added'); show('account', { id: nid });
      } catch (e) { $('#err').textContent = e.message; }
    });
  };

  // ---- loan schedule
  S.loan = async ({ id }) => {
    await ready(); const D = load(); const a = D.acc[id];
    const rows = L.schedule({ principal: a.principal || -a.opening, ratePct: a.ratePct, months: a.months || 12, method: a.method, start: a.startDate || a.openingDate, payment: a.emi });
    const out = -D.bal[id], tot = rows.reduce((s, r) => s + r.interest, 0);
    return `<p class="crumb"><button class="link" data-back>‹ ${esc(a.name)}</button></p><h1>Loan schedule</h1>
    <p class="lead">From the loan's original terms. Still owed now: <b class="amt">${esc(M.fmt(out, a.currency))}</b>. Total interest over the loan: <b class="amt">${esc(M.fmt(tot, a.currency))}</b>.</p>
    <div class="card"><h2 style="margin-top:0">Prepayment</h2><div class="field"><label for="pp">Pay extra now (${esc(a.currency)})</label><input id="pp" inputmode="decimal" placeholder="0.00"></div><div id="ppres" class="small"></div></div>
    <div class="card scroll"><table class="tbl"><thead><tr><th>#</th><th>Date</th><th class="n">EMI</th><th class="n">Interest</th><th class="n">Principal</th><th class="n">Left</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${r.n}</td><td>${esc(r.date)}</td><td class="n amt">${esc(M.fmt(r.payment, a.currency))}</td><td class="n amt">${esc(M.fmt(r.interest, a.currency))}</td><td class="n amt">${esc(M.fmt(r.principal, a.currency))}</td><td class="n amt">${esc(M.fmt(r.balance, a.currency))}</td></tr>`).join('')}</tbody></table></div>`;
  };
  B.loan = (root, { id }) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('account', { id }));
    const D = load(), a = D.acc[id], out = -D.bal[id];
    const calc = () => {
      const pp = M.toMinor(root.querySelector('#pp').value || '0', a.currency); if (Number.isNaN(pp)) return;
      const base = L.payoff(a, out), w = L.payoff(a, out, pp);
      root.querySelector('#ppres').innerHTML = !Number.isFinite(base.months) ? 'The EMI is below the monthly interest — check the loan details.' : pp > 0 ? `Finishes in <b>${w.months}</b> months instead of ${base.months}, saving about <b class="amt">${esc(M.fmt(base.interest - w.interest, a.currency))}</b> interest. Early settlement charges from your lender are not included.` : `As scheduled: ${base.months} months and about <span class="amt">${esc(M.fmt(base.interest, a.currency))}</span> interest left.`;
    };
    root.querySelector('#pp').addEventListener('input', calc); calc();
  };

  // ---- add / edit transaction
  const FLOW = {
    expense: { from: 'Paid from', fromF: (a) => !['loan', 'payable', 'receivable', 'deposit'].includes(a.type), cat: 'expense' },
    income: { from: 'Received into', fromF: (a) => ['cash', 'savings'].includes(L.ACCOUNT_TYPES[a.type].group), cat: 'income' },
    refund: { from: 'Refunded to', fromF: (a) => !['loan', 'payable', 'receivable', 'deposit'].includes(a.type), cat: 'expense' },
    transfer: { from: 'From', fromF: () => true, to: 'To', toF: () => true },
    'card-payment': { from: 'Paid from', fromF: (a) => ['cash', 'savings'].includes(L.ACCOUNT_TYPES[a.type].group), to: 'Card', toF: (a) => a.type === 'card' },
    'loan-payment': { from: 'Paid from', fromF: (a) => ['cash', 'savings'].includes(L.ACCOUNT_TYPES[a.type].group), to: 'Loan', toF: (a) => ['loan', 'payable'].includes(a.type) },
    lend: { from: 'Paid from', fromF: (a) => ['cash', 'savings', 'cards'].includes(L.ACCOUNT_TYPES[a.type].group), to: 'Lent to', toF: (a) => a.type === 'receivable', newType: 'receivable' },
    borrow: { from: 'Borrowed from', fromF: (a) => a.type === 'payable', to: 'Received into', toF: (a) => ['cash', 'savings'].includes(L.ACCOUNT_TYPES[a.type].group), newFrom: 'payable' },
    company: { from: 'Paid from', fromF: (a) => ['cash', 'cards'].includes(L.ACCOUNT_TYPES[a.type].group), to: 'Claim from', toF: (a) => a.type === 'receivable', newType: 'receivable' },
    adjustment: { from: 'Account', fromF: () => true },
  };

  S.tx = async (p = {}) => {
    await ready(); const D = load();
    let t;
    if (p.id) { t = { ...(V.records(p.doc)[p.id] || {}) }; t.id = p.id; t._doc = p.doc; }
    else t = F.draft && F.draft._keep ? F.draft : { type: p.type || 'expense', date: M.todayISO(), account: p.account || Object.entries(D.acc).find(([, a]) => !a.archived && a.type === 'bank')?.[0] || '', toAccount: p.toAccount || '' };
    F.draft = { ...t, _keep: false };
    const fl = FLOW[t.type], a = D.acc[t.account], b = D.acc[t.toAccount], cur = a?.currency || 'AED';
    const amtVal = t.amount != null ? M.toInput(Math.abs(t.amount), cur) : '';
    const newOpt = (kind) => `<option value="__new">+ New ${kind === 'payable' ? 'person I owe' : 'person or company'}…</option>`;
    return `<p class="crumb"><button class="link" data-back>‹ Back</button></p>
    <h1>${p.id ? 'Edit' : 'New'} ${esc(L.TX_TYPES[t.type].label.toLowerCase())}</h1>
    ${p.id ? '' : `<div class="card scan"><b>Scan a bill</b><span class="small">Photo, PDF or pasted text: Gemini fills in the amount, shop, date and category for you to check.</span>
      <div class="scan-btns"><button type="button" class="btn sm" id="scCam">${ICON.camera || ''}Camera</button><button type="button" class="btn sm" id="scUp">Photo or PDF</button><button type="button" class="btn sm" id="scPaste">Paste</button></div>
      <input type="file" id="scCamF" accept="image/*" capture="environment" hidden><input type="file" id="scUpF" accept="image/*,application/pdf,.pdf,.heic" hidden><p class="small" id="scMsg" aria-live="polite"></p></div>`}
    <div class="chips" id="types">${Object.entries(L.TX_TYPES).map(([k, x]) => `<button type="button" class="chip" aria-pressed="${k === t.type}" data-t="${k}">${esc(x.label.replace(' (to claim)', ''))}</button>`).join('')}</div>
    <div class="amount-in"><span class="cur" id="curlbl">${esc(cur)}</span><input id="amt" inputmode="decimal" placeholder="0.00" value="${amtVal}" autocomplete="off" aria-label="Amount"></div>
    ${t.type === 'adjustment' ? seg('dir', [['up', 'Increase'], ['down', 'Decrease']], (t.amount ?? 1) >= 0 ? 'up' : 'down') : ''}
    <div class="field"><label for="acc">${esc(fl.from)}</label><select id="acc">${acctOpts(D, fl.fromF, t.account)}${fl.newFrom ? newOpt(fl.newFrom) : ''}</select></div>
    <div class="field" id="newfrom-f" hidden><label for="newfrom">Name</label><input id="newfrom" autocomplete="off"></div>
    ${fl.to ? `<div class="field"><label for="to">${esc(fl.to)}</label><select id="to">${acctOpts(D, fl.toF, t.toAccount)}${fl.newType ? newOpt(fl.newType) : ''}</select></div>
      <div class="field" id="newto-f" hidden><label for="newto">Name</label><input id="newto" autocomplete="off" placeholder="${t.type === 'company' ? 'e.g. Choppershoot claims' : 'e.g. Ali'}"></div>` : ''}
    <div class="field" id="toamt-f" ${a && b && a.currency !== b.currency ? '' : 'hidden'}><label for="toamt">Amount received${b ? ` (${esc(b.currency)})` : ''}</label><input id="toamt" inputmode="decimal" value="${t.toAmount != null && b ? M.toInput(t.toAmount, b.currency) : ''}"><span class="hint" id="ratehint"></span></div>
    ${fl.cat ? `<div class="field"><label for="cat">Category</label><select id="cat">${catOpts(D, fl.cat, t.category)}<option value="__add">+ Add your own…</option></select><input id="catNew" class="add-own" autocomplete="off" placeholder="New category name" hidden></div>` : ''}
    ${t.type === 'loan-payment' ? `<div class="grid2"><div class="field"><label for="prin">Principal</label><input id="prin" inputmode="decimal" value="${t.principal != null ? M.toInput(t.principal, cur) : ''}"></div><div class="field"><label for="int">Interest</label><input id="int" inputmode="decimal" value="${t.interest != null ? M.toInput(t.interest, cur) : ''}"></div></div><p class="small" id="splithint"></p>` : ''}
    <div class="grid2"><div class="field"><label for="date">Date</label><input id="date" type="date" value="${esc(t.date)}"></div>
    ${['transfer', 'card-payment', 'loan-payment', 'lend'].includes(t.type) ? `<div class="field"><label for="fee">Fee (${esc(cur)})</label><input id="fee" inputmode="decimal" value="${t.fee ? M.toInput(t.fee, cur) : ''}" placeholder="0.00"></div>` : `<div class="field"><label for="country">Country</label><select id="country">${Object.entries(COUNTRIES).map(([k, l]) => opt(k, l, t.country || a?.country)).join('')}</select></div>`}</div>
    ${['expense', 'income', 'refund', 'company'].includes(t.type) ? `<div class="field"><label for="merch">${t.type === 'income' ? 'From (payer)' : 'Merchant / payee'}</label><input id="merch" value="${esc(t.merchant || '')}" autocomplete="off"></div>` : ''}
    ${t.type === 'company' ? `<div class="field"><label for="proj">Project</label><input id="proj" value="${esc(t.project || '')}" autocomplete="off"></div>` : ''}
    <div class="grid2"><div class="field"><label for="member">Family member</label><input id="member" value="${esc(t.member || '')}" autocomplete="off" placeholder="optional"></div><div class="field"><label for="ref">Reference</label><input id="ref" value="${esc(t.reference || '')}" autocomplete="off" placeholder="optional"></div></div>
    <div class="field"><label for="notes">Notes</label><input id="notes" value="${esc(t.notes || '')}" autocomplete="off"></div>
    ${(() => { const o = Object.entries(V.records('life')).filter(([, r]) => LINK_LABEL(r)); return o.length ? `<div class="field"><label for="link">Linked to (optional)</label><select id="link"><option value="">—</option>${o.map(([id, r]) => `<option value="${esc(id)}" ${t.link === id ? 'selected' : ''}>${esc(LINK_LABEL(r))}</option>`).join('')}</select><span class="hint">Shows this payment in that bill, vehicle or property's history. It is still counted once.</span></div>` : ''; })()}
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="save">${p.id ? 'Save changes' : 'Save'}</button>${p.id ? '<button class="btn wide danger" id="del">Delete</button>' : ''}</div>`;
  };
  B.tx = (root, p = {}) => {
    const $ = (s) => root.querySelector(s); const D = load();
    $('[data-back]').addEventListener('click', () => ctx.back());
    const readDraft = () => {
      const d = F.draft; d.account = $('#acc').value; if ($('#to')) d.toAccount = $('#to').value;
      const a = D.acc[d.account]; const cur = a?.currency || 'AED';
      const v = M.toMinor($('#amt').value, cur); d.amount = Number.isNaN(v) ? undefined : v; d.date = $('#date').value; if ($('#cat')) d.category = $('#cat').value; return d;
    };
    $('#types').addEventListener('click', (e) => { const c = e.target.closest('[data-t]'); if (!c) return; const d = readDraft(); d.type = c.dataset.t; d._keep = true; F.draft = d; show('tx', p.id ? p : {}); });
    const upd = () => {
      const a = D.acc[$('#acc').value], b = D.acc[$('#to')?.value];
      $('#curlbl').textContent = a?.currency || 'AED';
      $('#newfrom-f').hidden = $('#acc').value !== '__new'; if ($('#newto-f')) $('#newto-f').hidden = $('#to').value !== '__new';
      const cross = a && b && a.currency !== b.currency; $('#toamt-f').hidden = !cross;
      if (cross) {
        $('#toamt-f label').textContent = `Amount received (${b.currency})`;
        const x = M.toMinor($('#amt').value, a.currency), y = M.toMinor($('#toamt').value, b.currency);
        const mkt = M.convert(100, a.currency, b.currency, F.rates || {});
        $('#ratehint').textContent = `${x > 0 && y > 0 ? `Your rate: 1 ${a.currency} = ${(y / x * 10 ** (M.dp(a.currency) - M.dp(b.currency))).toFixed(4)} ${b.currency}. ` : ''}${mkt ? `Market today: ${(mkt / 100).toFixed(4)}.` : ''}`;
      }
      if ($('#prin') && a && b && b.type === 'loan') {
        const sp = L.nextSplit(b, -L.balances(D.acc, D.tx)[b.id] || -(D.bal[$('#to').value] || 0));
        if (!$('#amt').value && sp.payment) $('#amt').value = M.toInput(sp.payment, a.currency);
        $('#splithint').textContent = sp.payment ? `Suggested from the loan terms: ${M.fmt(sp.principal, a.currency)} principal + ${M.fmt(sp.interest, a.currency)} interest. Use the figures on your statement if they differ.` : '';
        if (!$('#prin').value && !$('#int').value && sp.payment) { $('#prin').value = M.toInput(sp.principal, a.currency); $('#int').value = M.toInput(sp.interest, a.currency); }
      }
      if (a && $('#country') && !p.id) $('#country').value = a.country || 'AE';
    };
    root.querySelectorAll('select, #amt, #toamt').forEach((el) => el.addEventListener('input', upd)); upd();
    $('#cat')?.addEventListener('change', () => { $('#catNew').hidden = $('#cat').value !== '__add'; if (!$('#catNew').hidden) $('#catNew').focus(); });
    // ---- Scan a bill (Gemini reads it; nothing is saved until you tap Save)
    const msg = (m, bad) => { const e = $('#scMsg'); if (e) { e.textContent = m; e.classList.toggle('err', !!bad); } };
    async function scan(getSrc) {
      try {
        msg('Reading the bill…');
        const key = await AI.apiKey(V); if (!key) return msg('Add your Gemini key first: save it in OneDrive › Apps › MyFyn as "MyFin Gemini API Key", or tap the ✦ button.', true);
        const src = await getSrc(); if (!src) return msg('');
        const cats = Object.values(D.cats).filter((c) => c.kind === 'expense' && !c.hidden).map((c) => c.name);
        const r = await AI.readBill(key, src, cats);
        if (r.currency && D.acc[$('#acc').value]?.currency !== r.currency) {
          const hit = Object.entries(D.acc).find(([, a]) => !a.archived && a.currency === r.currency && ['bank', 'card', 'cash', 'wallet'].includes(a.type));
          if (hit && [...$('#acc').options].some((o) => o.value === hit[0])) $('#acc').value = hit[0];
        }
        const cur = D.acc[$('#acc').value]?.currency || 'AED';
        if (r.amount != null) $('#amt').value = r.currency && r.currency !== cur ? '' : r.amount.toFixed(M.dp(cur));
        if (r.date) $('#date').value = r.date;
        if (r.merchant && $('#merch')) $('#merch').value = r.merchant;
        if (r.category && $('#cat')) { const o = [...$('#cat').options].find((x) => x.textContent.trim().toLowerCase() === r.category.toLowerCase()); if (o) $('#cat').value = o.value; }
        const extra = r.currency && r.currency !== cur && r.amount != null ? `Bill is ${M.fmt(Math.round(r.amount * 10 ** M.dp(r.currency)), r.currency)}` : '';
        if ($('#notes') && (r.notes || extra)) $('#notes').value = [r.notes, extra].filter(Boolean).join(' · ');
        upd();
        msg(extra ? `Read. The bill is in ${r.currency} but no ${r.currency} account is chosen: enter what left the account in ${cur}.` : r.amount == null ? 'Read, but no total was found. Enter the amount.' : 'Filled in from the bill. Check it, then Save.', !!extra || r.amount == null);
      } catch (e) { msg(e.message, true); }
    }
    if ($('#scCam')) {
      for (const [btn, inp] of [['#scCam', '#scCamF'], ['#scUp', '#scUpF']]) {
        $(btn).addEventListener('click', () => $(inp).click());
        $(inp).addEventListener('change', (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) scan(() => AI.fileToPart(f)); });
      }
      const fromClipboard = async () => {
        if (navigator.clipboard?.read) {
          try { for (const item of await navigator.clipboard.read()) { const ty = item.types.find((x) => x.startsWith('image/') || x === 'application/pdf'); if (ty) return AI.fileToPart(new File([await item.getType(ty)], 'pasted', { type: ty })); } } catch {}
        }
        const text = await navigator.clipboard?.readText?.().catch(() => '');
        if (!text?.trim()) throw new Error('Nothing to paste. Copy a bill photo, screenshot or its text first.');
        return { text };
      };
      $('#scPaste').addEventListener('click', () => scan(fromClipboard));
      // Cmd/Ctrl+V anywhere on this screen (outside a text box) works too.
      const onPaste = (e) => {
        if (!root.isConnected) { window.removeEventListener('paste', onPaste); return; }
        if (e.target.closest?.('input, textarea')) return;
        const f = [...(e.clipboardData?.files || [])][0], text = e.clipboardData?.getData('text');
        if (f) { e.preventDefault(); scan(() => AI.fileToPart(f)); } else if (text?.trim()) { e.preventDefault(); scan(async () => ({ text })); }
      };
      window.addEventListener('paste', onPaste);
    }
    bindSeg(root, 'dir', () => {});
    $('#del')?.addEventListener('click', async () => {
      if (!await ask({ title: 'Delete this transaction?', text: 'Balances and reports update straight away. A backup made earlier still has it.', ok: 'Delete', danger: true })) return;
      try { await V.mutate(p.doc, (r) => { delete r[p.id]; }); toast('Deleted'); ctx.back(); } catch (e) { $('#err').textContent = e.message; }
    });
    $('#save').addEventListener('click', async () => {
      const err = (m) => { $('#err').textContent = m; };
      try {
        const type = F.draft.type; let acc = V.records('accounts');
        let from = $('#acc').value, to = $('#to')?.value;
        const mk = async (name, kind, like) => { const n = name.trim(); if (!n) throw new Error('Enter a name.'); const nid = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; const base = acc[like] || {}; await V.mutate('accounts', (r) => { r[nid] = { type: kind, name: n, country: base.country || 'AE', currency: base.currency || 'AED', opening: 0, openingDate: $('#date').value }; }); acc = V.records('accounts'); return nid; };
        if (from === '__new') from = await mk($('#newfrom').value, FLOW[type].newFrom, to);
        if (to === '__new') to = await mk($('#newto').value, FLOW[type].newType, from);
        const a = acc[from], cur = a?.currency || 'AED';
        let amount = M.toMinor($('#amt').value, cur); if (Number.isNaN(amount)) return err(`Enter the amount in ${cur}.`);
        if (type === 'adjustment' && root.querySelector('[data-seg=dir] [aria-pressed=true]')?.dataset.v === 'down') amount = -amount;
        const t = { type, date: $('#date').value, account: from, amount, currency: cur };
        if (to) t.toAccount = to;
        const b = acc[to];
        if (a && b && a.currency !== b.currency) { const y = M.toMinor($('#toamt').value, b.currency); if (Number.isNaN(y)) return err(`Enter the amount received in ${b.currency}.`); t.toAmount = y; }
        if ($('#cat')) t.category = $('#cat').value;
        if (t.category === '__add') {
          const name = $('#catNew').value.trim(), kind = FLOW[type].cat === 'income' ? 'income' : 'expense'; if (!name) return err('Type the new category name.');
          const hit = Object.entries(V.records('categories')).find(([, c]) => c.name.toLowerCase() === name.toLowerCase() && c.kind === kind);
          if (hit) t.category = hit[0]; else { const cid = `c${Date.now().toString(36)}`; await V.mutate('categories', (r) => { r[cid] = { name, kind }; }); t.category = cid; }
        }
        if ($('#fee')) { const f = $('#fee').value ? M.toMinor($('#fee').value, cur) : 0; if (Number.isNaN(f)) return err('Check the fee.'); if (f) t.fee = f; }
        if ($('#prin')) { const pr = M.toMinor($('#prin').value || '0', cur), it = M.toMinor($('#int').value || '0', cur); if (Number.isNaN(pr) || Number.isNaN(it)) return err('Check principal and interest.'); t.principal = pr; t.interest = it; }
        t.country = $('#country')?.value || a?.country;
        for (const [k, s] of [['merchant', '#merch'], ['project', '#proj'], ['member', '#member'], ['reference', '#ref'], ['notes', '#notes'], ['link', '#link']]) { const v = $(s)?.value.trim(); if (v) t[k] = v; }
        if (p.id) { const old = V.records(p.doc)[p.id] || {}; for (const k of ['source', 'unconfirmed', 'gmail', 'confirmed', 'fp', 'bankText', 'given']) if (old[k] != null && t[k] == null) t[k] = old[k]; }
        const bad = L.validate(t, acc); if (bad) return err(bad);
        $('#save').disabled = true;
        await saveTx(t, p.id ? { id: p.id, doc: p.doc } : null);
        F.draft = null; toast(p.id ? 'Saved' : 'Added'); ctx.back();
      } catch (e) { err(e.message); $('#save').disabled = false; }
    });
  };

  /** Saves a transaction into its year's document, with the exchange rates of the day. */
  async function saveTx(t, prev) {
    const codes = [t.currency, V.records('accounts')[t.toAccount]?.currency].filter(Boolean);
    let rates = F.rates; if (L.daysBetween(t.date, M.todayISO()) > 3) rates = await FX.on(t.date) || F.rates;
    t.rates = t.rates ? { ...FX.pick(rates, [...codes, ...Object.keys(t.rates)]), ...t.rates } : FX.pick(rates, codes); t.source = t.source || 'manual';
    const doc = `tx-${t.date.slice(0, 4)}`;
    const id = prev?.id || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    t._c = prev ? (V.records(prev.doc)[prev.id]?._c || new Date().toISOString()) : new Date().toISOString();
    if (prev && prev.doc !== doc) await V.mutate(prev.doc, (r) => { delete r[prev.id]; });
    await V.mutate(doc, (r) => { r[id] = t; });
    return id;
  }

  /** Saves or deletes many transactions with one upload per year document. ops: [{ t, prev } | { remove: { id, doc } }]. */
  async function saveTxBatch(ops) {
    const byDoc = {}, out = [], push = (doc, id, t) => (byDoc[doc] ||= []).push([id, t]);
    for (const op of ops) {
      if (op.remove) { push(op.remove.doc, op.remove.id, null); out.push(op.remove); continue; }
      const { t, prev } = op;
      const codes = [t.currency, V.records('accounts')[t.toAccount]?.currency].filter(Boolean);
      let rates = F.rates; if (L.daysBetween(t.date, M.todayISO()) > 3) rates = await FX.on(t.date) || F.rates;
      t.rates = t.rates ? { ...FX.pick(rates, [...codes, ...Object.keys(t.rates)]), ...t.rates } : FX.pick(rates, codes); t.source = t.source || 'manual';
      const doc = `tx-${t.date.slice(0, 4)}`, id = prev?.id || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      t._c = prev ? (V.records(prev.doc)[prev.id]?._c || new Date().toISOString()) : new Date().toISOString();
      if (prev && prev.doc !== doc) push(prev.doc, prev.id, null);
      push(doc, id, t); out.push({ id, doc });
    }
    for (const [doc, list] of Object.entries(byDoc)) await V.mutate(doc, (r) => { for (const [id, t] of list) { if (t) r[id] = t; else delete r[id]; } });
    return out;
  }

  // ---- activity
  S.activity = async () => {
    await ready(); const D = load(), cn = catName(D);
    const q = F.q.trim().toLowerCase();
    const list = D.tx.filter((t) => M.monthKey(t.date) === F.month && (!F.type || t.type === F.type) && (F.country === 'all' || txCountry(D, t) === F.country) && (!q || [t.merchant, t.notes, t.project, t.member, t.reference, cn(t.category), D.acc[t.account]?.name, D.acc[t.toAccount]?.name, M.toInput(t.amount, t.currency)].some((x) => x && String(x).toLowerCase().includes(q))));
    const sm = L.summarise(list, { reporting: D.rep, latest: D.rates, catName: cn });
    const days = {}; for (const t of list) (days[t.date] ||= []).push(t);
    return `<h1>Activity</h1>
    <div class="monthbar"><button class="icon-btn" id="prev" aria-label="Previous month">‹</button><b>${esc(M.monthLabel(F.month, { month: 'long', year: 'numeric' }))}</b><button class="icon-btn" id="next" aria-label="Next month">›</button></div>
    <div class="field"><input id="q" type="search" placeholder="Search merchant, notes, category, amount" value="${esc(F.q)}" aria-label="Search"></div>
    <div class="chips" id="tf"><button class="chip" aria-pressed="${!F.type}" data-t="">All</button>${['expense', 'income', 'transfer', 'card-payment', 'loan-payment', 'company'].map((k) => `<button class="chip" aria-pressed="${F.type === k}" data-t="${k}">${esc(L.TX_TYPES[k].label.replace(' (to claim)', ''))}</button>`).join('')}</div>
    <div class="tiles"><div class="tile"><small>In</small><b class="ok">${money(sm.income, D.rep)}</b></div><div class="tile"><small>Out</small><b>${money(sm.expense, D.rep)}</b></div></div>
    ${Object.keys(days).length ? Object.entries(days).map(([d, ts]) => `<h2 class="gh"><span>${esc(dayLabel(d))}</span></h2><div class="card list">${ts.map((t) => txLine(D, t)).join('')}</div>`).join('') : `<p class="small" style="text-align:center;margin-top:30px">Nothing ${q || F.type ? 'matches' : 'recorded'} in ${esc(M.monthLabel(F.month, { month: 'long' }))}.</p>`}`;
  };
  B.activity = (root) => {
    const mv = (d) => { let [y, m] = F.month.split('-').map(Number); m += d; if (m === 0) { m = 12; y--; } if (m === 13) { m = 1; y++; } F.month = `${y}-${String(m).padStart(2, '0')}`; show('activity'); };
    root.querySelector('#prev').addEventListener('click', () => mv(-1)); root.querySelector('#next').addEventListener('click', () => mv(1));
    root.querySelector('#tf').addEventListener('click', (e) => { const c = e.target.closest('[data-t]'); if (c) { F.type = c.dataset.t; show('activity'); } });
    let qt; root.querySelector('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(async () => { if (!e.target.isConnected) return; F.q = e.target.value; await show('activity', {}, { push: false }); const q = document.querySelector('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 350); });
    bindTxRows(root);
  };

  // ---- plan: budgets and goals
  S.plan = async () => {
    await ready(); const D = load(), month = M.todayISO().slice(0, 7);
    const bu = L.budgetUse(V.records('budgets'), D.tx, month, { latest: D.rates, catName: catName(D) });
    const goals = Object.entries(V.records('goals'));
    return `<p class="crumb"><button class="link" data-back>‹ More</button></p><h1>Budgets & goals</h1>
    <h2 class="gh"><span>Budgets · ${esc(M.monthLabel(month, { month: 'long' }))}</span><button class="link" id="addb">+ Add</button></h2>
    <div class="card">${bu.length ? bu.map((b) => `<button class="bud" data-b="${esc(b.id)}"><div class="r"><b>${esc(b.budget.category ? catName(D)(b.budget.category) : 'All spending')}${b.budget.country ? ` · ${esc(COUNTRIES[b.budget.country])}` : ''}</b><span class="${b.pct > 1 ? 'bad' : 'small'}">${money(b.spent, b.budget.currency)} / ${money(b.budget.amount, b.budget.currency)}</span></div><span class="track"><i style="width:${Math.min(100, b.pct * 100)}%;background:${b.pct > 1 ? 'var(--red)' : b.pct > 0.85 ? 'var(--gold)' : 'var(--emerald)'}"></i></span><span class="s">${b.left >= 0 ? `${esc(M.fmt(b.left, b.budget.currency))} left` : `${esc(M.fmt(-b.left, b.budget.currency))} over`}</span></button>`).join('') : '<p class="small">No budgets yet. Set a monthly limit per category, country or overall.</p>'}</div>
    <h2 class="gh"><span>Savings goals</span><button class="link" id="addg">+ Add</button></h2>
    <div class="card">${goals.length ? goals.map(([id, g]) => { const pr = L.goalProgress(g, D.acc, D.bal, D.rates); const monthsLeft = g.date ? Math.max(1, Math.round(L.daysBetween(M.todayISO(), g.date) / 30.4)) : null; return `<button class="bud" data-g="${esc(id)}"><div class="r"><b>${esc(g.name)}</b><span class="small">${money(pr.saved, g.currency)} / ${money(g.target, g.currency)}</span></div><span class="track"><i style="width:${pr.pct * 100}%;background:var(--gold)"></i></span><span class="s">${pr.left ? `${esc(M.fmt(pr.left, g.currency))} to go${monthsLeft ? ` · ${esc(M.fmt(Math.ceil(pr.left / monthsLeft), g.currency))} a month to reach it by ${esc(g.date)}` : ''}` : 'Reached'}</span></button>`; }).join('') : '<p class="small">Goals track the real balance of the accounts you link to them, so money is never counted twice.</p>'}</div>`;
  };
  B.plan = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    root.querySelector('#addb').addEventListener('click', () => budgetSheet());
    root.querySelector('#addg').addEventListener('click', () => goalSheet());
    root.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => budgetSheet(b.dataset.b)));
    root.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => goalSheet(b.dataset.g)));
  };
  function budgetSheet(id) {
    const D = load(), b = id ? V.records('budgets')[id] : { currency: D.rep };
    openSheet(`<h2>${id ? 'Edit' : 'New'} budget</h2>
      <div class="field"><label for="bc">Category</label><select id="bc">${opt('', 'All spending', b.category)}${Object.entries(D.cats).filter(([, c]) => c.kind === 'expense').sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([k, c]) => opt(k, c.name, b.category)).join('')}</select></div>
      <div class="grid2"><div class="field"><label for="bcur">Currency</label><select id="bcur">${M.CURRENCY_CODES.map((c) => opt(c, c, b.currency)).join('')}</select></div><div class="field"><label for="ba">Monthly limit</label><input id="ba" inputmode="decimal" value="${b.amount ? M.toInput(b.amount, b.currency) : ''}"></div></div>
      <div class="field"><label for="bco">Country</label><select id="bco">${opt('', 'Both', b.country)}${opt('AE', 'UAE', b.country)}${opt('IN', 'India', b.country)}</select></div>
      <p class="err" id="berr"></p><div class="btn-row"><button class="btn primary wide" id="ok">Save</button>${id ? '<button class="btn wide danger" id="rm">Delete</button>' : ''}<button class="btn wide" id="x">Cancel</button></div>`, (s) => {
      s.querySelector('#x').addEventListener('click', closeSheet);
      s.querySelector('#rm')?.addEventListener('click', async () => { await V.mutate('budgets', (r) => { delete r[id]; }); closeSheet(); show('plan'); });
      s.querySelector('#ok').addEventListener('click', async () => {
        const cur = s.querySelector('#bcur').value, amt = M.toMinor(s.querySelector('#ba').value, cur);
        if (!(amt > 0)) { s.querySelector('#berr').textContent = 'Enter a monthly limit.'; return; }
        const nid = id || `b${Date.now().toString(36)}`;
        try { await V.mutate('budgets', (r) => { r[nid] = { category: s.querySelector('#bc').value || null, currency: cur, amount: amt, country: s.querySelector('#bco').value || null }; }); closeSheet(); show('plan'); } catch (e) { s.querySelector('#berr').textContent = e.message; }
      });
    });
  }
  function goalSheet(id) {
    const D = load(), g = id ? V.records('goals')[id] : { currency: D.rep, accounts: [] };
    openSheet(`<h2>${id ? 'Edit' : 'New'} goal</h2>
      <div class="field"><label for="gn">Name</label><input id="gn" value="${esc(g.name || '')}" placeholder="e.g. Emergency fund"></div>
      <div class="grid2"><div class="field"><label for="gc">Currency</label><select id="gc">${M.CURRENCY_CODES.map((c) => opt(c, c, g.currency)).join('')}</select></div><div class="field"><label for="gt">Target</label><input id="gt" inputmode="decimal" value="${g.target ? M.toInput(g.target, g.currency) : ''}"></div></div>
      <div class="field"><label for="gd">Target date</label><input id="gd" type="date" value="${esc(g.date || '')}"></div>
      <div class="field"><label>Counts the balance of</label>${Object.entries(D.acc).filter(([, a]) => !a.archived && !L.isLiability(a)).map(([k, a]) => `<label class="check" style="margin:6px 0"><input type="checkbox" value="${esc(k)}" ${g.accounts?.includes(k) ? 'checked' : ''}> <span>${esc(a.name)} · ${esc(a.currency)}</span></label>`).join('') || '<p class="small">Add a savings account first.</p>'}</div>
      <p class="err" id="gerr"></p><div class="btn-row"><button class="btn primary wide" id="ok">Save</button>${id ? '<button class="btn wide danger" id="rm">Delete</button>' : ''}<button class="btn wide" id="x">Cancel</button></div>`, (s) => {
      s.querySelector('#x').addEventListener('click', closeSheet);
      s.querySelector('#rm')?.addEventListener('click', async () => { await V.mutate('goals', (r) => { delete r[id]; }); closeSheet(); show('plan'); });
      s.querySelector('#ok').addEventListener('click', async () => {
        const cur = s.querySelector('#gc').value, tg = M.toMinor(s.querySelector('#gt').value, cur), name = s.querySelector('#gn').value.trim();
        if (!name || !(tg > 0)) { s.querySelector('#gerr').textContent = 'Give the goal a name and a target.'; return; }
        const nid = id || `g${Date.now().toString(36)}`;
        try { await V.mutate('goals', (r) => { r[nid] = { name, currency: cur, target: tg, date: s.querySelector('#gd').value || null, accounts: [...s.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.value) }; }); closeSheet(); show('plan'); } catch (e) { s.querySelector('#gerr').textContent = e.message; }
      });
    });
  }

  // ---- reports
  S.reports = async () => {
    await ready(); const D = load(), cn = catName(D), end = M.todayISO().slice(0, 7);
    const n = F.period, filt = (t) => F.country === 'all' || txCountry(D, t) === F.country;
    const rows = L.monthly(D.tx, Math.max(n, 6), end, { reporting: D.rep, latest: D.rates, catName: cn, filter: filt });
    const inPeriod = rows.slice(-n), keys = new Set(inPeriod.map((r) => r.month));
    const sm = L.summarise(D.tx, { reporting: D.rep, latest: D.rates, catName: cn, filter: (t) => keys.has(M.monthKey(t.date)) && filt(t) });
    const cats = Object.entries(sm.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const byCountry = ['AE', 'IN', 'OT'].map((c) => [COUNTRIES[c], L.summarise(D.tx, { reporting: D.rep, latest: D.rates, filter: (t) => keys.has(M.monthKey(t.date)) && txCountry(D, t) === c }).expense]).filter(([, v]) => v > 0);
    const byMember = {}; for (const t of D.tx) if (keys.has(M.monthKey(t.date)) && t.member && filt(t)) { const s1 = L.summarise([t], { reporting: D.rep, latest: D.rates }); byMember[t.member] = (byMember[t.member] || 0) + s1.expense; }
    const saveRate = sm.income ? Math.round((sm.net / sm.income) * 100) : null;
    return `<p class="crumb"><button class="link" data-back>‹ More</button></p><h1>Reports</h1>
    ${seg('period', [[1, 'This month'], [3, '3 months'], [12, '12 months']], n)}
    <div style="height:10px"></div>${seg('country', [['all', 'All'], ['AE', 'UAE'], ['IN', 'India']], F.country)}
    <div class="tiles" style="margin-top:12px"><div class="tile"><small>Income</small><b class="ok">${money(sm.income, D.rep, { short: true })}</b></div><div class="tile"><small>Spending</small><b>${money(sm.expense, D.rep, { short: true })}</b></div>
    <div class="tile"><small>Saved</small><b>${money(sm.net, D.rep, { short: true })}</b>${saveRate != null ? `<span class="s">${saveRate}% of income</span>` : ''}</div></div>
    <h2>Month by month</h2><div class="card">${barChart(rows, D.rep)}</div>
    <h2>Where it went</h2><div class="card">${cats.length ? hbars(cats.slice(0, 12), D.rep) : '<p class="small">No spending in this period.</p>'}</div>
    ${byCountry.length > 1 ? `<h2>By country</h2><div class="card">${hbars(byCountry, D.rep, 'linear-gradient(90deg, rgba(255,228,212,.35), #FFE4D4)')}</div>` : ''}
    ${Object.keys(byMember).length ? `<h2>By family member</h2><div class="card">${hbars(Object.entries(byMember).sort((a, b) => b[1] - a[1]), D.rep, 'linear-gradient(90deg, rgba(255,228,212,.35), #FFE4D4)')}</div>` : ''}
    <h2>Export</h2><div class="card"><p class="small">A CSV of every transaction in this period. It is <b>not encrypted</b> once saved, so keep it somewhere private.</p><div class="btn-row"><button class="btn wide" id="csv">Export CSV</button></div></div>`;
  };
  B.reports = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    bindSeg(root, 'period', (v) => { F.period = +v; show('reports'); });
    bindSeg(root, 'country', (v) => { F.country = v; show('reports'); });
    root.querySelector('#csv').addEventListener('click', async () => {
      if (!await ask({ title: 'Export unencrypted CSV?', text: 'The file will contain your transactions in plain text. Only save it somewhere private.', ok: 'Export' })) return;
      const D = load(), cn = catName(D), end = M.todayISO().slice(0, 7), keys = new Set(L.monthly([], F.period, end, { reporting: D.rep, latest: D.rates }).map((r) => r.month));
      const q = (s) => { let v = String(s ?? ''); if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
      const lines = [['Date', 'Type', 'Amount', 'Currency', 'Account', 'To account', 'Received', 'Category', 'Merchant', 'Country', 'Member', 'Reference', 'Notes'].join(',')];
      for (const t of D.tx.filter((x) => keys.has(M.monthKey(x.date))).reverse()) lines.push([t.date, L.TX_TYPES[t.type]?.label, M.toInput(t.amount, t.currency), t.currency, D.acc[t.account]?.name, D.acc[t.toAccount]?.name, t.toAmount != null ? M.toInput(t.toAmount, D.acc[t.toAccount]?.currency) : '', cn(t.category || ''), t.merchant, t.country, t.member, t.reference, t.notes].map(q).join(','));
      const blob = new Blob([lines.join('\n')], { type: 'text/csv' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `MyFin ${end}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      V.log('export', `Exported ${lines.length - 1} transactions as CSV`);
    });
  };

  // ---- more
  S.more = async () => {
    const ico = (k) => ICON[{ security: 'shield', health: 'shield', settings: 'user', family: 'user', reports: 'spark', services: 'cloud' }[k] || 'history'];
    const grp = (title, items) => `<h2>${title}</h2><div class="card list">${items.map(([k, t, d]) => `<button class="row" data-go="${k}"><span class="ic">${ico(k)}</span><span><b>${esc(t)}</b><span class="s">${esc(d)}</span></span><span class="end">${ICON.chev}</span></button>`).join('')}</div>`;
    return `<h1>More</h1>
    ${grp('Life', [['bills', 'Bills, taxes & subscriptions', 'Due dates, renewals, what you pay every month'], ['props', 'Property', 'Homes, rent, deposits, construction'], ['vehicles', 'Vehicles', 'Fuel, running costs, renewals'], ['edu', 'Education', 'Children, schools, fees'], ['claims', 'Company claims', 'Expenses to be reimbursed'], ['zakat', 'Zakat', 'Calculate, pay and keep a record'], ['family', 'Family companion', 'Expenses recorded by family on their phone']])}
    ${grp('Money', [['plan', 'Budgets & goals', 'Monthly limits and savings targets'], ['reports', 'Reports', 'Income, spending, categories, countries, export'], ['import', 'Import statement', 'Bank or card CSV, with duplicate check and reconciliation'], ['inbox', 'Financial inbox', 'Bills and receipts found in Gmail'], ['categories', 'Categories', 'Add, rename or hide categories']])}
    ${grp('App', [['services', 'Connected services', 'What is connected, what it can see, what it costs'], ['calendar', 'Calendar reminders', 'Due dates in your phone\'s Calendar'], ['health', 'Security & cost check', 'What to review, what MyFin costs'], ['security', 'Security', 'Lock, PIN, recovery key, backups'], ['settings', 'Settings', 'Currencies, number format, theme']])}`;
  };
  B.more = (root) => root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

  S.categories = async () => {
    await ready(); const D = load();
    const used = new Set(D.tx.map((t) => t.category));
    const list = (kind) => Object.entries(D.cats).filter(([, c]) => c.kind === kind).sort((a, b) => a[1].name.localeCompare(b[1].name));
    return `<p class="crumb"><button class="link" data-back>‹ More</button></p><h1>Categories</h1>
    ${['expense', 'income'].map((k) => `<h2 class="gh"><span>${k === 'expense' ? 'Spending' : 'Income'}</span><button class="link" data-add="${k}">+ Add</button></h2><div class="card list">${list(k).map(([id, c]) => `<button class="row" data-cat="${esc(id)}"><span class="ic">${c.hidden ? '–' : '•'}</span><span><b>${esc(c.name)}</b><span class="s">${c.hidden ? 'Hidden' : used.has(id) ? 'In use' : ''}</span></span><span class="end">${ICON.chev}</span></button>`).join('')}</div>`).join('')}`;
  };
  B.categories = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    const sheet = (id, kind) => {
      const c = id ? V.records('categories')[id] : { kind, name: '' };
      openSheet(`<h2>${id ? 'Edit' : 'New'} category</h2><div class="field"><label for="cn">Name</label><input id="cn" value="${esc(c.name)}"></div>
        ${id ? `<label class="check"><input type="checkbox" id="ch" ${c.hidden ? 'checked' : ''}> <span>Hide from lists (history keeps it)</span></label>` : ''}
        <p class="err" id="cerr"></p><div class="btn-row"><button class="btn primary wide" id="ok">Save</button><button class="btn wide" id="x">Cancel</button></div>`, (s) => {
        s.querySelector('#x').addEventListener('click', closeSheet);
        s.querySelector('#ok').addEventListener('click', async () => {
          const name = s.querySelector('#cn').value.trim(); if (!name) { s.querySelector('#cerr').textContent = 'Enter a name.'; return; }
          const nid = id || `c${Date.now().toString(36)}`;
          await V.mutate('categories', (r) => { r[nid] = { ...c, name, hidden: !!s.querySelector('#ch')?.checked }; }); closeSheet(); show('categories');
        });
      });
    };
    root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => sheet(b.dataset.cat)));
    root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => sheet(null, b.dataset.add)));
  };

  return { screens: S, binds: B, refreshRates: () => { F.rates = null; }, api: { saveTx, saveTxBatch, load, ready, catName, setLifeBlock: (f) => { lifeBlock = f; }, setDueBlock: (f) => { dueBlock = f; }, setNotify: (f) => { notifySrc = f; }, notifications: () => { try { const D = load(); return notifySrc ? notifySrc(D, catName) : []; } catch { return []; } } } };
}
