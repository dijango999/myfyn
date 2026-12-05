// Phase 7 (family member's side): companion mode. Same app, same address, but it never opens a vault.
// The family member signs in with their own Microsoft account. Each entry is sealed (X25519 sealed box) to the
// owner's vault inbox key and written to their own OneDrive › Apps › MyFyn › family folder, which they share with
// the owner. They cannot read the owner's data; the owner's MyFin is the only thing that can open the entries.
// This phone keeps its own list of what was entered, so the family member can see and correct it.
import * as A from './auth.js';
import * as D from './drive.js';
import * as C from './crypto.js';
import * as M from './money.js';
import * as F from './famitem.js';

const K = { pair: 'myfyn.companion', items: 'myfyn.comp.items', people: 'myfyn.comp.people', folder: 'myfyn.comp.folder', shared: 'myfyn.comp.shared' };
const ls = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};
const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, del: (k) => { try { sessionStorage.removeItem(k); } catch {} } };

/** True when this page should run as the companion (a pairing link was opened, or this phone is already paired). */
export function wanted() {
  const p = F.readPairing(location.hash);
  if (p) { ss.set('myfyn.pair', JSON.stringify(p)); history.replaceState(null, '', location.pathname + location.search); return true; }
  return !!ls.get(K.pair) || !!ss.get('myfyn.pair');
}

