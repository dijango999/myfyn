// MyFin — phase 1: secure foundation.
import { CONFIG } from './config.js';
import * as A from './auth.js';
import * as V from './store.js';
import * as C from './crypto.js';
import { intro, press, enter, toastIn, sheetIn, sheetOut, motionOK } from './motion.js';
import * as M from './money.js';
import * as Q from './quick.js';
import * as Dev from './device.js';
import { install as installLife } from './life.js';
import { install as installFinance } from './finance.js';
import * as G from './gmail.js';
import * as MM from './monthmail.js';
import * as Comp from './companion.js';
import * as SEC from './sections.js';
import { install as installAI } from './ai.js';
import * as LK from './applock.js';
let GM_BACK = G.capture() || (() => { try { const b = sessionStorage.getItem('myfyn.back'); sessionStorage.removeItem('myfyn.back'); return b || ''; } catch { return ''; } })();   // returning from Google sign-in? remember to land on the inbox

const DEFAULT_HINT = 'Check your Gmail for the email "MyFin Recovery Code".';
const recoveryHint = () => V.keyring()?.recoveryHint || DEFAULT_HINT;

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const UI = { screen: null, settings: null, health: null, busy: false, seq: 0 };
const ICON = {
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M17 6l2 2M15 8l2 2"/></svg>',
  face: '<svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5a4 4 0 0 0 5 0"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18z"/></svg>',
  history: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
};
const when = (iso) => {
  if (!iso) return 'never';
  const d = new Date(iso), s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
const backupDate = (name) => { const m = name.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/); return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null; };

// ------------------------------------------------------------------ toast, status, sheet
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; toastIn(t); clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, 2600); }

const statusEl = $('#status');
V.on((type, d) => {
  if (type === 'status') {
    statusEl.className = `status show ${d.state}`;
    statusEl.textContent = { saving: 'Saving…', saved: 'Saved', error: 'Not saved · Retry', offline: 'Offline · not saved' }[d.state];
    statusEl.title = d.message || '';
    if (d.state === 'saved') setTimeout(() => { if (statusEl.classList.contains('saved')) statusEl.classList.remove('show'); }, 2200);
  }
  if (type === 'merged') toast('Merged with a newer copy from another device');
  if (type === 'locked') { closePin?.(); closePin = null; clearTimeout(hardT); HISTORY.length = 0; setChrome(false); show('unlock', {}, { push: false }); }
});
statusEl.addEventListener('click', async () => {
  if (!V.hasUnsaved()) return;
  try { await V.flush(); toast('Saved'); } catch (e) { toast(e.message); }
});
addEventListener('online', () => { if (V.hasUnsaved()) V.flush().catch(() => {}); });
addEventListener('offline', () => { statusEl.className = 'status show offline'; statusEl.textContent = 'Offline · not saved'; });
addEventListener('beforeunload', (e) => { if (V.hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });

function openSheet(html, bind) {
  const w = $('#sheet'), b = $('#sheetBody');
  b.innerHTML = html; w.hidden = false; sheetIn(b);
  b.querySelectorAll('button').forEach(press);
  bind?.(b);
  const first = b.querySelector('input, button'); first?.focus();
}
function closeSheet() { const w = $('#sheet'); sheetOut($('#sheetBody'), () => { w.hidden = true; $('#sheetBody').innerHTML = ''; }); }
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' && !UI.busy) closeSheet(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet').hidden && !UI.busy) closeSheet(); });

/** A confirmation inside the page (browser alert/confirm are not used). */
function ask({ title, text, ok = 'Continue', danger = false }) {
  return new Promise((resolve) => {
    openSheet(`<h2>${esc(title)}</h2><p class="lead">${esc(text)}</p><div class="btn-row"><button class="btn wide ${danger ? 'danger' : 'primary'}" data-r="1">${esc(ok)}</button><button class="btn wide" data-r="0">Cancel</button></div>`,
      (b) => b.addEventListener('click', (e) => { const r = e.target.closest('[data-r]'); if (r) { closeSheet(); resolve(r.dataset.r === '1'); } }));
  });
}

// ------------------------------------------------------------------ chrome
function setChrome(unlocked) {
  $('#tabs').hidden = !unlocked; $('#lockBtn').hidden = true; // no lock button: MyFin opens instantly on known devices
  $('#eye').hidden = !unlocked;
  $('#refreshBtn').setAttribute('aria-label', unlocked ? 'Refresh data' : 'Update app'); $('#refreshBtn').title = unlocked ? 'Get the latest data from OneDrive' : 'Update the app';
  AI?.setVisible(unlocked);
  $('#bellBtn').hidden = !unlocked; if (unlocked) updateBell();
  if (!unlocked) document.body.classList.remove('hide-amounts');
}
// No zooming (iPhone ignores user-scalable=no, so pinch is stopped here and double-tap by CSS touch-action; Mac: trackpad pinch and ⌘+/−/0).
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && ['+', '=', '-', '_', '0'].includes(e.key)) e.preventDefault(); });
// Wide screens list every section in the sidebar (hidden on phones, where More holds them).
$('#tabs').insertAdjacentHTML('beforeend', SEC.SECTIONS.map(([g, items]) => `<div class="side-h">${esc(g)}</div>${items.map(([k, label]) => `<button class="tab side" data-go="${k}">${SEC.ICONS[k]}<span>${esc(label)}</span></button>`).join('')}`).join(''));
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => show(t.dataset.go)));
$('#lockBtn').addEventListener('click', () => { UI.noQuick = true; V.lock(); });
// Notification center: dues, budgets and mismatches, worked out from your data each time a screen opens.
function updateBell() {
  if (!V.isUnlocked()) return;
  const n = FIN.api.notifications().filter((x) => x.tone !== 'info').length, b = $('#bellN');
  b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n);
  $('#bellBtn').setAttribute('aria-label', n ? `Notifications, ${n} need attention` : 'Notifications');
}
$('#bellBtn').addEventListener('click', () => {
  const list = FIN.api.notifications(), groups = [...new Set(list.map((x) => x.group))];
  openSheet(`<h2>Notifications</h2>${list.length ? groups.map((g) => `<h3 class="nt-h">${esc(g)}</h3><div class="card list">${list.map((x, i) => x.group === g ? `<button class="row" data-n="${i}"><span class="ic ${x.tone === 'info' ? '' : x.tone}">${x.tone === 'bad' ? '!' : x.tone === 'warn' ? '•' : 'i'}</span><span><b>${esc(x.title)}</b><span class="s">${esc(x.text)}</span></span><span class="end">${ICON.chev}</span></button>` : '').join('')}</div>`).join('')
    : '<p class="lead">All clear. Nothing due in the next 7 days, no budget over its limit, nothing that doesn\'t add up.</p>'}<div class="btn-row"><button class="btn wide" id="ntClose">Close</button></div>`, (b) => {
    b.querySelector('#ntClose').addEventListener('click', closeSheet);
    b.querySelectorAll('[data-n]').forEach((r) => r.addEventListener('click', () => { const x = list[+r.dataset.n]; closeSheet(); show(x.go, x.params || {}); }));
  });
});

