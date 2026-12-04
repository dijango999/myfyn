// Gmail, read-only. Uses Google's browser sign-in (token returned in the URL hash) so no server or secret is needed.
// The app asks only for the gmail.readonly scope, reads the sender, subject and a short snippet of recent
// messages that look like bills or receipts, and keeps just the extracted fields. Tokens last about an hour
// and live in this tab's session storage only.
import { readMail } from './parse.js';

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
      if (r) out.push({ id: m.id, ...r, date: r.date || date });
    }
  }
  return out;
}
