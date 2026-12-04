// Phase 5: connected services (live status, one place to disconnect), calendar reminders (.ics export),
// and the security & cost check. Nothing here runs in the background or talks to a server of MyFin's own.
import * as AU from './auth.js';
import * as G from './gmail.js';
import * as D from './drive.js';
import * as ICS from './ics.js';
import { CONFIG } from './config.js';
import * as M from './money.js';
import * as Q from './quick.js';
import { daysTo } from './lifekit.js';

const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const mb = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
const ago = (iso) => { if (!iso) return 'never'; const h = (Date.now() - Date.parse(iso)) / 36e5; return h < 1 ? 'within the hour' : h < 36 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`; };

// Things MyFin cannot connect to, kept as a plain register so nothing is implied.
const NOT_CONNECTED = [
  ['UAE bank connections', 'investigating', 'UAE Open Finance is regulated and mostly open to licensed providers. Personal access and cost are not confirmed. Use Import statement instead.'],
  ['India bank connections', 'investigating', 'Account Aggregator access is for registered institutions; a personal route is not confirmed. Use Import statement instead.'],
  ['DEWA, FEWA, SEWA, Etisalat, du', 'not possible', 'No public personal API. Track them in Bills; the Gmail inbox can pick up their bill emails.'],
  ['KSEB and Kerala government taxes', 'not possible', 'No personal API. Track them in Bills; MyFin never stores portal passwords.'],
  ['Push notifications from MyFin', 'not planned', 'They would need a server of MyFin\'s own (cost, and one more place holding data). Calendar reminders below do the same job with your phone\'s Calendar.'],
];

export function install(K) {
  const { V, show, esc, ICON, toast, ask, fin, crumb } = K;
  const S = {}, B = {};
  const st = (cls, label) => `<span class="ic ${cls}">${cls === 'ok' ? ICON.check : cls === 'bad' ? ICON.shield : ICON.history}</span>`;
  const row = (cls, title, sub, act = '') => `<div class="row" style="align-items:flex-start">${st(cls)}<span><b>${esc(title)}</b>${sub.map((s) => `<span class="s">${s}</span>`).join('')}</span>${act ? `<span class="end">${act}</span>` : ''}</div>`;

  async function storageUse() {
    const [db, bk] = await Promise.all([D.list('db').catch(() => []), D.list('backups').catch(() => [])]);
    const sz = (a) => a.reduce((s, f) => s + (f.size || 0), 0);
    return { db: sz(db), backups: sz(bk), files: db.length + bk.length, nBackups: bk.length };
  }

  // ------------------------------------------------------------------ connected services
  S.services = async () => {
    const who = AU.who(), fam = V.records('family').cfg || null;
    const gmailId = V.settings().gmailClientId;
    const live = [
      row('ok', 'Microsoft OneDrive', [`Encrypted storage · <b>connected</b>${who?.username ? ` as ${esc(who.username)}` : ''}`, 'Access: only OneDrive › Apps › MyFyn. Cost: free (counts toward your OneDrive storage).']),
      row(G.connected() ? 'ok' : gmailId ? 'warn' : '', 'Gmail bills and receipts', [`Read-only · <b>${G.connected() ? 'connected for this session' : gmailId ? 'set up, not connected now' : 'not set up'}</b>`, 'Checks only when you tap Check Gmail. Cost: free (your own Google client ID).'], G.connected() ? '<button class="btn sm" data-off="gmail">Disconnect</button>' : '<button class="btn sm" data-go="inbox">Open</button>'),
      row(AU.goldGranted() ? 'ok' : '', 'My Gold', [`Final gold Zakat amount · <b>${AU.goldGranted() ? 'connected (read-only)' : 'not connected'}</b>`, 'Reads one small file My Gold publishes. Cost: free.'], AU.goldGranted() ? '<button class="btn sm" data-off="gold">Disconnect</button>' : '<button class="btn sm" data-go="zakat">Open</button>'),
      row(fam?.code ? (AU.familyGranted() ? 'ok' : 'warn') : '', 'Family companion', [`Expenses recorded by ${esc(fam?.name || 'your family')} · <b>${fam?.code ? (AU.familyGranted() ? `connected, last checked ${esc(ago(fam.checked))}` : 'paired, read access not given') : 'not set up'}</b>`, 'Reads sealed entries from a folder shared with you. Cost: free.'], fam?.code && AU.familyGranted() ? '<button class="btn sm" data-off="family">Disconnect</button>' : '<button class="btn sm" data-go="family">Open</button>'),
      row('ok', 'Exchange rates', ['Public daily rates (no account, no personal data sent) · <b>on</b>', 'Cost: free.']),
      row('', 'Calendar reminders', ['Your phone\'s Calendar raises MyFin\'s due-date reminders, even when MyFin is closed.', 'No account needed. Cost: free.'], '<button class="btn sm" data-go="calendar">Set up</button>'),
    ];
    return `${crumb('More')}<h1>Connected services</h1><p class="lead">What MyFin is connected to right now, what each can see, and what it costs. Every connection is read-only except your own encrypted OneDrive folder.</p>
      <div class="card list">${live.join('')}</div>
      <h2>Not connected</h2><div class="card list">${NOT_CONNECTED.map(([n, s, note]) => row(s === 'not possible' ? 'bad' : 'warn', n, [`<b>${esc(s)}</b>`, esc(note)])).join('')}</div>
      <div class="btn-row"><button class="btn wide" data-go="health">${ICON.shield} Security & cost check</button></div>`;
  };
  B.services = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('more'));
    root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
    root.querySelectorAll('[data-off]').forEach((b) => b.addEventListener('click', async () => {
      const k = b.dataset.off, names = { gmail: 'Gmail', gold: 'My Gold', family: 'the family folder' };
      if (!await ask({ title: `Disconnect ${names[k]}?`, text: k === 'gmail' ? 'The Gmail sign-in on this device is forgotten. Suggestions already found stay.' : 'MyFin stops reading it on this device. Entries already brought in stay. To remove the permission from your Microsoft account entirely, visit account.live.com/consent/Manage.', ok: 'Disconnect' })) return;
      if (k === 'gmail') G.disconnect(); else if (k === 'gold') AU.goldRevoke(); else AU.familyRevoke();
      V.log('service-off', `Disconnected ${names[k]}`); toast('Disconnected'); show('services', {}, { push: false });
    }));
  };

  // ------------------------------------------------------------------ calendar reminders
  function calendarItems(Dt, { amounts }) {
    const amt = (v, cur) => (amounts && v ? ` · ${M.fmt(v, cur)}` : '');
    const items = [];
    for (const u of K.dueItems(Dt)) {
      if (daysTo(u.date) < -60) continue; // long overdue one-offs only clutter the calendar
      items.push({ key: `${u.screen}:${u.id}:${u.label}`, date: u.date, title: `${u.label}${u.screen === 'bill' ? ' due' : ''}${amt(u.amount, u.cur)}`, every: u.every || 0, note: 'From MyFin. Open MyFin to mark it paid.' });
    }
    for (const u of K.upcoming(Dt)) items.push({ key: `acct:${u.account}:${u.kind}`, date: u.date, title: `${u.label}${amt(u.amount, u.currency)}`, every: ['card', 'emi'].includes(u.kind) ? 1 : 0, note: 'From MyFin.' });
    const z = K.of('zakat').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (z?.date) { const next = new Date(`${z.date}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 354); items.push({ key: `zakat:${z.date}`, date: next.toISOString().slice(0, 10), title: 'Zakat year complete (check the Hijri date)', note: `Last Zakat calculated on ${z.date}${z.hijri ? ` (${z.hijri})` : ''}. One Hijri year is about 354 days.` }); }
    return items;
  }
  S.calendar = async () => {
    await fin.ready(); const Dt = fin.load();
    const c = { days: ls.get('myfyn.cal.days') || '1,7', amounts: ls.get('myfyn.cal.amounts') === '1' };
    const n = calendarItems(Dt, c).length;
    return `${crumb('Connected services')}<h1>Calendar reminders</h1>
      <p class="lead">MyFin can't send notifications while it is closed. Instead, add its due dates to your phone's Calendar, which reminds you on time. Repeating bills, card payments and EMIs are added as repeating events.</p>
      <div class="card pad">
        <div class="field"><label for="cdays">Remind me</label><select id="cdays">${[['1', '1 day before'], ['1,7', '1 day and 1 week before'], ['3', '3 days before'], ['0,3', 'On the day and 3 days before'], ['0', 'On the day']].map(([v, l]) => `<option value="${v}" ${v === c.days ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" id="camt" ${c.amounts ? 'checked' : ''}> <span>Show amounts in the calendar <span class="hint">Off by default: your calendar may sync to iCloud or Google, and is less private than MyFin.</span></span></label>
        <p class="small">${n} date${n === 1 ? '' : 's'} will be added: bills, renewals, school fees, card payments, EMIs and the next Zakat year.</p>
        <div class="btn-row"><button class="btn primary wide" id="cgo" ${n ? '' : 'disabled'}>Add to Calendar</button></div>
      </div>
      <div class="card pad"><b>After a change</b><p class="small">Dates in MyFin change when you pay or edit something. Add to Calendar again now and then: events keep the same identity, so most calendar apps update them instead of adding copies. On iPhone, if a copy appears, delete the older "MyFin reminders" calendar first.</p></div>`;
  };
  B.calendar = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('services'));
    root.querySelector('#cdays').addEventListener('change', (e) => ls.set('myfyn.cal.days', e.target.value));
    root.querySelector('#camt').addEventListener('change', (e) => ls.set('myfyn.cal.amounts', e.target.checked ? '1' : '0'));
    root.querySelector('#cgo').addEventListener('click', async () => {
      const days = root.querySelector('#cdays').value.split(',').map(Number), amounts = root.querySelector('#camt').checked;
      const text = ICS.build(calendarItems(fin.load(), { amounts }), { remind: days });
      const file = new File([text], 'myfin-reminders.ics', { type: 'text/calendar' });
      window.__lastICS = text; // read by the automated tests only
      try { if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) { await navigator.share({ files: [file], title: 'MyFin reminders' }); return; } } catch (e) { if (e.name === 'AbortError') return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = 'myfin-reminders.ics'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      V.log('calendar-export', 'Due dates exported to the calendar'); toast('Calendar file ready');
    });
  };

  // ------------------------------------------------------------------ security & cost check
  S.health = async () => {
    const [h, use] = await Promise.all([V.health(), storageUse()]);
    const log = V.securityLog(), since = Date.now() - 30 * 864e5;
    const quickOn = ls.get('myfyn.quickOff') !== '1', pinOn = Q.hasPin();
    const recDays = h.recoveryConfirmed ? Math.floor((Date.now() - Date.parse(h.recoveryConfirmed)) / 864e5) : 9999;
    const bkHours = h.lastBackup ? (Date.now() - Date.parse(h.lastBackup)) / 36e5 : 9999;
    const devices = [...new Set(log.filter((e) => Date.parse(e.at) > since && /^unlock/.test(e.type)).map((e) => e.device))];
    const notable = log.filter((e) => Date.parse(e.at) > since && ['unlock-recovery', 'restore', 'password-reset', 'recovery-replaced', 'passkey-removed'].includes(e.type));
    const extras = [AU.goldGranted() && 'My Gold (read files you own)', AU.familyGranted() && 'Family folder (read files shared with you)', G.connected() && 'Gmail (read-only, this session)'].filter(Boolean);
    const checks = [
      quickOn ? ['warn', 'Quick open is on', 'MyFin opens on this device without a password or PIN. Anyone holding this unlocked phone can see your finances. Turn it off in Security once you are used to the app.']
        : pinOn ? ['ok', 'PIN is on', 'The master password is needed on new devices; this device uses a 4-digit PIN.'] : ['ok', 'Master password needed', 'MyFin asks for the master password each time.'],
      recDays > 180 ? ['warn', 'Check your recovery key', recDays > 9000 ? 'It has never been checked.' : `Last checked ${recDays} days ago. Without it, a forgotten password means the data is lost.`] : ['ok', 'Recovery key checked', `${recDays} days ago.`],
      h.passkeys.length ? ['ok', `${h.passkeys.length} device${h.passkeys.length > 1 ? 's' : ''} with Face ID / Touch ID`, h.passkeys.map((p) => esc(p.device)).join(', ')] : ['warn', 'Face ID / Touch ID not set up', 'It is quicker and safer than typing the password in public.'],
      bkHours > 48 ? ['bad', 'Backups are behind', h.lastBackup ? `Last backup ${esc(ago(h.lastBackup))}.` : 'No backup yet.'] : ['ok', 'Backups are current', `${h.backups} kept, newest ${esc(ago(h.lastBackup))}. Copy one into your OneDrive Personal Vault once a month.`],
      V.damaged().length ? ['bad', 'Some data could not be opened', `${esc(V.damaged().join(', '))}: restore a backup from Security.`] : ['ok', 'All data opens and passes its checks', `${h.documents} encrypted documents.`],
      extras.length ? ['warn', 'Extra permissions on this device', `${extras.map(esc).join('; ')}. Disconnect what you no longer use in Connected services.`] : ['ok', 'No extra permissions', 'Only MyFin\'s own OneDrive folder.'],
      notable.length ? ['warn', 'Sensitive changes in the last 30 days', notable.slice(0, 4).map((e) => `${esc(e.text)} (${esc(e.device)}, ${esc(e.at.slice(0, 10))})`).join('<br>')] : ['ok', 'No sensitive changes in 30 days', 'No recovery-key unlocks, restores or password resets.'],
      ...(devices.length ? [['ok', `Unlocked on ${devices.length} device type${devices.length === 1 ? '' : 's'} in 30 days`, esc(devices.join(', '))]] : []),
      ['ok', 'Encryption', `AES-256-GCM files; ${esc(h.kdf?.alg || 'argon2id')} with ${h.kdf?.memMiB || 64} MB for the password.`],
    ];
    const bad = checks.filter((c) => c[0] === 'bad').length, warn = checks.filter((c) => c[0] === 'warn').length;
    const COST = [['Microsoft OneDrive', `${mb(use.db + use.backups)} used by MyFin (${mb(use.db)} data, ${mb(use.backups)} in ${use.nBackups} backups)`, 'Free within your OneDrive plan'], ['GitHub Pages (hosts the app code)', 'No data', 'Free'], ['Microsoft sign-in and Graph', '—', 'Free'], ['Gmail API', 'Your own Google project', 'Free for personal use'], ['Exchange rates', 'Public API, no account', 'Free']];
    return `${crumb('Connected services')}<h1>Security & cost check</h1>
      <div class="hero"><small>Status</small><span class="big">${bad ? 'Needs attention' : warn ? `${warn} thing${warn > 1 ? 's' : ''} to review` : 'All good'}</span><span class="pill">MyFin ${esc(CONFIG.version)}</span></div>
      <div class="card list">${checks.map(([c, t, s]) => row(c, t, [s])).join('')}</div>
      <h2>Running costs</h2><div class="card">${COST.map(([n, u, c]) => `<div class="kv"><span>${esc(n)}<br><small>${esc(u)}</small></span><b>${esc(c)}</b></div>`).join('')}<div class="kv"><span><b>Total per month</b></span><b>AED 0</b></div></div>
      <div class="btn-row"><button class="btn wide" id="hsec">${ICON.shield} Open Security</button></div>`;
  };
  B.health = (root) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('services'));
    root.querySelector('#hsec').addEventListener('click', () => show('security'));
  };

  return { screens: S, binds: B };
}