// Refresh = get the latest data from OneDrive (and today's rates). Updating the app itself is in Settings.
// Before unlocking there is no data to refresh, so the same button offers the app update (in case a broken version
// stops you unlocking).
async function updateApp() {
  if (!await ask({ title: 'Update MyFin?', text: 'Loads the newest version of the app. You will sign in and unlock again.', ok: 'Update' })) return;
  if (V.isUnlocked() && V.hasUnsaved()) { try { await V.flush(); } catch { toast('Wait — changes are not saved yet.'); return; } }
  Q.updateApp();
}
$('#refreshBtn').addEventListener('click', async () => {
  if (!V.isUnlocked()) return updateApp();
  const b = $('#refreshBtn'); if (b.classList.contains('spin')) return;
  b.classList.add('spin');
  try {
    await V.reload(); FIN.refreshRates();
    let g = ''; if (G.connected()) { try { const n = await G.checkInto(V); g = n ? ` · ${n} new from Gmail` : ''; } catch (e) { g = ` · Gmail: ${e.message}`; } }
    await show(UI.screen || 'home', UI.params || {}, { push: false }); toast(`Up to date${g}`);
  }
  catch (e) { toast(e.message || 'Could not refresh.'); }
  finally { b.classList.remove('spin'); }
});
$('#eye').addEventListener('click', async () => {
  const on = !document.body.classList.contains('hide-amounts');
  document.body.classList.toggle('hide-amounts', on);
  $('#eye').setAttribute('aria-label', on ? 'Show amounts' : 'Hide amounts');
});
document.querySelectorAll('.icon-btn, .tab').forEach(press);

function applySettings() {
  const p = UI.settings || {};
  if (p.theme && p.theme !== 'system') document.documentElement.dataset.theme = p.theme; else delete document.documentElement.dataset.theme;
  document.body.classList.toggle('hide-amounts', !!p.hideAmounts);
  M.setNumberFormat(p.numberFormat);
}

// ------------------------------------------------------------------ inactivity lock
let idleT = null, hiddenAt = 0;
const lockMinutes = () => +(UI.settings?.lockMinutes || CONFIG.lockAfterMinutes);
let closePin = null, hardT = null;
/** With a quick PIN set the screen is covered by the PIN pad; otherwise (or after 30 min) the vault locks fully. */
function autoLock() {
  if (V.isUnlocked() && V.settings().appLock) return lockGate();
  return; // without a passcode MyFin opens instantly on known devices
  if (!V.isUnlocked() || UI.quick) return;
  if (!Q.hasPin()) return V.lock();
  if (closePin) return;
  clearTimeout(idleT);
  closePin = Q.showPinLock({ mark: 'assets/mark.png', onUnlock: async (pin) => { closePin = null; clearTimeout(hardT); armIdle(); if (pin && !(await Dev.has())) Dev.save(V.dataKeyRaw(), pin).catch(() => {}); }, onFail: (why) => { closePin = null; UI.noPad = true; if (why) Dev.clear(); V.lock(); } });
  clearTimeout(hardT); hardT = setTimeout(() => V.lock(), 30 * 60e3);
}
function armIdle() { clearTimeout(idleT); if (V.isUnlocked() && !closePin) idleT = setTimeout(() => { if (!V.hasUnsaved()) autoLock(); else armIdle(); }, lockMinutes() * 60e3); }
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, armIdle, { passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (V.isUnlocked() && hiddenAt && Date.now() - hiddenAt > CONFIG.lockWhenHiddenSeconds * 1000) autoLock();
});

// App lock: passcode (same on all devices) and Face ID / Touch ID (per device). A screen lock over the open vault.
let gating = null;
function lockGate() {
  const lock = V.settings().appLock; if (!lock) return Promise.resolve();
  // A 6-digit passcode from before 0.10.0 still opens MyFin; right after, MyFin asks once for a new 4-digit one.
  return (gating ||= LK.gate({ lock, mark: 'assets/mark.png', onForgot: forgotPasscode }).then(() => { gating = null; armIdle(); if (LK.lenOf(lock) !== 4 && !sessionStorage.getItem('myfyn.pc4')) { sessionStorage.setItem('myfyn.pc4', '1'); setTimeout(() => passcodeSheet(false, true), 600); } }));
}
async function forgotPasscode() {
  if (!await ask({ title: 'Forgot your passcode?', text: 'Sign in to Microsoft again (with your password and two-step check) and then choose a new passcode.', ok: 'Sign out and sign in again' })) return;
  try { localStorage.setItem('myfyn.lockReset', '1'); } catch {}
  await Dev.clear(); await Dev.openClear(); V.lock(); A.signOut({ everywhere: true });
}
function passcodeSheet(first = false, upgrade = false) {
  openSheet(`<h2>${upgrade ? 'Choose a 4-digit passcode' : first ? 'Choose a new passcode' : V.settings().appLock ? 'Change passcode' : 'Set a passcode'}</h2>${upgrade ? '<p class="small">Passcodes are now 4 digits. Your 6-digit one keeps working until you save a new one here.</p>' : ''}
    <p class="lead">4 digits. MyFin asks for it when it opens and after a minute away, on every device. Bitwarden can save it for you.</p>
    <form id="pcf"><input type="text" name="username" autocomplete="username" value="MyFin" hidden>
    <div class="field"><label for="pc1">New passcode</label><input id="pc1" class="pin-in" type="password" autocomplete="new-password" inputmode="numeric" pattern="[0-9]*" maxlength="4"></div>
    <div class="field"><label for="pc2">Again</label><input id="pc2" class="pin-in" type="password" autocomplete="new-password" inputmode="numeric" pattern="[0-9]*" maxlength="4"></div>
    <p class="err" id="pcerr" role="alert"></p>
    <div class="btn-row"><button class="btn primary wide" id="pcok" type="submit">Save passcode</button><button class="btn wide" id="pcno" type="button">Cancel</button></div></form>`,
  (b) => {
    b.querySelector('#pcf').addEventListener('submit', (e) => e.preventDefault());
    b.querySelector('#pc1').focus();
    b.querySelector('#pcno').addEventListener('click', closeSheet);
    b.querySelector('#pcok').addEventListener('click', async () => {
      const a = b.querySelector('#pc1').value, c = b.querySelector('#pc2').value, err = b.querySelector('#pcerr');
      if (!LK.valid(a)) { err.textContent = 'Use exactly 4 digits.'; return; }
      if (a !== c) { err.textContent = 'The two passcodes are different.'; return; }
      try { await V.setSetting('appLock', await LK.make(a)); UI.settings = V.settings(); closeSheet(); toast('Passcode is on, on all your devices'); if (UI.screen === 'security') show('security'); }
      catch (e) { err.textContent = e.message; }
    });
  });
}

