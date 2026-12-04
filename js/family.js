// Phase 7 (owner side): the family companion. A family member (here: the person who runs the India household)
// records expenses on their own phone with companion mode. Each entry is sealed to this vault's inbox key and saved
// in THEIR OneDrive folder, which they share with you. MyFin reads that folder read-only, opens the entries with
// the vault's inbox key and books them on that person's account, so money you send and money they spend line up.
import * as AU from './auth.js';
import * as M from './money.js';
import * as L from './ledger.js';
import * as F from './famitem.js';
import { CONFIG } from './config.js';
import { today, uid, sum } from './lifekit.js';

const G = CONFIG.graph;

/** Lists and downloads entry files from the shared folder (read-only). */
async function listShared(code) {
  const tok = await AU.familyToken(), h = { Authorization: `Bearer ${tok}` };
  const out = []; let next = `${G}/drives/${encodeURIComponent(code.driveId)}/items/${encodeURIComponent(code.folderId)}/children?$top=200`;
  while (next) {
    let r; try { r = await fetch(next, { headers: h }); } catch { throw new Error('No internet connection.'); }
    if (r.status === 404 || r.status === 403) throw new Error('MyFin cannot see the family folder. Ask them to share the "family" folder with your Microsoft account (Share → your email), then check again.');
    if (r.status === 401) { AU.familyRevoke(); throw new Error('Read access has ended. Tap Connect folder to allow it again.'); }
    if (!r.ok) throw new Error(`OneDrive said ${r.status}.`);
    const j = await r.json();
    out.push(...j.value.filter((v) => v.file && /^[a-z0-9]{8,40}-\d{1,7}\.json$/.test(v.name)));
    next = j['@odata.nextLink'] || null;
  }
  return { files: out, headers: h };
}
async function download(file, h) {
  const url = file['@microsoft.graph.downloadUrl'];
  const r = url ? await fetch(url, { cache: 'no-store' }) : await fetch(`${G}/drives/${encodeURIComponent(file.parentReference?.driveId)}/items/${encodeURIComponent(file.id)}/content`, { headers: h });
  if (!r.ok) throw new Error(`download ${r.status}`);
  return r.text();
}

