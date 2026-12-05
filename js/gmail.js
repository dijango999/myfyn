// Gmail, read-only. Two ways to sign in:
// * With your Google client secret (kept in a OneDrive file, never in the app's code): Google's code flow with PKCE.
//   MyFin keeps the refresh token in your encrypted vault, so Gmail stays connected on every device and is checked
//   whenever MyFin opens or you tap refresh. (While the Google app is in "Testing", Google ends it after 7 days.)
// * Without it: the browser sign-in (token in the URL hash), which lasts about an hour.
// The app asks only for the gmail.readonly scope, reads the sender, subject and preview of recent messages that look
// like bills or receipts (and the message text when the preview has no amount), and keeps just the extracted fields.
import { readMail } from './parse.js';
import * as D from './drive.js';
import * as V from './store.js';

const SS = 'myfyn.gm', BACK = 'myfyn.gm.back', ST = 'myfyn.gm.state', CODE = 'myfyn.gm.code', VER = 'myfyn.gm.ver';
// gmail.send (0.10.0) is used for one thing only: the month-end statement MyFin emails to your own address.
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ID_RE = /[\w-]+\.apps\.googleusercontent\.com/;
const rnd = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const redirectUri = () => location.origin + location.pathname;
const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, del: (k) => { try { sessionStorage.removeItem(k); } catch {} } };
const setting = (k) => { try { return V.isUnlocked() ? V.settings()[k] || null : null; } catch { return null; } };

/** Call once at start-up (before the Microsoft sign-in looks at the address). Picks up Google's answer, if any. Returns the screen to go back to, or ''. */
export function capture() {
  try {
    const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
    const mine = ss.get(ST);
    if (mine && q.get('state') === mine && (q.has('code') || q.has('error'))) {          // code flow
      history.replaceState(null, '', location.pathname + (location.hash || ''));
      ss.del(ST); if (q.get('code')) ss.set(CODE, q.get('code'));
      const back = ss.get(BACK) || 'inbox'; ss.del(BACK); return back;
    }
    if (!location.hash.includes('access_token') && !location.hash.includes('error=')) return '';
    history.replaceState(null, '', location.pathname + location.search);
    if (h.get('state') !== mine) return '';
    ss.del(ST);
    if (h.get('access_token')) ss.set(SS, JSON.stringify({ t: h.get('access_token'), exp: Date.now() + (Number(h.get('expires_in')) || 3000) * 1000 - 60000 }));
    const back = ss.get(BACK) || 'inbox'; ss.del(BACK); return back;
  } catch { return ''; }
}
const tok = () => { try { const v = JSON.parse(ss.get(SS) || 'null'); return v && v.exp > Date.now() ? v.t : null; } catch { return null; } };
const keep = (t, sec) => ss.set(SS, JSON.stringify({ t, exp: Date.now() + (Number(sec) || 3000) * 1000 - 60000 }));
/** Connected now, or able to reconnect silently (a saved refresh token). */
export const connected = () => !!tok() || !!setting('gmailRefresh');
export const longLived = () => !!setting('gmailRefresh');

async function tokenCall(fields) {
  let r; try { r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }); }
  catch { throw new Error('No internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_description || j.error || `Google said ${r.status}.`); e.code = j.error; throw e; }
  return j;
}
/** After returning from Google with a code (MyFin unlocked): swap it for tokens and keep the refresh token in the vault. */
export async function finishSignIn() {
  const code = ss.get(CODE), verifier = ss.get(VER); if (!code) return false;
  ss.del(CODE); ss.del(VER);
  const id = setting('gmailClientId'), secret = setting('gmailClientSecret');
  const j = await tokenCall({ client_id: id, client_secret: secret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  keep(j.access_token, j.expires_in);
  if (j.refresh_token) await V.setSetting('gmailRefresh', j.refresh_token);
  return true;
}
/** A working access token: the current one, or a fresh one from the saved refresh token. */
async function access() {
  const t = tok(); if (t) return t;
  const rt = setting('gmailRefresh'); if (!rt) return null;
  try {
    const j = await tokenCall({ client_id: setting('gmailClientId'), client_secret: setting('gmailClientSecret') || '', refresh_token: rt, grant_type: 'refresh_token' });
    keep(j.access_token, j.expires_in); return j.access_token;
  } catch (e) {
    if (e.code === 'invalid_grant' || e.code === 'unauthorized_client') { await V.setSetting('gmailRefresh', null).catch(() => {}); throw new Error('Gmail needs signing in again (Google ended the connection). Tap Reconnect Gmail.'); }
    throw e;
  }
}
export function disconnect() {
  const t = tok() || setting('gmailRefresh'); ss.del(SS);
  if (setting('gmailRefresh')) V.setSetting('gmailRefresh', null).catch(() => {});
  if (t) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).catch(() => {});
}
export async function connect(clientId, back = 'inbox', secret = setting('gmailClientSecret')) {
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId || '')) throw new Error('Enter your Google client ID first. It ends with .apps.googleusercontent.com');
  const state = rnd(); ss.set(ST, state); ss.set(BACK, back);
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  if (secret) {
    const verifier = rnd(32), challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    ss.set(VER, verifier);
    u.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPE, state, access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', include_granted_scopes: 'false' });
  } else u.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'false', prompt: 'select_account' });
  location.assign(u.toString());
}