// ------------------------------------------------------------------ screens
const HISTORY = [];
const TAB_OF = { account: 'accounts', 'acct-edit': 'accounts', loan: 'accounts', plan: 'more', reports: 'more', categories: 'more', security: 'more', settings: 'more', bills: 'more', bill: 'more', claims: 'more', zakat: 'more', zrec: 'more', services: 'more', props: 'more', prop: 'more', vehicles: 'more', vehicle: 'more', edu: 'more', child: 'more', import: 'more', imported: 'more', inbox: 'more', family: 'more', calendar: 'more', health: 'more' };
async function show(name, params = {}, { push = true } = {}) {
  if (push && UI.screen && UI.screen !== name) HISTORY.push([UI.screen, UI.params]);
  if (HISTORY.length > 30) HISTORY.shift();
  UI.screen = name; UI.params = params; const seq = ++UI.seq;
  clearTimeout(UI.bellT); UI.bellT = setTimeout(() => (window.requestIdleCallback || setTimeout)(updateBell), 600);
  const tab = TAB_OF[name] || name;
  const sec = SEC.PARENT[name] || name;
  document.querySelectorAll('.tab').forEach((t) => { if (t.classList.contains('side') ? t.dataset.go === sec : t.dataset.go === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  let html;
  try { html = await (SCREENS[name] || FIN.screens[name] || LIFE.screens[name])(params); }
  catch (e) { html = `<div class="card"><b class="bad">Couldn't open this screen</b><p class="small">${esc(e.message)}</p></div>`; }
  if (seq !== UI.seq) return; // a newer navigation won
  view.innerHTML = html;
  view.querySelectorAll('.btn, button.row, .seg button, .chip, .tile, .link, .bud').forEach(press);
  if (BIND[name]) BIND[name](params); else (FIN.binds[name] || LIFE.binds[name])?.(view, params);
  enter(view);
  scrollTo({ top: 0 }); const vw = document.getElementById('view'); if (vw) vw.scrollTop = 0;
}
function back() { const prev = HISTORY.pop(); if (prev) show(prev[0], prev[1], { push: false }); else show('home', {}, { push: false }); }
function roll(el) {
  if (!el || !motionOK()) return;
  const target = +el.dataset.roll, cur = el.dataset.cur, o = { v: 0 };
  window.gsap.to(o, { v: target, duration: 1.4, ease: 'power3.out', onUpdate: () => { el.innerHTML = M.fmtHTML(Math.round(o.v), cur); } });
}

const passwordRules = (pw) => {
  const n = pw.length, kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w\s]/].filter((r) => r.test(pw)).length;
  const score = n < 12 ? Math.min(1, n / 24) : Math.min(4, 1 + Math.floor((n - 12) / 4) + (kinds >= 3 ? 1 : 0));
  return { ok: n >= 12, score, label: n < 12 ? `${12 - n} more characters needed` : ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'][score] };
};

const SCREENS = {
  needClient: () => `
    <h1>Connect MyFin to Microsoft</h1>
    <p class="lead">MyFin needs its own Microsoft app registration so it can reach only <b>OneDrive › Apps › MyFyn</b>. Paste its Application (client) ID once on this device.</p>
    <div class="field"><label for="cid">Application (client) ID</label><input id="cid" autocomplete="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000"></div>
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="save">Save and continue</button></div>`,

  welcome: ({ error } = {}) => `
    <div class="center">
      <svg viewBox="0 0 120 120" width="76" height="76" aria-hidden="true"><circle cx="60" cy="60" r="46" class="b-ring"/><path d="M36 72 L52 56 L64 66 L84 44" class="b-rise"/></svg>
      <h1 style="margin:0">Your money. In focus.</h1>
      <p class="lead" style="margin:0 auto">Everything is encrypted on this device before it reaches your OneDrive. Microsoft can't read it, and neither can anyone else.</p>
      <p class="err">${esc(error || '')}</p>
      <button class="btn primary wide" id="signin" style="max-width:340px">Sign in with Microsoft</button>
      <p class="small">MyFin can only open its own folder: OneDrive › Apps › MyFyn.</p>
    </div>`,

  connecting: ({ text } = {}) => `<div class="center"><span class="spin gold"></span><p class="small">${esc(text || 'Opening your vault…')}</p></div>`,

  create1: () => `
    <div class="steps"><i class="on"></i><i></i><i></i></div>
    <h1>Create your master password</h1>
    <p class="lead">It unlocks MyFin on every device. It is not your Microsoft password and it is never sent anywhere.</p>
    <div class="field"><label for="pw1">Master password</label><input id="pw1" type="password" autocomplete="new-password" minlength="12"><div class="meter"><i id="meter"></i></div><span class="hint" id="pwhint">At least 12 characters. A short sentence works well.</span></div>
    <div class="field"><label for="pw2">Type it again</label><input id="pw2" type="password" autocomplete="new-password"></div>
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="next" disabled>Continue</button></div>`,

  create2: ({ rk }) => `
    <div class="steps"><i class="on"></i><i class="on"></i><i></i></div>
    <h1>Save your recovery key</h1>
    <p class="lead">If you forget the master password, this key is the only other way in. Write it on paper or keep it in a password manager — <b>not</b> in OneDrive or your Microsoft account.</p>
    <div class="rkey" id="rk">${rk.split('-').map((g) => `<span>${g}</span>`).join('')}</div>
    <div class="btn-row"><button class="btn wide" id="copy">Copy key</button></div>
    <label class="check"><input type="checkbox" id="saved"> <span>I've stored it somewhere safe. If I lose both the password and this key, my data cannot be recovered by anyone.</span></label>
    <div class="btn-row"><button class="btn primary wide" id="next" disabled>Continue</button></div>`,

  create3: () => `
    <div class="steps"><i class="on"></i><i class="on"></i><i class="on"></i></div>
    <h1>Check your recovery key</h1>
    <p class="lead">Type the <b>last group</b> of 4 characters to show you have it.</p>
    <div class="field"><label for="last">Last group</label><input id="last" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" style="font:600 22px ui-monospace,monospace;letter-spacing:.2em;text-align:center"></div>
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="create">Create my encrypted vault</button><button class="btn wide" id="back">Show the key again</button></div>`,

  unlock: async () => `
    <div class="opening center" style="min-height:40vh"><span class="spin"></span><p class="small">Opening MyFin…</p></div>
    <div class="keyform">
    <div class="center" style="min-height:40vh">
      <span class="icon-btn" style="width:64px;height:64px;border-radius:20px">${ICON.key}</span>
      <h1 style="margin:0">Set up this device</h1>
      <p class="lead" style="margin:0 auto">MyFin opens straight away on devices it knows. To add this one, enter your recovery key once.</p>
      <p class="small" style="margin:0 auto">${esc(A.who()?.username || '')}</p>
    </div>
    <input type="text" name="username" value="MyFin vault" autocomplete="username" tabindex="-1" aria-hidden="true" style="position:absolute;opacity:0;height:0;width:0;pointer-events:none">
    <div class="field"><label for="pw">Recovery key</label><input id="pw" type="password" autocomplete="current-password" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-…"><span class="hint">${esc(recoveryHint())} Your old master password works here too.</span></div>
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="go">Open MyFin</button></div></div>`,

  recover: () => `
    <h1>Unlock with your recovery key</h1>
    <p class="lead">Enter the 12 groups of 4 characters. You'll then choose a new master password.</p>
    <div class="hintbox">${ICON.key}<span><b>Where is it?</b> ${esc(recoveryHint())}</span></div>
    <div class="field"><label for="rk">Recovery key</label><input id="rk" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-…" style="font:600 16px ui-monospace,monospace"></div>
    <div class="field"><label for="np1">New master password</label><input id="np1" type="password" autocomplete="new-password"><div class="meter"><i id="meter"></i></div><span class="hint" id="pwhint">At least 12 characters.</span></div>
    <div class="field"><label for="np2">Type it again</label><input id="np2" type="password" autocomplete="new-password"></div>
    <p class="err" id="err"></p>
    <div class="btn-row"><button class="btn primary wide" id="go">Unlock and set password</button><button class="btn wide" id="back">Back</button></div>`,

  security: async () => {
    const h = UI.health = await V.health();
    const backups = await V.listBackups().catch(() => []);
    const bio = await C.bioAvailable();
    const logs = V.securityLog().slice(0, 12);
    return `
    <h1>Security</h1>
    <p class="lead">MyFin opens with your Microsoft sign-in alone, on any device. Your files in OneDrive stay encrypted, but anyone who can sign in to your Microsoft account can open MyFin: keep that account's password strong and two-step verification on.</p>
    <div class="card list">
      <button class="row" data-act="rk-check"><span class="ic ${h.recoveryConfirmed ? 'ok' : 'warn'}">${ICON.check}</span><span><b>Check recovery key</b><span class="s">${h.recoveryConfirmed ? `Last confirmed ${when(h.recoveryConfirmed)}` : 'Not confirmed'}</span></span><span class="end">${ICON.chev}</span></button>
      <button class="row" data-act="rk-hint"><span class="ic">${ICON.history}</span><span><b>Recovery key reminder</b><span class="s">${esc(recoveryHint())}</span></span><span class="end">${ICON.chev}</span></button>
      <button class="row" data-act="rk-new"><span class="ic">${ICON.key}</span><span><b>Make a new recovery key</b><span class="s">The old key stops working</span></span><span class="end">${ICON.chev}</span></button>
    </div>
    <h2>App lock</h2>
    <div class="card list">
      <button class="row" data-act="pc-set"><span class="ic ${UI.settings?.appLock ? 'ok' : 'warn'}">${ICON.key}</span><span><b>${UI.settings?.appLock ? 'Change passcode' : 'Set a passcode'}</b><span class="s">${UI.settings?.appLock ? 'On, on all your devices. Asked when MyFin opens and after a minute away' : 'Off: anyone holding your phone or Mac can open MyFin'}</span></span><span class="end">${ICON.chev}</span></button>
      ${UI.settings?.appLock && LK.bioCan() ? `<button class="row" data-act="bio-tog"><span class="ic ${LK.bioOn() ? 'ok' : ''}">${ICON.check}</span><span><b>${LK.bioOn() ? `${LK.bioName()} is on for this device` : `Use ${LK.bioName()} on this device`}</b><span class="s">${LK.bioOn() ? 'Tap to turn off. The passcode always works too' : 'Unlock with a passkey (saved in iCloud Keychain or Bitwarden)'}</span></span><span class="end">${ICON.chev}</span></button>` : ''}
      ${UI.settings?.appLock ? `<button class="row" data-act="pc-off"><span class="ic bad">${ICON.out}</span><span><b>Turn passcode off</b><span class="s">On all devices</span></span><span class="end">${ICON.chev}</span></button>` : ''}
    </div>
    <h2>This device</h2>
    <div class="card list"><button class="row" data-act="forget"><span class="ic bad">${ICON.out}</span><span><b>Forget this device</b><span class="s">Clears what this device remembers; it opens again after the Microsoft sign-in</span></span><span class="end">${ICON.chev}</span></button></div>
    <h2>Backups</h2>
    <p class="small">Encrypted copies in OneDrive › Apps › MyFyn › backups, made daily. ${CONFIG.keepBackups} are kept. Once a month, copy the newest one into your OneDrive Personal Vault.</p>
    <div class="card list">
      <button class="row" data-act="backup"><span class="ic">${ICON.plus}</span><span><b>Back up now</b><span class="s">${h.lastBackup ? `Last ${when(h.lastBackup)}` : 'No backups yet'}</span></span><span class="end">${ICON.chev}</span></button>
      ${backups.slice(0, 8).map((b) => { const d = backupDate(b.name); return `<button class="row" data-act="restore" data-name="${esc(b.name)}"><span class="ic">${ICON.history}</span><span><b>${d ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : esc(b.name)}</b><span class="s">${(b.size / 1024).toFixed(1)} KB · tap to check or restore</span></span><span class="end">${ICON.chev}</span></button>`; }).join('')}
    </div>
    <h2>Activity</h2>
    <div class="card list">${logs.length ? logs.map((l) => `<div class="row"><span class="ic">${ICON.shield}</span><span><b>${esc(l.text)}</b><span class="s">${esc(l.device)} · ${when(l.at)}</span></span><span></span></div>`).join('') : '<p class="small">No activity yet.</p>'}</div>
    <h2>Account</h2>
    <div class="card list">
      <div class="row"><span class="ic">${ICON.user}</span><span><b>${esc(A.who()?.name || 'Microsoft account')}</b><span class="s">${esc(A.who()?.username || '')}</span></span><span></span></div>
      <button class="row" data-act="signout"><span class="ic bad">${ICON.out}</span><span><b>Sign out</b><span class="s">Locks MyFin and ends the Microsoft session on this device</span></span><span class="end">${ICON.chev}</span></button>
    </div>`;
  },

  settings: () => {
    const p = UI.settings || {};
    const seg = (key, opts) => `<div class="seg" data-key="${key}">${opts.map(([v, l]) => `<button aria-pressed="${String(p[key] ?? '') === String(v)}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const cur = ['AED', 'INR', 'USD', 'EUR', 'GBP', 'SAR', 'QAR', 'OMR', 'KWD', 'BHD'];
    const sel = (key) => `<select id="${key}">${cur.map((c) => `<option ${p[key] === c ? 'selected' : ''}>${c}</option>`).join('')}</select>`;
    const sample = (fmt) => new Intl.NumberFormat(fmt === 'indian' ? 'en-IN' : 'en-US').format(1234567.5);
    return `
    <h1>Settings</h1>
    <p class="lead">Saved to your encrypted vault, so every device follows them.</p>
    <div class="card">
      <div class="field"><label for="primaryCurrency">Main currency</label>${sel('primaryCurrency')}</div>
      <div class="field"><label for="secondaryCurrency">Second currency</label>${sel('secondaryCurrency')}</div>
      <div class="field"><label>Number format</label>${seg('numberFormat', [['international', sample('international')], ['indian', sample('indian')]])}</div>
    </div>
    <div class="card">
      <div class="field"><label>Theme</label>${seg('theme', [['system', 'Auto'], ['dark', 'Dark'], ['light', 'Light']])}</div>
      <div class="field"><label>Hide amounts when opening</label>${seg('hideAmounts', [['false', 'Show'], ['true', 'Hide']])}</div>
      <div class="field"><label>Lock after</label>${seg('lockMinutes', [['1', '1 min'], ['5', '5 min'], ['10', '10 min'], ['15', '15 min']])}</div>
    </div>
    <div class="card"><div class="field"><label>Email me a statement every month</label><div class="seg" data-key="monthMail"><button aria-pressed="${p.monthMail !== false}" data-v="true">On</button><button aria-pressed="${p.monthMail === false}" data-v="false">Off</button></div></div>
      <p class="small">The first time MyFin opens in a new month, it emails last month's statement to your own Gmail (Gmail must be connected).${p.monthMailDone ? ` Last sent: ${esc(M.monthLabel(p.monthMailDone, { month: 'long' }))}.` : ''}</p>
      <div class="btn-row"><button class="btn sm" id="mmSend">Send last month's statement now</button></div></div>
    <div class="card"><div class="gh"><span><b>App version</b><span class="small" style="display:block">MyFin ${CONFIG.version}</span></span><button class="btn sm" id="updateApp">Update app</button></div>
      <p class="small" style="margin:8px 0 0">Loads the newest version of MyFin. Your data stays in OneDrive; you unlock again afterwards.</p></div>`;
  },
};

// ------------------------------------------------------------------ behaviour per screen
const draft = {}; // create flow, memory only
const BIND = {
  needClient() {
    $('#save').addEventListener('click', () => {
      const v = $('#cid').value.trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) { $('#err').textContent = 'That doesn\'t look like a client ID (8-4-4-4-12 characters).'; return; }
      A.setClientId(v); show('welcome');
    });
  },
  welcome() { $('#signin').addEventListener('click', () => A.signIn().catch((e) => show('welcome', { error: e.message }))); },

  create1() {
    const p1 = $('#pw1'), p2 = $('#pw2'), next = $('#next');
    const upd = () => {
      const r = passwordRules(p1.value), m = $('#meter');
      m.style.width = `${p1.value ? Math.max(8, r.score * 25) : 0}%`; m.style.background = !r.ok ? 'var(--red)' : r.score >= 3 ? 'var(--emerald-2)' : 'var(--gold)';
      $('#pwhint').textContent = p1.value ? r.label : 'At least 12 characters. A short sentence works well.';
      next.disabled = !(r.ok && p1.value === p2.value);
      $('#err').textContent = p2.value && p1.value !== p2.value ? 'The two passwords are different.' : '';
    };
    p1.addEventListener('input', upd); p2.addEventListener('input', upd);
    next.addEventListener('click', () => { draft.pw = p1.value; draft.rk ||= C.newRecoveryKey(); show('create2', { rk: draft.rk }); });
  },
  create2() {
    $('#copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(draft.rk); toast('Copied — paste it into your password manager'); } catch { toast('Copy blocked — write it down instead'); } });
    $('#saved').addEventListener('change', (e) => { $('#next').disabled = !e.target.checked; });
    $('#next').addEventListener('click', () => show('create3'));
  },
  create3() {
    $('#back').addEventListener('click', () => show('create2', { rk: draft.rk }));
    $('#create').addEventListener('click', async () => {
      const last = draft.rk.split('-').at(-1), typed = C.normaliseRecoveryKey(`${draft.rk.split('-').slice(0, -1).join('-')}-${$('#last').value}`);
      if (!typed || typed.split('-').at(-1) !== last) { $('#err').textContent = 'That is not the last group of your recovery key.'; return; }
      await busy('Encrypting your new vault…', async () => {
        await V.createVault(draft.pw, draft.rk);
        draft.pw = draft.rk = null;
        await afterUnlock(true);
      }, 'create3');
    });
  },
  unlock() {
    const go = async () => {
      const v = $('#pw').value.trim(); if (!v) { $('#err').textContent = 'Enter your recovery key.'; return; }
      const isKey = /^[A-Z0-9]{4}(-?[A-Z0-9]{4}){11}$/i.test(v.replace(/\s+/g, ''));
      await busy('Opening…', async () => {
        if (isKey) await V.unlockWithRecovery(v.replace(/\s+/g, '').toUpperCase()); else await V.unlockWithPassword(v);
        await afterUnlock();
      }, 'unlock');
    };
    $('#go').addEventListener('click', go);
    $('#pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    if (UI.noQuick) document.body.classList.add('needs-key'); else document.body.classList.remove('needs-key');
    const manual = UI.noQuick; // stays set until the next successful open (afterUnlock clears it)
    if (!manual) (async () => {
      // 1) this device remembers the key  2) the vault opens with the Microsoft sign-in alone
      if (await Dev.openHas()) {
        try { await V.unlockWithDeviceKey(await Dev.openKey()); UI.quick = true; await afterUnlock(); return; } catch { await Dev.openClear(); }
      }
      try { if (!V.keyring()) await V.loadKeyring(); } catch {}
      if (V.accountOpenOn()) {
        try { await V.unlockWithAccount(); await afterUnlock(); return; } catch (e) { const el = $('#err'); if (el) el.textContent = e.message; }
      }
      document.body.classList.add('needs-key');
    })();
  },
  recover() {
    const n1 = $('#np1'), n2 = $('#np2');
    n1.addEventListener('input', () => { const r = passwordRules(n1.value), m = $('#meter'); m.style.width = `${n1.value ? Math.max(8, r.score * 25) : 0}%`; m.style.background = r.ok ? 'var(--emerald-2)' : 'var(--red)'; $('#pwhint').textContent = n1.value ? r.label : 'At least 12 characters.'; });
    $('#back').addEventListener('click', () => show('unlock'));
    $('#go').addEventListener('click', async () => {
      if (!C.normaliseRecoveryKey($('#rk').value)) { $('#err').textContent = 'The recovery key has 12 groups of 4 characters.'; return; }
      if (!passwordRules(n1.value).ok || n1.value !== n2.value) { $('#err').textContent = 'Choose a new password of at least 12 characters and type it twice.'; return; }
      const rk = $('#rk').value, np = n1.value;
      await busy('Checking your recovery key…', async () => {
        await V.unlockWithRecovery(rk);
        await V.resetPassword(np);
        await afterUnlock();
        toast('New master password set');
      }, 'recover');
    });
  },
  security() {
    view.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]?.(b)));
  },
  settings() {
    $("#updateApp")?.addEventListener("click", updateApp);
    $('#mmSend')?.addEventListener('click', async (e) => {
      if (!G.connected()) { toast('Connect Gmail first (More › Connected services).'); return; }
      e.target.disabled = true; e.target.textContent = 'Sending…';
      try { const to = await MM.maybeSend(V, FIN.api, { force: true }); toast(`Statement for ${M.monthLabel(MM.lastMonth(), { month: 'long' })} sent to ${to}`); show('settings', {}, { push: false }); }
      catch (er) { toast(er.message); e.target.disabled = false; e.target.textContent = "Send last month's statement now"; }
    });
    const save = async (key, value) => {
      if (String(UI.settings?.[key]) === String(value)) return;
      try {
        await V.setSetting(key, value);
        UI.settings = V.settings(); applySettings(); armIdle();
      } catch (e) { toast(e.message); show('settings'); }
    };
    view.querySelectorAll('.seg').forEach((s) => s.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      s.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const v = b.dataset.v; save(s.dataset.key, v === 'true' ? true : v === 'false' ? false : v);
    }));
    view.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => save(s.id, s.value)));
  },
};

