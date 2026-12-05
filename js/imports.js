// Phase 4: bank statement import (CSV or pasted text), reconciliation, and the financial inbox (Gmail suggestions).
// Nothing is saved until the person reviews the rows and taps Import. Every imported row remembers a fingerprint
// so importing the same statement twice never doubles anything.
import * as L from './ledger.js';
import * as M from './money.js';
import * as P from './parse.js';
import * as G from './gmail.js';
import { makeKit, uid, today, when, tone } from './lifekit.js';
import * as ST from './statement.js';
import * as AI from './ai.js';

const FAMILY = { groceries: 'Groceries', dining: 'Restaurants', utilities: 'Utilities', telecom: 'Internet & mobile', subscriptions: 'Subscriptions', insurance: 'Insurance', education: 'Education', salary: 'Salary', health: 'Medical', shopping: 'Shopping', transport: 'Travel' };
const BILL_CAT = { electricity: 'electricity', telecom: 'telecom', subscription: 'subscription', insurance: 'insurance', education: 'education', other: 'other' };

export function install(ctx, fin, life) {
  const { V, show, openSheet, closeSheet, toast, esc, ICON, ask } = ctx;
  const { form } = makeKit({ openSheet, closeSheet, esc });
  const S = {}, B = {}, U = { text: '', acct: '', map: null, header: 0, mf: false, rows: null, res: null, gm: null, gmErr: '', src: '' };
  const crumb = (t) => `<p class="crumb"><button class="link" data-back>‹ ${esc(t)}</button></p>`;
  const nm = (D, id) => D.acc[id]?.name || '?';
  const fmtN = (n, cur) => M.fmt(Math.round(Math.abs(n) * 10 ** M.dp(cur)), cur);
  const importable = (D) => Object.entries(D.acc).filter(([, a]) => !a.archived && ['bank', 'cash', 'wallet', 'savings', 'card'].includes(a.type));
  const catByName = (D, kind) => Object.entries(D.cats).filter(([, c]) => c.kind === kind && !c.hidden);
  const idOfName = (D, kind, name) => catByName(D, kind).find(([, c]) => c.name === name)?.[0] || '';

  // ---- Gmail receipts and card alerts become expenses straight away, marked "from Gmail, not yet confirmed".
  // A bank or card statement imported later confirms them (same amount within 3 days) instead of adding them twice.
  const GMAIL_CAT = { electricity: 'Utilities', water: 'Utilities', telecom: 'Internet & mobile', broadband: 'Internet & mobile', subscription: 'Subscriptions', insurance: 'Insurance', education: 'Education' };
  const gmailAccount = (D, cur) => {
    const pick = V.settings().gmailAccounts?.[cur]; if (pick && D.acc[pick] && !D.acc[pick].archived) return pick;
    const ok = Object.entries(D.acc).filter(([, a]) => !a.archived && a.currency === cur);
    return (ok.find(([, a]) => a.type === 'card') || ok.find(([, a]) => a.type === 'bank') || ok.find(([, a]) => ['cash', 'wallet'].includes(a.type)) || [])[0] || null;
  };
  const sameSpend = (D, cur, minor, date) => D.tx.find((t) => t.type !== 'income' && t.currency === cur && Math.abs(t.amount - minor) <= 1 && Math.abs(L.daysBetween(t.date, date)) <= 3);
  G.setRecorder(async () => {
    if (V.settings().gmailAutoRecord === false) return 0;
    await fin.ready(); const D = fin.load(), hist = history(D), inbox = V.records('inbox'); let n = 0;
    const done = {};
    for (const [id, x] of Object.entries(inbox)) {
      if (x.status !== 'new' || x.kind !== 'receipt' || x.amount == null || !x.cur) continue;
      const date = x.date || M.todayISO(), minor = Math.round(x.amount * 10 ** M.dp(x.cur));
      const dup = sameSpend(D, x.cur, minor, date);
      if (dup) { done[id] = { ...x, status: 'done', tx: dup.id, matched: true }; continue; }
      const acct = gmailAccount(D, x.cur); if (!acct) continue;           // no account in that currency: leave it as a suggestion
      const cat = hist.get(P.norm(x.merchant || '')) || idOfName(D, 'expense', GMAIL_CAT[x.cat] || '') || idOfName(D, 'expense', 'Miscellaneous');
      const t = { type: 'expense', date, account: acct, amount: minor, currency: x.cur, category: cat, merchant: x.merchant || 'Gmail', notes: (x.subject || '').slice(0, 80), country: D.acc[acct].country, source: 'gmail', unconfirmed: true, gmail: id };
      const tid = await fin.saveTx(t); D.tx.push({ ...t, id: tid });
      done[id] = { ...x, status: 'done', tx: tid, auto: true }; n++;
    }
    if (Object.keys(done).length) await V.mutate('inbox', (r) => { Object.assign(r, done); });
    return n;
  });

  // ------------------------------------------------------------------ statement import
  const history = (D) => { const m = new Map(); for (const t of D.tx) if (t.merchant && t.category && t.source !== 'import-x') { const k = P.norm(t.merchant); if (k && !m.has(k)) m.set(k, t.category); } return m; };
  function build(D) {
    const acc = D.acc[U.acct], cur = acc.currency, card = L.isLiability(acc);
    const csv = P.parseCSV(U.text); if (csv.length < 2) throw new Error('I could not find any rows. Paste the statement or choose a CSV file.');
    const header = U.header ?? P.findHeader(csv), map = U.map || P.guessMapping(csv[header]);
    if (map.date == null || (map.amount == null && map.debit == null && map.credit == null)) throw new Error('I could not tell which columns hold the date and the amount. Pick them below.');
    const { entries, skipped } = P.toEntries(csv, map, { header, monthFirst: U.mf });
    const exist = D.tx.filter((t) => t.account === U.acct || t.toAccount === U.acct).map((t) => {
      const p = L.postings(t).postings.find((x) => x.account === U.acct); const a = p ? p.amount / 10 ** M.dp(cur) * (card ? -1 : 1) : 0;
      return { date: t.date, amount: a, desc: t.merchant || '', fp: t.fp };
    });
    const list = P.markDuplicates(entries, exist), hist = history(D);
    // Expenses recorded from Gmail and not yet confirmed: a statement row with the same amount within 3 days confirms one.
    const gm = D.tx.filter((t) => t.source === 'gmail' && t.unconfirmed && t.currency === cur && t.type === 'expense'), claimed = new Set();
    for (const e of list) {
      if (e.dup || e.amount >= 0) continue;
      const minor = Math.round(Math.abs(e.amount) * 10 ** M.dp(cur));
      const g = gm.find((t) => !claimed.has(t.id) && Math.abs(t.amount - minor) <= 1 && Math.abs(L.daysBetween(t.date, e.date)) <= 3);
      if (g) { claimed.add(g.id); e.confirm = { id: g.id, doc: g._doc || `tx-${g.date.slice(0, 4)}`, merchant: g.merchant }; }
    }
    const rows = list.map((e, i) => {
      const out = e.amount < 0, kind = out ? 'expense' : 'income';
      const learned = hist.get(P.norm(e.desc)), fam = P.guessFamily(e.desc);
      const cat = (learned && D.cats[learned]?.kind === kind && learned) || idOfName(D, kind, FAMILY[fam] || '') || '';
      const cardCredit = card && !out;
      if (e.confirm) return { ...e, i, kind, cat: cat || 'gmail', on: true, note: `Matches ${e.confirm.merchant || 'an expense'} from Gmail: it will be confirmed, not added again` };
      return { ...e, i, kind, cat, on: !e.dup && !cardCredit, note: e.dup === 'imported' ? 'Already imported' : e.dup === 'maybe' ? 'Looks like one you already recorded' : cardCredit ? 'Card payment or refund? Record payments from the paying account' : '' };
    });
    const dates = entries.map((e) => e.date).sort();
    const asc = entries.length < 2 || entries[0].date <= entries[entries.length - 1].date;
    const last = entries.length ? (asc ? entries[entries.length - 1] : entries[0]) : null;
    return { rows, skipped, cur, map, header, headers: csv[header], cols: csv[header].length, from: dates[0], to: dates[dates.length - 1], closing: last?.balance ?? null, closingDate: last?.date };
  }
  const colSel = (id, label, h, v) => `<div class="field"><label for="${id}">${label}</label><select id="${id}"><option value="">—</option>${h.map((x, i) => `<option value="${i}" ${v === i ? 'selected' : ''}>${esc(x || `Column ${i + 1}`)}</option>`).join('')}</select></div>`;

  // ------------------------------------------------------------------ PDF statements and Gmail (0.10.0)
  const BANK_NAME = Object.fromEntries(G.BANKS.map(([k, n]) => [k, n]));
  // The account at that bank: a card for a card statement, otherwise a bank account; NRE/NRO picked by the subject.
  const acctForBank = (D, bank, subject = '') => {
    if (!bank) return null; const re = G.BANKS.find(([k]) => k === bank)[2];
    const hits = importable(D).filter(([, a]) => re.test(`${a.institution || ''} ${a.name}`)); if (!hits.length) return null;
    const card = /card/i.test(subject), nr = (subject.match(/\b(NRE|NRO)\b/i) || [])[1];
    const score = ([, a]) => ((a.type === 'card') === card ? 2 : 0) + (nr && new RegExp(`\\b${nr}\\b`, 'i').test(a.name) ? 3 : 0);
    return hits.sort((x, y) => score(y) - score(x))[0][0];
  };
  function gmailBlock(D) {
    if (!G.connected()) return '';
    const done = new Set(V.settings().stmtDone || []);
    const list = U.gm ? U.gm.map((m, i) => { const a = acctForBank(D, m.bank, m.subject); return `<div class="row" style="align-items:flex-start"><span class="ic ${done.has(m.id) ? 'ok' : ''}">${done.has(m.id) ? ICON.check : ICON.history}</span><span style="flex:1;min-width:0"><b>${esc(BANK_NAME[m.bank] || m.from.replace(/<.*>/, '').trim() || 'Statement')}</b><span class="s">${esc(m.date)} · ${esc(m.subject)}${a ? ` · ${esc(D.acc[a].name)}` : ''}${done.has(m.id) ? ' · imported' : ''}</span></span><span class="end"><button class="btn sm${done.has(m.id) ? '' : ' primary'}" data-gs="${i}">Import</button></span></div>`; }).join('') : '';
    return `<div class="card pad"><div class="gh"><b>Statements in Gmail</b><button class="link small" id="gsfind">${U.gm ? 'Check again' : 'Find'}</button></div>
      <p class="small">${U.gm ? (U.gm.length ? 'Pick one to import. MyFin asks once for each bank\'s PDF password and keeps it encrypted.' : 'No statement emails with a PDF from Emirates NBD, Yes Bank, Citibank, IDFC First or Federal Bank in the last 100 days.') : 'Looks for statement PDFs from Emirates NBD, Yes Bank, Citibank, IDFC First and Federal Bank.'}</p>
      ${U.gmErr ? `<p class="err">${esc(U.gmErr)}</p>` : ''}${list ? `<div class="list">${list}</div>` : ''}</div>`;
  }
  function askPassword(label, wrong) {
    return new Promise((resolve) => {
      openSheet(`<h2>Statement password</h2><p class="lead">${esc(label)} is locked. ${wrong ? '<b class="bad">That password did not work.</b> ' : ''}Banks usually use part of your name, date of birth (DDMMYYYY), PAN or customer ID; the email that came with it says which.</p>
        <div class="field"><label for="spw">PDF password</label><input id="spw" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <label class="check"><input type="checkbox" id="spk" checked> <span>Remember it for this bank (kept encrypted in your vault)</span></label>
        <div class="btn-row"><button class="btn primary wide" id="spok">Open statement</button><button class="btn wide" id="spx">Cancel</button></div>`, (b) => {
        const go = () => { const v = b.querySelector('#spw').value; if (!v) return; const keep = b.querySelector('#spk').checked; closeSheet(); resolve({ pw: v, keep }); };
        b.querySelector('#spok').addEventListener('click', go);
        b.querySelector('#spw').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        b.querySelector('#spx').addEventListener('click', () => { closeSheet(); resolve(null); });
        setTimeout(() => b.querySelector('#spw').focus(), 50);
      });
    });
  }
  /** Opens a statement PDF (asking for its password if needed) and loads its rows into the review. */
  async function loadPdf(bytes, { label, bank, src }) {
    const sp = V.settings().stmtPass || {}, saved = sp[`a:${U.acct}`] || (bank ? sp[bank] : null);   // per account, else the bank's
    let pw = saved, res = null, keep = false, asked = false;
    for (let tries = 0; tries < 5 && !res; tries++) {
      try { res = await ST.pdfToCSV(bytes.slice(0), pw, { monthFirst: U.mf }); }
      catch (er) { if (!(er instanceof ST.PasswordNeeded)) throw er; const got = await askPassword(label, !!pw); if (!got) return false; pw = got.pw; keep = got.keep; asked = true; }
    }
    if (!res) throw new Error('That password did not open the statement.');
    if (asked && keep && pw) { const all = { ...(V.settings().stmtPass || {}) }; all[`a:${U.acct}`] = pw; if (bank) all[bank] = pw; await V.setSetting('stmtPass', all); }
    if (!res.rows) {
      const key = await AI.apiKey(V).catch(() => null);
      if (!key) throw new Error('MyFin could not find transaction lines in that PDF. Download the CSV version from your bank, or add a Gemini key so it can read unusual layouts.');
      if (!await ask({ title: 'Read with Gemini?', text: 'MyFin could not follow this statement\'s layout. Gemini can read it: its text is sent to Google with account and card numbers hidden. Nothing is saved until you review the rows.', ok: 'Read with Gemini' })) return false;
      toast('Gemini is reading the statement…');
      U.text = await AI.readStatement(key, ST.mask(res.lines.join('\n')));
    } else U.text = res.csv;
    U.src = src; U.map = null; U.header = null; U.rows = null;
    return true;
  }
  S.import = async () => {
    await fin.ready(); const D = fin.load(), accts = importable(D);
    if (!accts.length) return `${crumb('More')}<h1>Import statement</h1><div class="card"><p class="empty">Add a bank account or card first, then import its statement.</p></div>`;
    if (!U.acct || !D.acc[U.acct]) U.acct = accts[0][0];
    let built = null, err = '';
    if (U.text.trim() && U.rows !== false) { try { built = build(D); U.built = built; } catch (e) { err = e.message; } }
    const acc = D.acc[U.acct];
    const head = `${crumb('More')}<h1>Import statement</h1><p class="lead">Bring in a bank or card statement as a PDF, a CSV file or pasted text. You review every row before anything is saved. PDFs are opened on this device, including ones locked with a password.</p>
    ${gmailBlock(D)}
    <div class="card pad"><div class="field"><label for="ia">Statement for</label><select id="ia">${accts.map(([id, a]) => `<option value="${esc(id)}" ${id === U.acct ? 'selected' : ''}>${esc(a.name)} (${esc(a.currency)})</option>`).join('')}</select></div>
    <div class="field"><label for="if">Statement file (PDF or CSV)</label><input id="if" type="file" accept=".pdf,application/pdf,.csv,.txt,text/csv,text/plain"></div>${U.src ? `<p class="small">Read from ${esc(U.src)}</p>` : ''}
    <div class="field"><label for="it">…or paste the rows (with the header line)</label><textarea id="it" rows="${U.text ? 3 : 6}" spellcheck="false" placeholder="Date,Description,Debit,Credit,Balance">${esc(U.text)}</textarea></div>
    <label class="check"><input type="checkbox" id="imf" ${U.mf ? 'checked' : ''}> <span>Dates are month first (03/12 means 12 March)</span></label>
    <p class="err" id="ierr">${esc(err)}</p><div class="btn-row"><button class="btn primary wide" id="ipre">Review rows</button></div></div>`;
    if (!built) return head;
    const cur = built.cur, sel = built.rows.filter((r) => r.on);
    const colUI = `<details class="card pad"><summary>Columns (${esc(Object.keys(built.map).length ? 'detected' : '')})</summary>
      ${colSel('cmd', 'Date', built.headers, built.map.date)}${colSel('cmdesc', 'Description', built.headers, built.map.desc)}${colSel('cmdr', 'Money out (debit)', built.headers, built.map.debit)}${colSel('cmcr', 'Money in (credit)', built.headers, built.map.credit)}${colSel('cma', 'Single amount column (negative = out)', built.headers, built.map.amount)}${colSel('cmb', 'Balance', built.headers, built.map.balance)}
      <div class="btn-row"><button class="btn wide" id="cmgo">Apply columns</button></div></details>`;
    const rowHtml = built.rows.map((r) => `<div class="row imp" style="align-items:flex-start" data-i="${r.i}"><label class="check" style="margin:0"><input type="checkbox" data-on="${r.i}" ${r.on ? 'checked' : ''} aria-label="Include"></label>
      <span style="flex:1;min-width:0"><b>${esc(r.desc || '(no description)')}</b><span class="s">${esc(r.date)}${r.note ? ` · <i>${esc(r.note)}</i>` : ''}</span>
      <select data-cat="${r.i}" aria-label="Category" style="margin-top:6px"><option value="">Category…</option>${catByName(D, r.kind).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, c]) => `<option value="${esc(id)}" ${id === r.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></span>
      <span class="amt ${r.amount < 0 ? '' : 'pos'}">${r.amount < 0 ? '−' : '+'}${esc(fmtN(r.amount, cur))}</span></div>`).join('');
    return `${head}${colUI}<h2 class="gh"><span>${built.rows.length} rows${built.from ? ` · ${esc(built.from)} to ${esc(built.to)}` : ''}</span><span class="small"><span id="icount">${sel.length}</span> to import</span></h2>
      <div class="card list">${rowHtml || '<p class="empty">No usable rows.</p>'}</div>
      ${built.skipped ? `<p class="small">${built.skipped} line${built.skipped > 1 ? 's' : ''} without a date or amount were ignored.</p>` : ''}
      ${built.closing != null ? `<div class="field"><label for="iclose">Statement closing balance${built.closingDate ? ` on ${esc(built.closingDate)}` : ''}</label><input id="iclose" inputmode="decimal" value="${esc(String(built.closing))}"></div>` : `<div class="field"><label for="iclose">Closing balance on the statement (optional, to check it matches)</label><input id="iclose" inputmode="decimal"></div>`}
      <div class="btn-row"><button class="btn primary wide" id="igo">Import selected rows</button></div><p class="err" id="ierr2"></p>`;
  };
  B.import = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    const rerun = () => show('import', {}, { push: false });
    root.querySelector('#ia').addEventListener('change', (e) => { U.acct = e.target.value; U.map = null; U.header = null; rerun(); });
    root.querySelector('#imf').addEventListener('change', (e) => { U.mf = e.target.checked; });
    root.querySelector('#gsfind')?.addEventListener('click', async (e) => { e.target.textContent = 'Looking…'; U.gmErr = ''; try { U.gm = await G.findStatements(); } catch (er) { U.gmErr = er.message; } rerun(); });
    root.querySelectorAll('[data-gs]').forEach((b) => b.addEventListener('click', async () => {
      const m = U.gm[+b.dataset.gs], D = fin.load(), a = acctForBank(D, m.bank, m.subject); if (a) U.acct = a;
      b.disabled = true; b.textContent = 'Opening…'; U.gmErr = '';
      try {
        const att = m.att[0], bytes = await G.attachment(m.id, att.id);
        if (await loadPdf(bytes, { label: `${BANK_NAME[m.bank] || 'This'} statement (${att.name})`, bank: m.bank, src: `${BANK_NAME[m.bank] || 'Gmail'} · ${m.date} · ${att.name}` })) { U.gmMsg = m.id; rerun(); } else { b.disabled = false; b.textContent = 'Import'; }
      } catch (er) { U.gmErr = er.message; rerun(); }
    }));
    root.querySelector('#if').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
      if (f.size > (isPdf ? 25e6 : 4e6)) { root.querySelector('#ierr').textContent = 'That file is too large for a statement.'; return; }
      if (isPdf) {
        root.querySelector('#ierr').textContent = 'Opening the PDF…';
        try { const D = fin.load(), a = D.acc[U.acct]; if (await loadPdf(new Uint8Array(await f.arrayBuffer()), { label: f.name, bank: G.bankOf(`${a.institution || ''} ${a.name} ${f.name}`), src: f.name })) rerun(); else root.querySelector('#ierr').textContent = ''; }
        catch (er) { root.querySelector('#ierr').textContent = er.message; }
        return;
      }
      U.text = await f.text(); U.src = f.name; U.map = null; U.header = null; rerun();
    });
    root.querySelector('#ipre').addEventListener('click', () => { U.text = root.querySelector('#it').value; U.mf = root.querySelector('#imf').checked; U.map = null; U.header = null; rerun(); });
    const built = U.built; if (!U.text.trim() || !built) return;
    root.querySelector('#cmgo')?.addEventListener('click', () => {
      const v = (id) => { const x = root.querySelector(id).value; return x === '' ? null : +x; };
      const m = { date: v('#cmd'), desc: v('#cmdesc'), debit: v('#cmdr'), credit: v('#cmcr'), amount: v('#cma'), balance: v('#cmb') };
      Object.keys(m).forEach((k) => m[k] == null && delete m[k]); U.map = m; U.header = built.header; rerun();
    });
    const recount = () => { root.querySelector('#icount').textContent = root.querySelectorAll('[data-on]:checked').length; };
    root.querySelectorAll('[data-on]').forEach((c) => c.addEventListener('change', () => { built.rows[+c.dataset.on].on = c.checked; recount(); }));
    root.querySelectorAll('[data-cat]').forEach((c) => c.addEventListener('change', () => { built.rows[+c.dataset.cat].cat = c.value; }));
    root.querySelector('#igo')?.addEventListener('click', async (ev) => {
      const D = fin.load(), acc = D.acc[U.acct], cur = acc.currency, card = L.isLiability(acc), err = root.querySelector('#ierr2');
      const take = built.rows.filter((r) => r.on); err.textContent = '';
      if (!take.length) { err.textContent = 'Nothing is ticked.'; return; }
      const miss = take.filter((r) => !r.cat && !r.confirm); if (miss.length) { err.textContent = `${miss.length} ticked row${miss.length > 1 ? 's need' : ' needs'} a category.`; return; }
      ev.target.disabled = true;
      try {
        let confirmed = 0;
        for (const r of take) {
          if (r.confirm) {   // the statement confirms an expense recorded from Gmail: same record, now on this account with the bank's date
            await V.mutate(r.confirm.doc, (rec) => { const t = rec[r.confirm.id]; if (t) { rec[r.confirm.id] = { ...t, unconfirmed: false, confirmed: 'statement', account: U.acct, date: r.date.slice(0, 4) === t.date.slice(0, 4) ? r.date : t.date, fp: r.fp, bankText: r.desc.slice(0, 80) }; } });
            confirmed++; continue;
          }
          const type = r.amount < 0 ? 'expense' : card ? 'refund' : 'income';
          await fin.saveTx({ type, date: r.date, account: U.acct, amount: Math.round(Math.abs(r.amount) * 10 ** M.dp(cur)), currency: cur, category: r.cat, merchant: r.desc.slice(0, 80), notes: '', source: 'import', fp: r.fp, country: acc.country }, null);
        }
        V.log('import', `Imported ${take.length - confirmed} rows into ${acc.name}${confirmed ? `, confirmed ${confirmed} from Gmail` : ''}`);
        const close = parseFloat((root.querySelector('#iclose').value || '').replace(/,/g, ''));
        U.res = { n: take.length - confirmed, confirmed, acct: U.acct, close: Number.isFinite(close) ? close : null, date: built.closingDate || built.to };
        if (U.gmMsg) { const done = [...new Set([...(V.settings().stmtDone || []), U.gmMsg])].slice(-200); await V.setSetting('stmtDone', done).catch(() => {}); U.gmMsg = null; }
        U.text = ''; U.src = ''; U.map = null; U.header = null; U.built = null; show('imported');
      } catch (e) { err.textContent = e.message || 'Could not import.'; ev.target.disabled = false; }
    });
  };

  // ------------------------------------------------------------------ result + reconciliation
  S.imported = async () => {
    await fin.ready(); const D = fin.load(), r = U.res; if (!r) return `${crumb('More')}<h1>Import statement</h1>`;
    const acc = D.acc[r.acct], cur = acc.currency, liab = L.isLiability(acc);
    const bal = L.balances(D.acc, D.tx, r.date || '9999-12-31')[r.acct] || 0, mine = (liab ? -bal : bal) / 10 ** M.dp(cur);
    let rec = '';
    if (r.close != null) {
      const diff = Math.round((Math.abs(r.close) - mine) * 100) / 100;
      rec = Math.abs(diff) < 0.005
        ? `<div class="card pad"><p><b>Reconciled.</b> MyFin and the statement agree on ${esc(fmtN(r.close, cur))}${r.date ? ` as of ${esc(r.date)}` : ''}.</p></div>`
        : `<div class="card pad"><p><b>Does not match.</b> The statement says ${esc(fmtN(r.close, cur))}, MyFin says ${esc(fmtN(mine, cur))}. The difference is ${esc(fmtN(diff, cur))}.</p><p class="small">Usually a missed row, a duplicate, or a transaction not on this statement. Check the list first; record an adjustment only when you are sure.</p>
          <div class="btn-row"><button class="btn wide" id="radj" data-diff="${diff}">Record a ${esc(fmtN(diff, cur))} adjustment</button></div></div>`;
    }
    return `${crumb('More')}<h1>Imported</h1><div class="card pad"><p><b>${r.n} transaction${r.n === 1 ? '' : 's'}</b> added to ${esc(acc.name)}${r.confirmed ? `, and <b>${r.confirmed}</b> expense${r.confirmed === 1 ? '' : 's'} from Gmail confirmed` : ''}. Nothing was imported twice.</p></div>${rec}
      <div class="btn-row"><button class="btn wide" data-go="activity">See activity</button><button class="btn wide" data-go="import">Import another</button></div>`;
  };
  B.imported = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
    root.querySelector('#radj')?.addEventListener('click', async (ev) => {
      const r = U.res, D = fin.load(), acc = D.acc[r.acct], diff = +ev.target.dataset.diff, liab = L.isLiability(acc);
      if (!await ask({ title: 'Record an adjustment?', text: `This adds a balance adjustment of ${fmtN(diff, acc.currency)} to ${acc.name} so it matches the statement.`, ok: 'Record' })) return;
      const minor = Math.round(diff * 10 ** M.dp(acc.currency)) * (liab ? -1 : 1);
      await fin.saveTx({ type: 'adjustment', date: r.date || today(), account: r.acct, amount: minor, currency: acc.currency, merchant: 'Statement reconciliation', source: 'import' }, null);
      U.res = { ...r, close: r.close }; toast('Adjustment recorded'); show('imported', {}, { push: false });
    });
  };

  // ------------------------------------------------------------------ financial inbox
  const inboxItems = () => Object.entries(V.records('inbox')).map(([id, x]) => ({ ...x, id })).sort((a, b) => ((b.due || b.date || '') > (a.due || a.date || '') ? 1 : -1));
  S.inbox = async () => {
    await fin.ready();
    const items = inboxItems(), fresh = items.filter((x) => x.status === 'new'), done = items.filter((x) => x.status !== 'new').slice(0, 15);
    let cid = V.settings().gmailClientId || '', from = V.settings().gmailClientFile || '';
    try { const f = await G.loadFromDrive(); if (f) { cid = f.id; from = f.file; } } catch {}
    const on = G.connected();
    const line = (x) => `<div class="row" style="align-items:flex-start"><span class="ic ${x.kind === 'bill' ? 'warn' : x.kind === 'receipt' ? 'ok' : ''}">${x.kind === 'receipt' ? ICON.check : ICON.history}</span><span style="flex:1;min-width:0"><b>${esc(x.merchant)}</b><span class="s">${x.kind === 'bill' ? 'Bill' : x.kind === 'receipt' ? 'Payment receipt' : 'Renewal'}${x.amount != null ? ` · ${esc(M.fmt(Math.round(x.amount * 10 ** M.dp(x.cur || 'AED')), x.cur || 'AED'))}` : ''}${x.due ? ` · due ${esc(when(x.due))}` : ''}${x.date ? ` · email ${esc(x.date)}` : ''}</span><span class="s">${esc(x.subject || '')}</span>
      ${x.status === 'new' ? `<span class="btn-row" style="margin-top:8px">${x.kind === 'receipt' ? `<button class="btn" data-exp="${esc(x.id)}">Record expense</button>` : `<button class="btn" data-bill="${esc(x.id)}">Add as bill</button>`}<button class="btn" data-skip="${esc(x.id)}">Dismiss</button></span>` : `<span class="s">${x.status === 'done' ? (x.matched ? 'Already in your records' : x.auto ? 'Added as an expense automatically' : 'Added') : 'Dismissed'}</span>`}</span></div>`;
    return `${crumb('More')}<h1>Financial inbox</h1><p class="lead">Bills and receipts found in your Gmail appear here as suggestions. Nothing is added until you tap it. MyFin reads the sender, subject and preview (and the email text if the preview has no amount), and keeps just the amount, due date and sender.</p>
      <div class="card pad">${from ? `<p class="small" id="gfrom">Google client ID read from <b>${esc(from)}</b> in your OneDrive. <button class="link" id="gchange">Change</button></p>` : ''}<div class="field" ${from ? 'hidden' : ''}><label for="gcid">Google client ID</label><input id="gcid" value="${esc(cid)}" placeholder="…apps.googleusercontent.com" autocomplete="off" spellcheck="false"><span class="hint">Create it once (free) in Google Cloud: OAuth client, type Web, with the redirect address <code>${esc(G.redirectUri())}</code>. Steps are in SETUP.md. Or save it in a file named "MyFin Google Client ID" in OneDrive › Apps › MyFyn and MyFin reads it from there.</span></div>
        <label class="check"><input type="checkbox" id="gauto" ${V.settings().gmailAutoRecord === false ? '' : 'checked'}> <span>Add receipts and card alerts as expenses automatically (marked "from Gmail" until a bank statement confirms them)</span></label>
        ${V.settings().gmailClientSecret ? (G.longLived() ? '<p class="small">Gmail stays signed in on all your devices.</p>' : '<p class="small">Your client secret is saved: Connect Gmail once and it stays signed in.</p>') : '<p class="small">To stay signed in, add your Google <b>client secret</b> (it starts with GOCSPX-) to your "MyFin Google Client ID" file in OneDrive, then tap Connect again. Without it, Gmail signs out after about an hour.</p>'}
        <div class="btn-row">${on ? '<button class="btn primary wide" id="gscan">Check Gmail now</button><button class="btn wide" id="goff">Disconnect</button>' : '<button class="btn primary wide" id="gcon">Connect Gmail (read-only)</button>'}</div><p class="err" id="gerr"></p></div>
      <h2>New</h2><div class="card list">${fresh.length ? fresh.map(line).join('') : '<p class="empty">Nothing waiting. Connect Gmail and check, or import a statement.</p>'}</div>
      ${done.length ? `<h2>Recent</h2><div class="card list">${done.map(line).join('')}</div>` : ''}`;
  };
  B.inbox = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    const err = root.querySelector('#gerr'), cidIn = root.querySelector('#gcid');
    root.querySelector('#gchange')?.addEventListener('click', () => { root.querySelector('#gcid').closest('.field').hidden = false; root.querySelector('#gfrom').hidden = true; });
    root.querySelector('#gcon')?.addEventListener('click', async () => {
      try { const id = cidIn.value.trim(); await V.setSetting('gmailClientId', id); await G.connect(id, 'inbox'); } catch (e) { err.textContent = e.message; }
    });
    root.querySelector('#gauto')?.addEventListener('change', async (e) => { await V.setSetting('gmailAutoRecord', e.target.checked); toast(e.target.checked ? 'Receipts will be added as expenses' : 'Receipts stay as suggestions'); });
    root.querySelector('#goff')?.addEventListener('click', () => { G.disconnect(); show('inbox', {}, { push: false }); });
    root.querySelector('#gscan')?.addEventListener('click', async (ev) => {
      ev.target.disabled = true; err.textContent = 'Checking…';
      try {
        const n = await G.checkInto(V);
        toast(n ? `${n} new suggestion${n > 1 ? 's' : ''}` : 'Nothing new'); show('inbox', {}, { push: false });
      } catch (e) { err.textContent = e.message; ev.target.disabled = false; if (!G.connected()) show('inbox', {}, { push: false }); }
    });
    const set = (id, status) => V.mutate('inbox', (r) => { if (r[id]) r[id] = { ...r[id], status }; });
    root.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', async () => { await set(b.dataset.skip, 'skip'); show('inbox', {}, { push: false }); }));
    root.querySelectorAll('[data-bill]').forEach((b) => b.addEventListener('click', () => {
      const x = V.records('inbox')[b.dataset.bill], cur = x.cur || 'AED';
      life.billSheet(null, { provider: x.merchant, amount: x.amount != null ? M.toMinor(String(x.amount), cur) : undefined, cur, due: x.due || today(), cat: BILL_CAT[x.cat] || 'other', cycle: x.cat === 'subscription' ? 1 : 1, notes: `From email: ${x.subject || ''}`.slice(0, 160) }, () => set(b.dataset.bill, 'done'));
    }));
    root.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', () => {
      const D = fin.load(), x = V.records('inbox')[b.dataset.exp], cur = x.cur || D.rep, accts = importable(D);
      if (!accts.length) { toast('Add an account first.'); return; }
      const cats = catByName(D, 'expense').sort((p, q) => p[1].name.localeCompare(q[1].name));
      form({ title: 'Record this payment', lead: `${x.merchant} · ${x.subject || ''}`, saveText: 'Record expense', values: { date: x.date || today(), acct: accts[0][0], cat: idOfName(D, 'expense', FAMILY[P.guessFamily(x.merchant)] || '') || cats[0]?.[0], amount: x.amount != null ? String(x.amount) : '' },
        fields: [{ k: 'date', label: 'Paid on', t: 'date', req: true }, { k: 'acct', label: 'Paid from', t: 'sel', opts: accts.map(([id, a]) => [id, `${a.name} (${a.currency})`]) }, { k: 'amount', label: 'Amount (in the account\'s currency)', t: 'num', req: true }, { k: 'cat', label: 'Category', t: 'sel', opts: cats.map(([id, c]) => [id, c.name]) }],
        onSave: async (o) => {
          const a = D.acc[o.acct], n = parseFloat(String(o.amount).replace(/,/g, '')); if (!(n > 0)) throw new Error('Enter the amount.');
          await fin.saveTx({ type: 'expense', date: o.date, account: o.acct, amount: M.toMinor(String(n), a.currency), currency: a.currency, category: o.cat, merchant: x.merchant, source: 'email', country: a.country }, null);
          await set(b.dataset.exp, 'done'); show('inbox', {}, { push: false });
        } });
    }));
  };

  return { screens: S, binds: B };
}