async function api(path) {
  const t = await access(); if (!t) throw new Error('Gmail is not connected.');
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${t}` } });
  if (r.status === 401) { ss.del(SS); throw new Error('Gmail sign-in expired. Tap refresh, or Reconnect Gmail.'); }
  if (!r.ok) throw new Error(`Gmail said ${r.status}.`);
  return r.json();
}
async function apiPost(path, body) {
  const t = await access(); if (!t) throw new Error('Gmail is not connected.');
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 401) { ss.del(SS); throw new Error('Gmail sign-in expired. Tap Reconnect Gmail.'); }
  if (r.status === 403) throw new Error('Gmail has not allowed MyFin to send yet. Tap Reconnect Gmail once and allow sending.');
  if (!r.ok) throw new Error(`Gmail said ${r.status}.`);
  return r.json();
}
// ------------------------------------------------------------------ bank statements (0.10.0)
// Statement emails with a PDF attached, from the banks you use. Only the sender, subject, date and attachment name are
// read until you choose Import; then that one PDF is downloaded and opened on this device.
export const BANKS = [
  ['enbd', 'Emirates NBD', /emirates ?nbd|emiratesnbd/i],
  ['yes', 'Yes Bank', /yes ?bank|yesbank/i],
  ['citi', 'Citibank', /\bciti(bank|group|corp)?\b|citi\.com/i],
  ['idfc', 'IDFC First Bank', /idfc/i],
  ['federal', 'Federal Bank', /federal ?bank|federalbank|fedbank/i],
];
export const bankOf = (s) => (BANKS.find(([, , re]) => re.test(s || '')) || [null])[0];
const STMT_Q = 'newer_than:100d has:attachment filename:pdf (statement OR "e-statement" OR estatement) (from:emiratesnbd OR from:yesbank OR from:citi OR from:citibank OR from:idfcfirstbank OR from:idfcbank OR from:federalbank OR from:federal)';
/** [{ id, from, subject, date, bank, att: [{ id, name, size }] }] newest first. */
export async function findStatements({ max = 25 } = {}) {
  const list = await api(`messages?maxResults=${max}&q=${encodeURIComponent(STMT_Q)}`), out = [];
  for (const { id } of list.messages || []) {
    const m = await api(`messages/${id}?format=full`).catch(() => null); if (!m) continue;
    const hd = Object.fromEntries((m.payload?.headers || []).map((h) => [h.name.toLowerCase(), h.value]));
    const att = [], walk = (p) => { if (!p) return; if (p.filename && /\.pdf$/i.test(p.filename) && p.body?.attachmentId) att.push({ id: p.body.attachmentId, name: p.filename, size: p.body.size || 0 }); (p.parts || []).forEach(walk); };
    walk(m.payload); if (!att.length) continue;
    const d = hd.date ? new Date(hd.date) : null;
    out.push({ id, from: hd.from || '', subject: hd.subject || '', date: d && !isNaN(d) ? d.toISOString().slice(0, 10) : '', bank: bankOf(`${hd.from} ${hd.subject}`), att });
  }
  return out;
}
/** One attachment's bytes. */
export async function attachment(msgId, attId) {
  const j = await api(`messages/${encodeURIComponent(msgId)}/attachments/${encodeURIComponent(attId)}`);
  const s = atob(String(j.data || '').replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
/** Your own Gmail address. */
export async function myAddress() { return (await api('profile')).emailAddress; }
/** Sends an HTML email to your own address only (the month-end statement). */
export async function sendToSelf(subject, html) {
  const to = await myAddress(); if (!to) throw new Error('Could not find your Gmail address.');
  const enc = (s) => btoa(unescape(encodeURIComponent(s)));
  const mime = [`To: ${to}`, `Subject: =?UTF-8?B?${enc(subject)}?=`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', enc(html).replace(/.{76}/g, '$&\r\n')].join('\r\n');
  const raw = enc(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await apiPost('messages/send', { raw }); return to;
}
const b64 = (d) => { try { const s = atob(d.replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } catch { return ''; } };
/** Plain text of a Gmail message payload: text/plain if there is one, else text/html with the tags removed. */
export function bodyText(payload) {
  const parts = [], walk = (p) => { if (!p) return; if (p.body?.data && /^text\/(plain|html)/.test(p.mimeType || '')) parts.push(p); (p.parts || []).forEach(walk); }; walk(payload);
  const plain = parts.find((p) => p.mimeType.startsWith('text/plain')), html = parts.find((p) => p.mimeType.startsWith('text/html'));
  let t = plain ? b64(plain.body.data) : html ? b64(html.body.data).replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|td|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ') : '';
  t = t.replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#x?([\da-f]+);/gi, (m, n) => { const c = parseInt(n, /x/i.test(m) ? 16 : 10); return Number.isFinite(c) ? String.fromCodePoint(c) : ' '; }).replace(/[ \t]+/g, ' ');
  return t.slice(0, 40000);
}
const QUERY = 'newer_than:45d (bill OR invoice OR receipt OR statement OR "amount due" OR "payment received" OR "due date" OR renewal OR subscription OR debited OR spent OR purchase OR "transaction alert" OR "card ending" OR "was used")';
/** Reads recent messages and returns the ones that look financial: [{id, ...readMail()}]. */
export async function scan({ max = 80 } = {}) {
  const list = await api(`messages?maxResults=${max}&q=${encodeURIComponent(QUERY)}`);
  const ids = (list.messages || []).map((m) => m.id), out = [];
  for (let i = 0; i < ids.length; i += 5) {
    const got = await Promise.all(ids.slice(i, i + 5).map((id) => api(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`).catch(() => null)));
    for (const m of got) {
      if (!m) continue;
      const hd = Object.fromEntries((m.payload?.headers || []).map((h) => [h.name.toLowerCase(), h.value]));
      const d = hd.date ? new Date(hd.date) : null, date = d && !isNaN(d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
      const r = readMail({ from: hd.from || '', subject: hd.subject || '', snippet: m.snippet || '', date });
      if (r && r.amount == null) {   // the preview had no amount: look in the message text
        const full = await api(`messages/${m.id}?format=full`).catch(() => null);
        const r2 = full && readMail({ from: hd.from || '', subject: hd.subject || '', snippet: m.snippet || '', body: bodyText(full.payload), date });
        if (r2) Object.assign(r, { amount: r2.amount, cur: r2.cur, due: r.due || r2.due });
      }
      if (r) out.push({ id: m.id, ...r, date: r.date || date });
    }
  }
  return out;
}