const FIN = installFinance({ V, show, openSheet, closeSheet, toast, esc, ICON, ask, UI, who: A.who, back, roll });
const LIFE = installLife({ V, show, openSheet, closeSheet, toast, esc, ICON, ask, UI, back }, FIN.api);
var AI = installAI({ V, fin: FIN.api, esc, ICON });

async function busy(text, fn, back) {
  UI.busy = true;
  const err = $('#err');
  view.querySelectorAll('button, input').forEach((x) => { x.disabled = true; });
  const btn = view.querySelector('.btn.primary'); const label = btn?.innerHTML;
  if (btn) btn.innerHTML = `<span class="spin"></span> ${esc(text)}`;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30))); // let the spinner paint before heavy key work
  try { await fn(); }
  catch (e) {
    if (UI.screen === back) {
      view.querySelectorAll('button, input').forEach((x) => { x.disabled = false; });
      if (btn) btn.innerHTML = label;
      if (err) err.textContent = e.message; else toast(e.message);
    } else toast(e.message);
  } finally { UI.busy = false; }
}

function pinSheet(intro = false) {
  Q.markAsked();
  openSheet(`<h2>${intro ? 'Set a quick PIN?' : 'Quick PIN'}</h2><p class="lead">${intro ? 'You typed the master password once. With a 4-digit PIN, MyFin opens on this phone without it from now on.' : 'Choose 4 digits.'}</p>
    <div class="field"><label for="pn1">PIN</label><input class="pin-in" id="pn1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></div>
    <div class="field"><label for="pn2">Again</label><input class="pin-in" id="pn2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></div><p class="err" id="pnerr"></p>
    <div class="btn-row"><button class="btn primary wide" id="pdo">Save PIN</button><button class="btn wide" id="px">${intro ? 'Not now' : 'Cancel'}</button></div>`, (b) => {
    $('#px', b).addEventListener('click', closeSheet);
    $('#pdo', b).addEventListener('click', async () => {
      const a = $('#pn1', b).value, c = $('#pn2', b).value;
      if (!Q.validPin(a)) { $('#pnerr', b).textContent = 'Use exactly 4 digits.'; return; }
      if (a !== c) { $('#pnerr', b).textContent = 'The two PINs differ.'; return; }
      await Q.setPin(a); await Dev.save(V.dataKeyRaw(), a); closeSheet(); toast('PIN is on for this device'); if (UI.screen === 'security') show('security');
    });
  });
}