export async function run({ view, openSheet, closeSheet, toast, esc, ask, intro }) {
  const $ = (s, el = view) => el.querySelector(s);
  const pair = () => ls.get(K.pair);
  const items = () => ls.get(K.items, []);
  const saveItems = (a) => ls.set(K.items, a.slice(-400));
  const people = () => ls.get(K.people, F.DEFAULT_PEOPLE);
  const status = (t, cls = '') => { const s = document.getElementById('status'); if (s) { s.textContent = t; s.className = `status ${cls}`; } };
  document.title = 'MyFin family';
  const render = (html, bind) => { view.innerHTML = html; bind?.(); window.scrollTo({ top: 0 }); view.scrollTop = 0; };

  // ---------------------------------------------------------------- pairing confirmation (first open of the link)
  const pending = (() => { try { return JSON.parse(ss.get('myfyn.pair') || 'null'); } catch { return null; } })();
  if (pending && !(pair() && pair().k === pending.k)) {
    await intro({ full: true });
    const ownerHere = !pair() && (localStorage.getItem('myfyn.seen') === '1');
    return render(`<div class="pad"><h1>Family companion</h1>
      <p class="lead">This phone will record expenses for a family member's MyFin. You'll sign in with <b>your own</b> Microsoft account; your entries are locked so that only their MyFin can open them.</p>
      ${ownerHere ? '<div class="card pad"><b class="bad">This browser already opens a MyFin vault.</b><p class="small">If this is your own phone, don\'t continue: the link is meant for the family member\'s phone. Continuing signs this browser out of MyFin (your data is safe in OneDrive).</p></div>' : ''}
      ${pair() ? '<div class="card pad"><b>This phone is already paired</b><p class="small">Continuing replaces that pairing. Entries already sent stay where they are.</p></div>' : ''}
      <div class="field"><label for="cname">Your name</label><input id="cname" autocomplete="given-name" placeholder="So they know who recorded it"></div><p class="err" id="err"></p>
      <div class="btn-row"><button class="btn primary wide" id="cok">Use this phone as companion</button><button class="btn wide" id="cno">Cancel</button></div></div>`, () => {
      $('#cno').addEventListener('click', () => { ss.del('myfyn.pair'); location.replace(location.pathname); });
      $('#cok').addEventListener('click', () => {
        const name = $('#cname').value.trim(); if (!name) { $('#err').textContent = 'Enter your name.'; return; }
        if (ownerHere) A.signOut();
        ls.set(K.pair, { ...pending, name: name.slice(0, 40), since: new Date().toISOString() }); ss.del('myfyn.pair');
        if (!ls.get(K.items)) saveItems([]);
        location.replace(location.pathname);
      });
    });
  }
  ss.del('myfyn.pair');

  // ---------------------------------------------------------------- Microsoft sign-in (their own account, app folder only)
  let state = 'none';
  try { state = await A.handleRedirect(); } catch (e) { await intro({ full: true }); return signInScreen(e.message); }
  if (!A.isSignedIn() && state !== 'silent-failed') await A.restore();
  if (!A.isSignedIn()) { await intro({ full: true }); return signInScreen(); }
  await intro({ full: true });
  function signInScreen(error = '') {
    render(`<div class="pad"><h1>MyFin family</h1><p class="lead">Sign in with your Microsoft account. MyFin asks only for its own folder in your OneDrive (Apps › MyFyn), where your entries are kept, locked.</p>
      ${error ? `<p class="err">${esc(error)}</p>` : ''}<div class="btn-row"><button class="btn primary wide" id="sin">Sign in with Microsoft</button><button class="btn wide" id="leave">Leave companion mode</button></div></div>`, () => {
      $('#sin').addEventListener('click', () => A.signIn().catch((e) => signInScreen(e.message)));
      $('#leave').addEventListener('click', leave);
    });
  }

  // ---------------------------------------------------------------- sending
  let syncing = null;
  async function sync() {
    syncing ||= (async () => {
      const list = items(); let left = list.filter((x) => !x._sync).length;
      if (!left) { status('Up to date', 'saved'); return 0; }
      if (!navigator.onLine) { status(`${left} waiting`, 'offline'); return left; }
      status('Sending…', 'saving');
      try {
        for (const x of list.filter((y) => !y._sync)) {
          const { _sync, ...item } = x;
          const sealed = await C.sealForInbox(pair().k, { v: 1, ...item });
          try { await D.writeText(`family/${item.id}-${item.rev}.json`, JSON.stringify({ v: 1, kind: 'myfin-family', s: sealed }), { create: true }); }
          catch (e) { if (!(e instanceof D.DriveError && e.status === 409)) throw e; } // already there from an earlier try
          const now = items(); const i = now.findIndex((y) => y.id === x.id && y.rev === x.rev);
          if (i >= 0) { now[i]._sync = true; saveItems(now.filter((y) => !(y.kind === 'delete' && y._sync))); }
          left--;
        }
        status('Up to date', 'saved'); return 0;
      } catch (e) { status(e.offline ? `${left} waiting` : 'Not sent', e.offline ? 'offline' : 'error'); if (!e.offline) toast(e.message); return left; }
    })().finally(() => { syncing = null; });
    return syncing;
  }
  addEventListener('online', () => sync().then(() => home()));

  async function folder() {
    let f = ls.get(K.folder);
    if (!f?.driveId) { f = await D.folderInfo('family'); ls.set(K.folder, f); }
    return f;
  }

  // ---------------------------------------------------------------- entry sheet
  function entrySheet(prev = null, kind = prev?.kind || 'expense') {
    const p = pair(), cur = p.cur, cats = kind === 'income' ? F.INCOME_CATS : F.EXPENSE_CATS, ppl = people();
    const v = prev || { date: M.todayISO(), cat: kind === 'income' ? 'Other income' : 'Groceries', who: '' };
    openSheet(`<h2>${prev ? 'Edit entry' : kind === 'income' ? 'Money received' : 'Add expense'}</h2>
      ${kind === 'income' ? `<p class="lead">For money from someone else (rent, a gift, a refund). Money sent to you from MyFin is recorded on their side; don't add it here.</p>` : ''}
      <div class="field"><label for="eamt">Amount (${esc(cur)})</label><input id="eamt" class="comp-amt" inputmode="decimal" autocomplete="off" value="${prev ? esc(M.toInput(prev.amount, cur)) : ''}"></div>
      <div class="field"><label for="ewhat">What for</label><input id="ewhat" autocomplete="off" maxlength="80" placeholder="${kind === 'income' ? 'e.g. Rent from shop' : 'e.g. School bus, vegetables, medicines'}" value="${esc(v.what || '')}"></div>
      <div class="field"><label for="ecat">Type</label><select id="ecat">${cats.map((c) => `<option ${c === v.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      ${kind === 'expense' ? `<div class="field"><label>For whom</label><div class="comp-chips" id="ewho">${ppl.map((n) => `<button type="button" class="chip" aria-pressed="${n === v.who}" data-n="${esc(n)}">${esc(n)}</button>`).join('')}<button type="button" class="chip" id="eadd">+ Name</button></div></div>` : ''}
      <div class="field"><label for="edate">Date</label><input id="edate" type="date" value="${esc(v.date)}" max="${M.todayISO()}"></div><p class="err" id="eerr"></p>
      <div class="btn-row"><button class="btn primary wide" id="eok">Save</button>${prev ? '<button class="btn danger wide" id="edel">Delete</button>' : ''}<button class="btn wide" id="ex">Cancel</button></div>`, (b) => {
      let who = v.who;
      const bindWho = () => b.querySelectorAll('#ewho [data-n]').forEach((x) => x.addEventListener('click', () => { who = who === x.dataset.n ? '' : x.dataset.n; b.querySelectorAll('#ewho [data-n]').forEach((y) => y.setAttribute('aria-pressed', String(y.dataset.n === who))); }));
      bindWho();
      b.querySelector('#eadd')?.addEventListener('click', () => {
        const n = (prompt('Name (e.g. a child or parent)') || '').trim().slice(0, 40); if (!n) return;
        if (!people().includes(n)) ls.set(K.people, [...people(), n]);
        who = n; b.querySelector('#eadd').insertAdjacentHTML('beforebegin', `<button type="button" class="chip" data-n="${esc(n)}">${esc(n)}</button>`); bindWho();
        b.querySelectorAll('#ewho [data-n]').forEach((y) => y.setAttribute('aria-pressed', String(y.dataset.n === who)));
      });
      b.querySelector('#ex').addEventListener('click', closeSheet);
      b.querySelector('#edel')?.addEventListener('click', async () => {
        if (!await ask({ title: 'Delete this entry?', text: 'It is removed here and from their MyFin the next time it checks.', ok: 'Delete', danger: true })) return;
        put({ kind: 'delete', id: prev.id, rev: prev.rev + 1 }); closeSheet(); home();
      });
      b.querySelector('#eok').addEventListener('click', () => {
        const err = (m) => { b.querySelector('#eerr').textContent = m; };
        const amount = M.toMinor(b.querySelector('#eamt').value, cur);
        if (Number.isNaN(amount) || amount <= 0) return err('Enter the amount.');
        const date = b.querySelector('#edate').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err('Choose the date.');
        const x = { kind, id: prev?.id || C.randomId(10), rev: (prev?.rev || 0) + 1, date, amount, cur, cat: b.querySelector('#ecat').value, what: b.querySelector('#ewhat').value.trim().slice(0, 80), who: kind === 'expense' ? who : '', by: p.name, at: new Date().toISOString() };
        try { F.check({ v: 1, ...x }, cur); } catch (e) { return err(`Check the entry (${e.message}).`); }
        put(x); closeSheet(); toast('Saved'); home();
      });
    });
  }
  function put(x) {
    const list = items().filter((y) => y.id !== x.id || (y.kind === 'delete'));
    list.push({ ...x, _sync: false }); saveItems(list); // a delete is kept only as a tombstone until it is sent
    sync().then(() => home());
  }

  // ---------------------------------------------------------------- home
  async function home() {
    const p = pair(), list = items().filter((x) => x.kind !== 'delete').sort((a, b) => (a.date === b.date ? (a.at < b.at ? 1 : -1) : a.date < b.date ? 1 : -1));
    const month = M.todayISO().slice(0, 7), mList = list.filter((x) => x.date.startsWith(month));
    const spent = mList.filter((x) => x.kind === 'expense').reduce((s, x) => s + x.amount, 0);
    const waiting = items().filter((x) => !x._sync).length;
    let f = ls.get(K.folder), setupErr = '';
    if (!f) { try { f = await folder(); } catch (e) { setupErr = e.message; } }
    const code = f?.driveId ? F.folderCode({ driveId: f.driveId, id: f.id, name: p.name }) : '';
    const shared = ls.get(K.shared);
    const row = (x) => `<button class="row" data-e="${esc(x.id)}"><span class="ic ${x.kind === 'income' ? 'ok' : ''}">${x.kind === 'income' ? '↙' : '↗'}</span><span><b>${esc(x.what || x.cat)}</b><span class="s">${esc(x.date)} · ${esc(x.cat)}${x.who ? ` · ${esc(x.who)}` : ''}${x._sync ? '' : ' · <span class="comp-pend">not sent yet</span>'}</span></span><span class="end"><span class="amt">${esc(M.fmt(x.kind === 'income' ? x.amount : -x.amount, x.cur, { sign: x.kind === 'income' }))}</span></span></button>`;
    render(`<div class="pad"><h1>Hi ${esc(p.name)}</h1>
      <div class="hero"><small>Spent this month</small><span class="big amt">${M.fmtHTML(spent, p.cur)}</span><span class="pill">${waiting ? `${waiting} not sent yet` : 'All sent'}</span></div>
      <div class="btn-row"><button class="btn primary wide" id="add">+ Add expense</button><button class="btn wide" id="inc">Money received</button></div>
      ${!shared ? `<div class="card pad"><b>Finish setting up (once)</b>
        ${setupErr ? `<p class="err">${esc(setupErr)}</p>` : `<ol class="small howto"><li>Send this code to the person who set up MyFin:<div class="field"><textarea id="code" rows="3" readonly>${esc(code)}</textarea></div><button class="btn wide" id="share">${navigator.share ? 'Share code' : 'Copy code'}</button></li>
        <li>Share your <b>family</b> folder with them: <a href="${esc(f?.webUrl || 'https://onedrive.live.com/')}" target="_blank" rel="noopener noreferrer">open it in OneDrive</a>, tap <b>Share</b>, enter their email, and allow <b>view</b> only. Everything in it is locked; only their MyFin can read it.</li></ol>
        <label class="check"><input type="checkbox" id="done"> <span>I've sent the code and shared the folder</span></label>`}</div>` : ''}
      <h2>Recent</h2>${list.length ? `<div class="card list">${list.slice(0, 60).map(row).join('')}</div>` : '<p class="small">Nothing yet. Tap Add expense after you pay for something.</p>'}
      <p class="small" style="margin-top:22px">Signed in as ${esc(A.who()?.username || 'your Microsoft account')}. The list above is kept on this phone; the locked copies are in your OneDrive.</p>
      <div class="btn-row"><button class="btn wide" id="leave">Leave companion mode</button></div></div>`, () => {
      $('#add').addEventListener('click', () => entrySheet(null, 'expense'));
      $('#inc').addEventListener('click', () => entrySheet(null, 'income'));
      $('#share')?.addEventListener('click', async () => { try { if (navigator.share) await navigator.share({ title: 'MyFin family code', text: code }); else { await navigator.clipboard.writeText(code); toast('Code copied'); } } catch { $('#code').select(); } });
      $('#done')?.addEventListener('change', (e) => { if (e.target.checked) { ls.set(K.shared, new Date().toISOString()); home(); } });
      view.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => entrySheet(items().find((x) => x.id === b.dataset.e && x.kind !== 'delete'))));
      $('#leave').addEventListener('click', leave);
    });
  }
  async function leave() {
    const waiting = items().filter((x) => !x._sync).length;
    if (!await ask({ title: 'Leave companion mode?', text: `${waiting ? `${waiting} entr${waiting > 1 ? 'ies have' : 'y has'} not been sent yet and will be lost. ` : ''}This phone forgets the pairing and its list, and signs out of Microsoft. Entries already sent stay in your OneDrive.`, ok: 'Leave', danger: true })) return;
    Object.values(K).forEach(ls.del); A.signOut(); location.replace(location.pathname);
  }

  await home();
  if (items().some((x) => !x._sync)) sync().then((left) => { if (left === 0) home(); }); else status('Up to date', 'saved');
}