/** Checks Gmail and adds new suggestions to the vault's inbox (and fills in amounts found later). Returns how many changed. */
let running = null, recorder = null;
/** Set by the inbox: turns new Gmail receipts into expenses. Returns how many were added. */
export const setRecorder = (fn) => { recorder = fn; };
export function checkInto(V) {
  if (running) return running;
  running = (async () => {
    const found = await scan(); let n = 0;
    const have = V.records('inbox');
    const changes = found.filter((m) => { const x = have[`g${m.id}`]; return !x || (x.status === 'new' && x.amount == null && m.amount != null); });
    if (changes.length) await V.mutate('inbox', (r) => { for (const m of changes) { const id = `g${m.id}`; if (!r[id]) { r[id] = { ...m, src: 'gmail', status: 'new' }; n++; } else if (r[id].status === 'new' && r[id].amount == null && m.amount != null) { r[id] = { ...r[id], amount: m.amount, cur: m.cur, due: r[id].due || m.due }; n++; } } });
    try { localStorage.setItem('myfyn.gm.last', new Date().toISOString()); } catch {}
    if (recorder) n += await recorder().catch(() => 0);
    return n;
  })().finally(() => { running = null; });
  return running;
}

/** The Google client ID (and client secret, if present) from files in OneDrive › Apps › MyFyn whose names mention Google
 * and client or secret (any format: .txt, .rtf…). Returns { id, file, secret } or null. */
export async function clientIdFromDrive() {
  const files = await D.list(''); let id = null, file = '', secret = null;
  for (const f of files.filter((x) => /google/i.test(x.name) && /client|secret/i.test(x.name) && x.size < 200000)) {
    const r = await D.readText(f.name).catch(() => null); if (!r) continue;
    const m = r.text.match(ID_RE), sc = r.text.match(/GOCSPX-[\w-]{20,}/);
    if (m && !id) { id = m[0]; file = f.name; }
    if (sc && !secret) secret = sc[0];
  }
  return id ? { id, file, secret } : null;
}

/** Reads the Google client ID (and secret, if the file has one) from OneDrive and keeps them in the vault's settings. */
export async function loadFromDrive() {
  const f = await clientIdFromDrive().catch(() => null); if (!f) return null;
  const st = V.settings();
  if (f.id !== st.gmailClientId) await V.setSetting('gmailClientId', f.id);
  if (f.file !== st.gmailClientFile) await V.setSetting('gmailClientFile', f.file);
  if (f.secret && f.secret !== st.gmailClientSecret) await V.setSetting('gmailClientSecret', f.secret);
  return f;
}