async function quickOpenOn() {
  try { localStorage.removeItem('myfyn.quickOff'); if (!await Dev.openHas()) await Dev.openSave(V.dataKeyRaw()); UI.quick = true; } catch {}
}
async function afterUnlock(first = false) {
  UI.noQuick = false;
  if (!UI.quick) quickOpenOn();
  V.enableAccountOpen().catch(() => {});   // from now on, every device opens with the Microsoft sign-in alone
  UI.settings = V.settings();
  let reset = false; try { reset = localStorage.getItem('myfyn.lockReset') === '1'; localStorage.removeItem('myfyn.lockReset'); } catch {}
  if (UI.settings.appLock && !reset) await lockGate();
  applySettings(); setChrome(true); armIdle();
  if (reset) passcodeSheet(true);
  await show(GM_BACK || 'home'); GM_BACK = '';
  if (first) toast('Your encrypted vault is ready');
  V.dailyBackup().then((f) => f && show(UI.screen === 'security' ? 'security' : UI.screen)).catch(() => {});
  // Check Gmail for new bills as soon as MyFin opens (only while the Gmail sign-in is still valid).
  // Back from Google's sign-in with a code: finish it (keeps Gmail signed in), then check Gmail.
  try { if (await G.finishSignIn()) toast('Gmail connected. It stays signed in.'); } catch (e) { toast(`Gmail: ${e.message}`); }
  if (!V.settings().gmailClientSecret && V.settings().gmailClientId) G.loadFromDrive().catch(() => {});
  if (G.connected()) MM.maybeSend(V, FIN.api).then((to) => { if (to) toast(`Last month's statement emailed to ${to}`); }).catch((e) => { if (/allowed MyFin to send|Reconnect/.test(e.message)) toast(`Monthly statement: ${e.message}`); });
  if (G.connected()) G.checkInto(V).then((n) => { if (n) { toast(`${n} new from Gmail`); if (['home', 'inbox'].includes(UI.screen)) show(UI.screen, UI.params || {}, { push: false }); } }).catch(() => {});
}