export function install(K) {
  const { V, show, esc, ICON, toast, ask, fin, crumb, form, money, txRow, bindTx, catId, payAccts, acctOpts } = K;
  const S = {}, B = {}, UIs = { busy: false, autoAt: 0 };
  const cfg = () => V.records('family').cfg || null;
  const setCfg = (p) => V.mutate('family', (r) => { r.cfg = { ...(r.cfg || {}), ...p }; });

  // ------------------------------------------------------------------ bringing entries in
  async function pull() {
    const c = cfg(); if (!c?.code) throw new Error('Connect the family folder first.');
    await fin.ready(); const D = fin.load(), acct = D.acc[c.acct];
    if (!acct || acct.archived) throw new Error('Choose the account their spending is booked on (Edit).');
    const done = V.records('family'), { files, headers } = await listShared(c.code);
    const fresh = files.filter((f) => !done[`f:${f.name}`]);
    const items = [], seen = {}, bad = [];
    for (const f of fresh) {
      try {
        const env = JSON.parse(await download(f, headers));
        if (env?.v !== 1 || env.kind !== 'myfin-family' || typeof env.s !== 'string') throw new Error('not a MyFin family file');
        let x; try { x = await V.openInboxItem(env.s); } catch { throw new Error('sealed for a different MyFin'); }
        items.push(F.check(x, acct.currency)); seen[`f:${f.name}`] = { at: new Date().toISOString() };
      } catch (e) { bad.push(`${f.name}: ${e.message}`); seen[`f:${f.name}`] = { at: new Date().toISOString(), bad: String(e.message).slice(0, 80) }; }
    }
    // Existing transactions are the record of what was applied, so a repeated or interrupted check never doubles anything.
    const have = new Map(D.tx.filter((t) => t.fam).map((t) => [t.fam, t]));
    const ops = []; let added = 0, changed = 0, removed = 0;
    for (const x of F.latest(items)) {
      const prev = have.get(x.id);
      if (prev && (prev.famRev || 0) >= x.rev) continue;
      if (x.kind === 'delete') { if (prev) { ops.push({ remove: { id: prev.id, doc: prev._doc } }); removed++; } continue; }
      const t = { type: x.kind, date: x.date, account: c.acct, amount: x.amount, currency: acct.currency, country: acct.country, category: await catId(x.cat, x.kind === 'income' ? 'income' : 'expense'), source: 'family', fam: x.id, famRev: x.rev };
      if (x.what) t.merchant = x.what; if (x.who) t.member = x.who; t.notes = `Recorded by ${x.by || c.name || 'family'}`;
      ops.push({ t, prev: prev ? { id: prev.id, doc: prev._doc } : null }); prev ? changed++ : added++;
    }
    if (ops.length) await fin.saveTxBatch(ops);
    await V.mutate('family', (r) => { Object.assign(r, seen); r.cfg = { ...r.cfg, checked: new Date().toISOString() }; });
    if (added + changed + removed) V.log('family-sync', `Family entries: ${added} added, ${changed} changed, ${removed} removed`);
    return { added, changed, removed, bad };
  }
  async function check(root, quiet = false) {
    if (UIs.busy) return; UIs.busy = true;
    const btn = root?.querySelector('#fcheck'), err = root?.querySelector('#ferr2');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
    try {
      const r = await pull(), n = r.added + r.changed + r.removed;
      if (!quiet || n) toast(n ? [r.added && `${r.added} new`, r.changed && `${r.changed} changed`, r.removed && `${r.removed} removed`].filter(Boolean).join(', ') : 'Nothing new');
      UIs.bad = r.bad; if (!quiet || n || r.bad.length) show('family', {}, { push: false });
    } catch (e) { if (err) err.textContent = e.message; if (btn) { btn.disabled = false; btn.textContent = 'Check for new entries'; } }
    finally { UIs.busy = false; }
  }

  // ------------------------------------------------------------------ screens
  function setupSheet(D, c) {
    const inr = Object.entries(D.acc).filter(([, a]) => !a.archived && ['bank', 'cash', 'wallet'].includes(a.type));
    form({ title: c ? 'Family companion' : 'Set up the family companion', lead: c ? '' : 'Their spending is booked on one account in MyFin (their bank account). Money you send them is a transfer into it.',
      values: { name: c?.name || '', acct: c?.acct || '' },
      fields: [{ k: 'name', label: 'Who will use it', t: 'text', req: true, ph: 'e.g. Ayesha' },
        { k: 'acct', label: 'Their account in MyFin', t: 'sel', opts: [['', 'Create a new INR bank account'], ...inr.map(([id, a]) => [id, `${a.name} · ${a.currency}`])] }],
      onSave: async (o) => {
        let acct = o.acct;
        if (!acct) { acct = uid('a'); await V.mutate('accounts', (r) => { r[acct] = { type: 'bank', name: `${o.name}'s account`, institution: null, country: 'IN', currency: 'INR', opening: 0, openingDate: today(), last4: null }; }); }
        await setCfg({ name: o.name, acct, ...(c ? {} : { created: new Date().toISOString() }) });
        V.log('family-setup', `Family companion set up for ${o.name}`); show('family', {}, { push: false });
      } });
  }
  function sendSheet(D, c) {
    const to = D.acc[c.acct], from = payAccts(D).filter(([id]) => id !== c.acct);
    if (!from.length) { toast('Add one of your own accounts first.'); return; }
    form({ title: `Send money to ${c.name}`, lead: 'Records a transfer from your account into theirs. It is not spending: it shows as spending only when they record what it was for.', saveText: 'Record transfer',
      values: { from: from[0][0], date: today() },
      fields: [{ k: 'from', label: 'From', t: 'sel', opts: acctOpts(D, from) }, { k: 'amount', label: 'Amount sent (in that account\'s currency)', t: 'num', req: true }, { k: 'recv', label: `Amount they received (${to.currency})`, t: 'num', hint: 'Leave empty if both accounts use the same currency.' }, { k: 'fee', label: 'Fee (optional, in the sending currency)', t: 'num' }, { k: 'date', label: 'Date', t: 'date', req: true }],
      onSave: async (o) => {
        const a = D.acc[o.from], amt = M.toMinor(String(o.amount), a.currency);
        const t = { type: 'transfer', date: o.date, account: o.from, toAccount: c.acct, amount: amt, currency: a.currency, member: c.name, merchant: `Sent to ${c.name}`, country: a.country };
        if (o.recv != null) t.toAmount = M.toMinor(String(o.recv), to.currency);
        if (o.fee) t.fee = M.toMinor(String(o.fee), a.currency);
        const err = L.validate(t, D.acc); if (err) throw new Error(err);
        await fin.saveTx(t); toast('Transfer recorded'); show('family', {}, { push: false });
      } });
  }
  function pairSheet() {
    const link = F.pairingLink(AU.redirectUri(), V.inboxPublicKey(), V.records('accounts')[cfg().acct]?.currency || 'INR');
    K.openSheet(`<h2>Set up their phone</h2>
      <ol class="small howto"><li>Send them this link and ask them to open it in Safari (iPhone) or Chrome.</li><li>They sign in with <b>their own</b> Microsoft account. Their OneDrive keeps the entries; yours is not shared.</li><li>Their phone then shows a code and asks them to share one folder with you. They send you the code.</li><li>Here, tap <b>Connect folder</b> and paste the code.</li></ol>
      <div class="field"><label for="plink">Link for their phone</label><textarea id="plink" rows="3" readonly>${esc(link)}</textarea><span class="hint">Holds only your vault's public "drop box" key: it lets their phone seal entries that only your MyFin can open. It cannot open anything.</span></div>
      <div class="btn-row"><button class="btn primary wide" id="pcopy">${navigator.share ? 'Share link' : 'Copy link'}</button><button class="btn wide" id="px">Done</button></div>`, (b) => {
      b.querySelector('#px').addEventListener('click', K.closeSheet);
      b.querySelector('#pcopy').addEventListener('click', async () => {
        try { if (navigator.share) await navigator.share({ title: 'MyFin family', url: link }); else { await navigator.clipboard.writeText(link); toast('Link copied'); } } catch { b.querySelector('#plink').select(); }
      });
    });
  }
  function connectSheet() {
    K.openSheet(`<h2>Connect their folder</h2><p class="lead">Paste the code their phone showed (it starts with MYFIN-FAMILY). Then Microsoft asks you once to allow MyFin to <b>read</b> files that are shared with you. MyFin uses it only to read that one folder.</p>
      <div class="field"><label for="fcode">Code</label><textarea id="fcode" rows="3" autocomplete="off" spellcheck="false"></textarea></div><p class="err" id="fcerr"></p>
      <div class="btn-row"><button class="btn primary wide" id="fcgo">Connect</button><button class="btn wide" id="fcx">Cancel</button></div>`, (b) => {
      b.querySelector('#fcx').addEventListener('click', K.closeSheet);
      b.querySelector('#fcgo').addEventListener('click', async () => {
        const code = F.readFolderCode(b.querySelector('#fcode').value);
        if (!code) { b.querySelector('#fcerr').textContent = 'That code is not complete. Copy the whole MYFIN-FAMILY code again.'; return; }
        await setCfg({ code, paired: new Date().toISOString() }); V.log('family-paired', `Family folder of ${code.name || 'family member'} connected`);
        if (AU.familyGranted()) { K.closeSheet(); show('family', {}, { push: false }); return; }
        try { sessionStorage.setItem('myfyn.back', 'family'); await AU.signIn({ extra: 'Files.Read.All' }); } catch (e) { b.querySelector('#fcerr').textContent = e.message; }
      });
    });
  }

  S.family = async () => {
    const c = cfg();
    if (!c) return `${crumb('More')}<h1>Family companion</h1>
      <p class="lead">Let a family member record what they spend, on their own phone, straight into MyFin. Useful when someone else runs the India side: children, parents, the house.</p>
      <div class="card pad"><b>How it works</b><ul class="small howto"><li>You send them money as usual and record it here as a transfer.</li><li>They note each expense on their phone (amount, what for, for whom). It takes a few seconds.</li><li>Entries are encrypted on their phone so that only your MyFin can read them, and saved in their own OneDrive.</li><li>MyFin brings them in when you tap Check, on their account, so you see what is left and where it went.</li></ul>
      <p class="small">They can't see your accounts, balances or anything else in MyFin.</p></div>
      <div class="btn-row"><button class="btn primary wide" id="fset">Set up</button></div>`;
    await fin.ready(); const D = fin.load(), acct = D.acc[c.acct];
    if (!acct) return `${crumb('More')}<h1>Family companion</h1><div class="card pad"><b>Their account is missing</b><p class="small">Choose the account their spending is booked on.</p><div class="btn-row"><button class="btn primary wide" id="fedit">Choose account</button></div></div>`;
    const month = M.todayISO().slice(0, 7), mine = D.tx.filter((t) => t.account === c.acct || t.toAccount === c.acct);
    const thisMonth = mine.filter((t) => t.date.startsWith(month));
    const sent = sum(thisMonth.filter((t) => t.toAccount === c.acct).map((t) => (t.toAmount != null ? t.toAmount : t.amount)));
    const spent = sum(thisMonth.filter((t) => t.account === c.acct && t.type === 'expense').map((t) => t.amount)) - sum(thisMonth.filter((t) => t.account === c.acct && t.type === 'refund').map((t) => t.amount));
    const by = (key) => { const o = {}; for (const t of thisMonth.filter((x) => x.account === c.acct && x.type === 'expense')) { const k = key(t) || 'Not given'; o[k] = (o[k] || 0) + t.amount; } return Object.entries(o).sort((a, b) => b[1] - a[1]); };
    const bars = (rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return `<div class="hbars">${rows.map(([k, v]) => `<div class="hb"><span class="k">${esc(k)}</span><span class="v">${money(v, acct.currency)}</span><span class="track"><i style="width:${Math.max(2, (v / max) * 100)}%;background:linear-gradient(90deg, rgba(207,83,33,.5), #FF7A1F)"></i></span></div>`).join('')}</div>`; };
    const cn = (t) => D.cats[t.category]?.name;
    const conn = c.code ? (AU.familyGranted() ? `Connected · last checked ${c.checked ? esc(new Date(c.checked).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) : 'never'}` : 'Paired · read access needed') : 'Their phone is not connected yet';
    const bad = UIs.bad?.length ? `<div class="card pad"><b class="bad">${UIs.bad.length} entr${UIs.bad.length > 1 ? 'ies' : 'y'} could not be used</b><p class="small">${UIs.bad.slice(0, 5).map(esc).join('<br>')}</p></div>` : '';
    return `${crumb('More')}<h1>${esc(c.name)}</h1><p class="lead">${esc(acct.name)} · ${esc(conn)}</p>
      <div class="hero"><small>Left in their account</small><span class="big amt">${M.fmtHTML(D.bal[c.acct] || 0, acct.currency)}</span><span class="pill">${esc(M.monthLabel(month, { month: 'long' }))}</span></div>
      <div class="tiles"><div class="tile"><small>You sent</small><b class="ok">${money(sent, acct.currency)}</b></div><div class="tile"><small>They spent</small><b>${money(spent, acct.currency)}</b></div></div>
      <div class="acts3"><button class="btn primary" id="fsend">Send money</button>${c.code && AU.familyGranted() ? '<button class="btn" id="fcheck">Check for new entries</button>' : '<button class="btn" id="fconn">Connect folder</button>'}<button class="btn" id="fpair">Their phone</button></div>
      <p class="err" id="ferr2"></p>${bad}
      ${spent > 0 ? `<h2>For whom</h2><div class="card pad">${bars(by((t) => t.member))}</div><h2>On what</h2><div class="card pad">${bars(by(cn))}</div>` : ''}
      <h2 class="gh"><span>Recent</span><button class="link" data-acct>Account</button></h2>
      ${mine.length ? `<div class="card list">${mine.slice(0, 25).map((t) => txRow(D, t)).join('')}</div>` : '<p class="small">Nothing yet. Record a transfer, or wait for their first entry.</p>'}
      <div class="btn-row"><button class="btn wide" id="fedit">Edit</button>${c.code ? '<button class="btn danger wide" id="funpair">Disconnect their phone</button>' : ''}</div>`;
  };
  B.family = (root) => {
    root.querySelector('[data-back]')?.addEventListener('click', () => show('more'));
    const c = cfg();
    root.querySelector('#fset')?.addEventListener('click', () => setupSheet(fin.load(), null));
    root.querySelector('#fedit')?.addEventListener('click', () => setupSheet(fin.load(), c));
    if (!c) return;
    root.querySelector('#fsend')?.addEventListener('click', () => sendSheet(fin.load(), c));
    root.querySelector('#fpair')?.addEventListener('click', pairSheet);
    root.querySelector('#fconn')?.addEventListener('click', connectSheet);
    root.querySelector('#fcheck')?.addEventListener('click', () => check(root));
    root.querySelector('[data-acct]')?.addEventListener('click', () => show('account', { id: c.acct }));
    root.querySelector('#funpair')?.addEventListener('click', async () => {
      if (!await ask({ title: 'Disconnect their phone?', text: 'MyFin stops reading their folder and forgets the code. Entries already brought in stay. Their phone keeps working until they leave companion mode; set it up again with a new code.', ok: 'Disconnect', danger: true })) return;
      await setCfg({ code: null }); AU.familyRevoke(); V.log('family-unpaired', 'Family folder disconnected'); show('family', {}, { push: false });
    });
    bindTx(root);
    // Bring new entries in when the screen opens, at most every 10 minutes.
    if (c.code && AU.familyGranted() && Date.now() - UIs.autoAt > 10 * 60e3) { UIs.autoAt = Date.now(); check(root, true); }
  };

  return { screens: S, binds: B, pull };
}
