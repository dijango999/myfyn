// Month-end statement by email (0.10.0). MyFin's data is encrypted and only opens on your devices, so no server can
// send this at midnight. Instead, the first time MyFin opens in a new month (with Gmail connected), it builds last
// month's statement on the device and emails it to your own Gmail address. It is sent once per month.
import * as L from './ledger.js';
import * as M from './money.js';
import * as G from './gmail.js';

const COUNTRIES = { AE: 'UAE', IN: 'India' };
export const lastMonth = (d = M.todayISO()) => { let [y, m] = d.slice(0, 7).split('-').map(Number); if (--m === 0) { m = 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The statement as { subject, html } for month (YYYY-MM). Pure apart from reading the vault. */
export function build(V, fin, month) {
  const D = fin.load(), cn = fin.catName(D), rep = D.rep, f = (v, c = rep) => M.fmt(Math.round(v), c);
  const inMonth = (t) => M.monthKey(t.date) === month;
  const sm = L.summarise(D.tx, { reporting: rep, latest: D.rates, catName: cn, filter: inMonth });
  const nw = L.netWorth(D.acc, D.bal, rep, D.rates);
  const lk = V.records('links') || {};
  const conv = (v, c) => (v == null ? null : M.convert(M.toMinor(Number(v).toFixed(M.dp(c)), c), c, rep, D.rates));
  const gold = lk.gold?.value ? (() => { const c = lk.gold.value[rep] != null ? rep : Object.keys(lk.gold.value)[0]; return c ? conv(lk.gold.value[c], c) : null; })() : null;
  const reno = lk.reno ? conv(lk.reno.remaining, lk.reno.cur || 'INR') : null;
  const have = nw.cash + nw.savings + nw.owed + (gold || 0), owe = nw.cards + nw.loans + (reno || 0), left = owe - have;
  const label = M.monthLabel(month, { month: 'long' });
  const cats = Object.entries(sm.byCat).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const accts = Object.entries(D.acc).filter(([, a]) => !a.archived).sort((x, y) => (x[1].country || '').localeCompare(y[1].country || '') || x[1].name.localeCompare(y[1].name));
  const owedOf = (id, a) => (L.isLiability(a) ? -(D.bal[id] || 0) : D.bal[id] || 0);
  const tx = D.tx.filter(inMonth).sort((a, b) => (a.date < b.date ? -1 : 1));
  const row = (a, b, c = '') => `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">${a}</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;${c}">${b}</td></tr>`;
  const table = (rows) => `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows.join('')}</table>`;
  const H = (t) => `<h2 style="font-size:16px;margin:24px 0 8px;color:#0F1D33">${h(t)}</h2>`;
  const txRows = tx.slice(0, 150).map((t) => `<tr><td style="padding:4px 8px;border-bottom:1px solid #f2f2f2;white-space:nowrap">${h(t.date.slice(5))}</td><td style="padding:4px 8px;border-bottom:1px solid #f2f2f2">${h(t.merchant || cn(t.category) || L.TX_TYPES[t.type]?.label || '')}<br><span style="color:#888;font-size:12px">${h(D.acc[t.account]?.name || '')}</span></td><td style="padding:4px 8px;border-bottom:1px solid #f2f2f2;text-align:right;white-space:nowrap;${t.type === 'income' ? 'color:#0a7a4f' : ''}">${t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''}${h(M.fmt(t.amount, t.currency))}</td></tr>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#222">
<div style="max-width:640px;margin:0 auto;padding:20px">
<div style="background:#0F1D33;color:#fff;border-radius:16px;padding:20px 22px"><div style="font-size:13px;opacity:.75">MyFin · monthly statement</div><div style="font-size:24px;font-weight:700;margin-top:4px">${h(label)}</div>
<div style="margin-top:14px;font-size:14px">${left > 0 ? `Debt left after using everything you have: <b style="font-size:20px;color:#FFB27A">${h(f(left))}</b>` : `Left over after clearing all debt: <b style="font-size:20px;color:#7BE3B5">${h(f(-left))}</b>`}</div></div>
<div style="background:#fff;border-radius:16px;padding:6px 16px 16px;margin-top:14px">
${H('This month')}${table([row('Money in', h(f(sm.income)), 'color:#0a7a4f'), row('Money out', h(f(sm.expense))), row('<b>Difference</b>', `<b>${h(f(sm.net))}</b>`)])}
${cats.length ? `${H('Where the money went')}${table(cats.map(([n, v]) => row(h(n), h(f(v)))))}` : ''}
${H('Debt check (today)')}${table([row('Bank, cash & savings', h(f(nw.cash + nw.savings))), ...(nw.owed ? [row('Owed to you', h(f(nw.owed)))] : []), row('Gold (My Gold)', gold == null ? 'not linked' : h(f(gold))), row('Credit cards', h(f(nw.cards)), 'color:#b3261e'), row('Loans & money you owe', h(f(nw.loans)), 'color:#b3261e'), row('Renovation still to pay', reno == null ? 'not linked' : h(f(reno)), 'color:#b3261e')])}
${accts.length ? `${H('Accounts (today)')}${table(accts.map(([id, a]) => row(`${h(a.name)} <span style="color:#888;font-size:12px">${h([COUNTRIES[a.country], L.ACCOUNT_TYPES[a.type]?.label].filter(Boolean).join(' · '))}</span>`, h(M.fmt(owedOf(id, a), a.currency)), L.isLiability(a) ? 'color:#b3261e' : '')))}` : ''}
${tx.length ? `${H(`Transactions (${tx.length})`)}<table style="width:100%;border-collapse:collapse;font-size:13px">${txRows}</table>${tx.length > 150 ? `<p style="color:#888;font-size:12px">First 150 shown. Open MyFin for the rest.</p>` : ''}` : '<p style="color:#888">No transactions recorded this month.</p>'}
</div><p style="color:#999;font-size:12px;text-align:center;margin-top:14px">Sent by MyFin from your own device to your own Gmail, once a month. Amounts in ${h(rep)} at today's rates unless shown otherwise. Turn this off in MyFin › Settings.</p></div></body></html>`;
  return { subject: `MyFin statement · ${label}`, html };
}

/** Sends last month's statement once (or the given month when forced). Returns the address it went to, or null. */
export async function maybeSend(V, fin, { force = false, month = lastMonth() } = {}) {
  const st = V.settings();
  if (!force && (st.monthMail === false || st.monthMailDone === month || !G.connected())) return null;
  if (!force && M.todayISO().slice(0, 7) === month) return null;
  await fin.ready();
  if (!force && !fin.load().tx.some((t) => M.monthKey(t.date) === month)) return null;   // nothing to report yet
  const { subject, html } = build(V, fin, month);
  const to = await G.sendToSelf(subject, html);
  await V.setSetting('monthMailDone', month);
  return to;
}