// ------------------------------------------------------------------ actions (security screen)
const actions = {
  lock: () => { UI.noQuick = true; V.lock(); },
  async 'quick-tog'() {
    if (UI.quick) { try { localStorage.setItem('myfyn.quickOff', '1'); } catch {} await Dev.openClear(); UI.quick = false; toast('Quick open is off. The master password is needed next time.'); }
    else { try { localStorage.removeItem('myfyn.quickOff'); } catch {} await Dev.openSave(V.dataKeyRaw()); UI.quick = true; toast('Quick open is on for this device'); }
    show('security');
  },
  'pin-set'() { pinSheet(); },
  async forget() {
    if (!await ask({ title: 'Forget this device?', text: 'MyFin will need your recovery key to open here again. Your data in OneDrive is not touched.', ok: 'Forget', danger: true })) return;
    try { await V.flush(); } catch {}
    await Dev.openClear(); await Dev.clear(); Q.clearPin(); UI.quick = false; UI.noQuick = true; V.lock();
  },
  async 'pin-off'() { if (await ask({ title: 'Turn PIN off?', text: 'The master password (or Face ID) will be needed after each pause.', ok: 'Turn off', danger: true })) { Q.clearPin(); await Dev.clear(); toast('PIN is off'); show('security'); } },
  async backup() {
    try { await V.backupNow('manual'); toast('Backup saved'); show('security'); } catch (e) { toast(e.message); }
  },
  async restore(b) {
    const name = b.dataset.name;
    openSheet(`<h2>Checking backup…</h2><p class="small"><span class="spin"></span></p>`);
    let snap; try { snap = await V.inspectBackup(name); } catch (e) { $('#sheetBody').innerHTML = `<h2>Backup can't be used</h2><p class="lead bad">${esc(e.message)}</p><div class="btn-row"><button class="btn wide" id="x">Close</button></div>`; $('#x').addEventListener('click', closeSheet); return; }
    const count = Object.values(snap.files).reduce((n, d) => n + Object.keys(d.records || {}).length, 0);
    $('#sheetBody').innerHTML = `<h2>Backup from ${esc(new Date(snap.created).toLocaleString())}</h2>
      <div class="list"><div class="row"><span class="ic ok">${ICON.check}</span><span><b>Integrity check passed</b><span class="s">Decrypted and unaltered</span></span><span></span></div>
      <div class="row"><span class="ic">${ICON.history}</span><span><b>${Object.keys(snap.files).length} documents · ${count} records</b><span class="s">Made on ${esc(snap.device)} (${esc(snap.reason)})</span></span><span></span></div></div>
      <p class="small">Restoring replaces what is in MyFin now. A backup of the current state is taken first, so this can be undone.</p>
      <div class="btn-row"><button class="btn primary wide" id="do">Restore this backup</button><button class="btn wide" id="x">Cancel</button></div>`;
    $('#sheetBody').querySelectorAll('button').forEach(press);
    $('#x').addEventListener('click', closeSheet);
    $('#do').addEventListener('click', async () => {
      UI.busy = true; $('#do').innerHTML = '<span class="spin"></span> Restoring…'; $('#do').disabled = true;
      try { await V.restoreBackup(name); UI.settings = V.settings(); applySettings(); closeSheet(); toast('Backup restored'); show('security'); }
      catch (e) { toast(e.message); closeSheet(); } finally { UI.busy = false; }
    });
  },
  pw() {
    openSheet(`<h2>Change master password</h2>
      <div class="field"><label for="cp">Current password</label><input id="cp" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="n1">New password</label><input id="n1" type="password" autocomplete="new-password"><span class="hint">At least 12 characters.</span></div>
      <div class="field"><label for="n2">Type it again</label><input id="n2" type="password" autocomplete="new-password"></div>
      <p class="err" id="perr"></p><div class="btn-row"><button class="btn primary wide" id="do">Change password</button><button class="btn wide" id="x">Cancel</button></div>`, (b) => {
      $('#x', b).addEventListener('click', closeSheet);
      $('#do', b).addEventListener('click', async () => {
        const n1 = $('#n1', b).value;
        if (!passwordRules(n1).ok || n1 !== $('#n2', b).value) { $('#perr', b).textContent = 'Choose at least 12 characters and type it twice.'; return; }
        UI.busy = true; $('#do', b).innerHTML = '<span class="spin"></span> Changing…';
        await new Promise((r) => setTimeout(r, 30));
        try { await V.changePassword($('#cp', b).value, n1); closeSheet(); toast('Master password changed'); show('security'); }
        catch (e) { $('#perr', b).textContent = e.message; $('#do', b).textContent = 'Change password'; } finally { UI.busy = false; }
      });
    });
  },
  'rk-check'() {
    openSheet(`<h2>Check your recovery key</h2><p class="lead">Type the whole key. It's checked on this device only.</p>
      <div class="field"><input id="k" autocomplete="off" autocapitalize="characters" spellcheck="false" style="font:600 16px ui-monospace,monospace" placeholder="XXXX-XXXX-…"></div>
      <p class="err" id="kerr"></p><div class="btn-row"><button class="btn primary wide" id="do">Check</button><button class="btn wide" id="x">Cancel</button></div>`, (b) => {
      $('#x', b).addEventListener('click', closeSheet);
      $('#do', b).addEventListener('click', async () => {
        try { if (await V.verifyRecoveryKey($('#k', b).value)) { closeSheet(); toast('Recovery key is correct'); show('security'); } else $('#kerr', b).textContent = 'That key does not match this vault.'; }
        catch (e) { $('#kerr', b).textContent = e.message; }
      });
    });
  },
  'rk-hint'() {
    openSheet(`<h2>Recovery key reminder</h2><p class="lead">Shown whenever MyFin asks for your recovery key. Say <b>where</b> it is, never the key itself.</p>
      <div class="field"><input id="h" maxlength="140" value="${esc(recoveryHint())}"></div><p class="err" id="herr"></p>
      <div class="btn-row"><button class="btn primary wide" id="do">Save</button><button class="btn wide" id="x">Cancel</button></div>`, (b) => {
      $('#x', b).addEventListener('click', closeSheet);
      $('#do', b).addEventListener('click', async () => {
        const v = $('#h', b).value.trim();
        if (C.normaliseRecoveryKey(v) || /[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/i.test(v)) { $('#herr', b).textContent = 'That looks like the key itself — write only where it is kept.'; return; }
        try { await V.setRecoveryHint(v); closeSheet(); toast('Reminder saved'); show('security'); } catch (e) { $('#herr', b).textContent = e.message; }
      });
    });
  },
  async 'rk-new'() {
    if (!await ask({ title: 'Make a new recovery key?', text: 'Your current recovery key will stop working. Only do this if it may have been seen by someone else or you have lost it.', ok: 'Make a new key' })) return;
    const rk = C.newRecoveryKey();
    openSheet(`<h2>Your new recovery key</h2><p class="lead">Store it now. It is shown only once.</p><div class="rkey">${rk.split('-').map((g) => `<span>${g}</span>`).join('')}</div>
      <label class="check"><input type="checkbox" id="ok"> <span>I've stored the new key safely.</span></label><p class="err" id="kerr"></p>
      <div class="btn-row"><button class="btn primary wide" id="do" disabled>Replace the old key</button><button class="btn wide" id="x">Cancel</button></div>`, (b) => {
      $('#x', b).addEventListener('click', closeSheet);
      $('#ok', b).addEventListener('change', (e) => { $('#do', b).disabled = !e.target.checked; });
      $('#do', b).addEventListener('click', async () => { try { await V.replaceRecoveryKey(rk); closeSheet(); toast('New recovery key saved'); show('security'); } catch (e) { $('#kerr', b).textContent = e.message; } });
    });
  },
  async 'bio-add'() {
    try { await V.addPasskey(); toast(`${C.bioName()} is on for this device`); show(UI.screen === 'home' ? 'home' : 'security'); }
    catch (e) { if (e.name !== 'NotAllowedError') toast(e.message); }
  },
  async 'bio-del'(b) {
    if (!await ask({ title: `Remove ${C.bioName()}?`, text: 'That device will need the master password next time.', ok: 'Remove', danger: true })) return;
    try { await V.removePasskey(b.dataset.id); toast('Removed'); show('security'); } catch (e) { toast(e.message); }
  },
  'pc-set'() { passcodeSheet(); },
  async 'pc-off'() {
    if (!await ask({ title: 'Turn the passcode off?', text: 'MyFin will open without it on all your devices.', ok: 'Turn off', danger: true })) return;
    await V.setSetting('appLock', null); LK.bioOff(); UI.settings = V.settings(); toast('Passcode is off'); show('security');
  },
  async 'bio-tog'() {
    if (LK.bioOn()) { LK.bioOff(); toast(`${LK.bioName()} is off for this device`); return show('security'); }
    try { await LK.bioSetup(); toast(`${LK.bioName()} is on for this device`); }
    catch (e) { toast(e.name === 'NotAllowedError' ? 'Cancelled' : `${LK.bioName()} is not available here: ${e.message}`); }
    show('security');
  },
  async signout() {
    if (!await ask({ title: 'Sign out of MyFin?', text: 'MyFin locks and you sign out of Microsoft in this browser. Your data stays in OneDrive.', ok: 'Sign out', danger: true })) return;
    await Dev.clear(); await Dev.openClear(); Q.clearPin(); V.lock(); A.signOut({ everywhere: true });
  },
};

// ------------------------------------------------------------------ start
async function start() {
  // A family member's phone runs companion mode instead of a vault (Family companion, phase 7).
  if (Comp.wanted()) return Comp.run({ view, openSheet, closeSheet, toast, esc, ask, intro });
  // The splash stays as a still loading screen while Microsoft confirms the session;
  // the opening animation plays once the app is ready to show something.
  let state = 'none';
  try { state = await A.handleRedirect(); }
  catch (e) { await intro({ full: true }); return show('welcome', { error: e.message }); }
  if (!A.clientId()) { await intro({ full: true }); return show('needClient'); }
  if (!A.isSignedIn() && state !== 'silent-failed') { const r = await A.restore(); if (r === 'offline') { await intro({ full: true }); return show('welcome', { error: 'You are offline. Connect to the internet to open MyFin.' }); } }
  if (!A.isSignedIn()) {
    if (state !== 'silent-failed' && A.hasSignedInBefore()) { try { return await A.signIn({ silent: true }); } catch {} }
    await intro({ full: true }); return show('welcome');
  }
  const loading = V.loadKeyring(); loading.catch(() => {});   // load while the opening plays
  await intro({ full: true });
  show('connecting');
  try {
    const k = await loading;
    if (!k) { draft.pw = draft.rk = null; return show('create1'); }
    show('unlock');
  } catch (e) {
    show('welcome', { error: e.message });
  }
}
start();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
