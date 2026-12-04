// Gmail, read-only. Uses Google's browser sign-in (token returned in the URL hash) so no server or secret is needed.
// The app asks only for the gmail.readonly scope, reads the sender, subject and preview of recent messages that
// look like bills or receipts (and the message text when the preview has no amount), and keeps just the extracted
// fields: nothing else from the email is stored. Tokens last about an hour
// and live in this tab's session storage only.
import { readMail } from './parse.js';
import * as D from './drive.js';

const SS = 'myfyn.gm', BACK = 'myfyn.gm.back', ST = 'myfyn.gm.state';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const rnd = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const redirectUri = () => location.origin + location.pathname;

/** Call once at start-up. Picks up the token Google put in the URL hash, if any. Returns the screen to go back to, or ''. */
export function capture() {
  try {
    if (!location.hash.includes('access_token') && !location.hash.includes('error=')) return '';
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    if (h.get('state') !== sessionStorage.getItem(ST)) return '';
    sessionStorage.removeItem(ST);
    if (h.get('access_token')) sessionStorage.setItem(SS, JSON.stringify({ t: h.get('access_token'), exp: Date.now() + (Number(h.get('expires_in')) || 3000) * 1000 - 60000 }));
    const back = sessionStorage.getItem(BACK) || 'inbox'; sessionStorage.removeItem(BACK); return back;
  } catch { return ''; }
}
const tok = () => { try { const v = JSON.parse(sessionStorage.getItem(SS) || 'null'); return v && v.exp > Date.now() ? v.t : null; } catch { return null; } };
export const connected = () => !!tok();
export function disconnect() {
  const t = tok(); sessionStorage.removeItem(SS);
  if (t) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).catch(() => {});
}
const ID_RE = /[\w-]+\.apps\.googleusercontent\.com/;
/** The Google client ID from a file you keep in OneDrive › Apps › MyFyn whose name mentions "Google" and "client"
 * (any format: .txt, .rtf, .docx text…). Returns { id, file } or null. The client ID is not a secret. */
export async function clientIdFromDrive() {
  const files = await D.list('');
  for (const f of files.filter((x) => /google/i.test(x.name) && /client/i.test(x.name) && x.size < 200000)) {
    const r = await D.readText(f.name).catch(() => null), m = r?.text.match(ID_RE);
    if (m) return { id: m[0], file: f.name };
  }
  return null;
}
export function connect(clientId, back = 'inbox') {
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId || '')) throw new Error('Enter your Google client ID first. It ends with .apps.googleusercontent.com');
  const state = rnd(); sessionStorage.setItem(ST, state); sessionStorage.setItem(BACK, back);
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'false', prompt: 'select_account' });
  location.assign(u.toString());
}

async function api(path) {
  const t = tok(); if (!t) throw new Error('Gmail is not connected.');
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${t}` } });
  if (r.status === 401) { sessionStorage.removeItem(SS); throw new Error('Gmail sign-in expired. Connect again.'); }
  if (!r.ok) throw new Error(`Gmail said ${r.status}.`);
  return r.json();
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
const QUERY = 'newer_than:45d (bill OR invoice OR receipt OR statement OR "amount due" OR "payment received" OR "due date" OR renewal OR subscription)';
/** Reads recent messages and returns the ones that look financial: [{id, ...readMail()}]. */
export async function scan({ max = 40 } = {}) {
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
let running = null;
export function checkInto(V) {
  if (running) return running;
  running = (async () => {
    const found = await scan(); let n = 0;
    const have = V.records('inbox');
    const changes = found.filter((m) => { const x = have[`g${m.id}`]; return !x || (x.status === 'new' && x.amount == null && m.amount != null); });
    if (changes.length) await V.mutate('inbox', (r) => { for (const m of changes) { const id = `g${m.id}`; if (!r[id]) { r[id] = { ...m, src: 'gmail', status: 'new' }; n++; } else if (r[id].status === 'new' && r[id].amount == null && m.amount != null) { r[id] = { ...r[id], amount: m.amount, cur: m.cur, due: r[id].due || m.due }; n++; } } });
    try { localStorage.setItem('myfyn.gm.last', new Date().toISOString()); } catch {}
    return n;
  })().finally(() => { running = null; });
  return running;
}
