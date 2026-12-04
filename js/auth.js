// Microsoft sign-in: OAuth 2.0 authorization code + PKCE, no library.
// The access token lives in memory. Microsoft's refresh token is kept on this device (localStorage) so
// opening the app does not bounce through Microsoft's login page each time. It only reaches this app's own
// OneDrive folder, which holds encrypted files, and it is removed on sign-out. Microsoft ends it after about
// a day for browser apps, and then one normal sign-in is needed.
import { CONFIG } from './config.js';

const SS_KEY = 'myfyn.pkce';
const LS_SEEN = 'myfyn.seen';
const LS_CLIENT = 'myfyn.clientId';
const LS_RT = 'myfyn.rt';
const LS_GOLD = 'myfyn.gold';
const LS_FAM = 'myfyn.family';
let tokens = null;           // { access, refresh, exp }
let account = null;          // { name, username }
let refreshing = null;

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };

export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
export const clientId = () => CONFIG.clientId || ls.get(LS_CLIENT) || '';
export function setClientId(id) { ls.set(LS_CLIENT, id.trim()); }
export const hasSignedInBefore = () => ls.get(LS_SEEN) === '1';
export const isSignedIn = () => !!tokens;
export const who = () => account;

export class AuthError extends Error { constructor(m, code) { super(m); this.name = 'AuthError'; this.code = code; } }

/** Leaves the page for Microsoft's sign-in. silent = no screen if the Microsoft session is still alive. */
export async function signIn({ silent = false, extra = '' } = {}) {
  if (!clientId()) throw new AuthError('MyFyn is not registered with Microsoft yet.', 'no_client');
  const verifier = rand(48), state = rand(16), scope = extra ? `${CONFIG.scopes} ${extra}` : CONFIG.scopes;
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  try { sessionStorage.setItem(SS_KEY, JSON.stringify({ verifier, state, silent, scope: extra ? scope : '' })); } catch {}
  const p = new URLSearchParams({
    client_id: clientId(), response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query',
    scope, state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  p.set('prompt', silent ? 'none' : extra ? 'consent' : 'select_account');
  location.assign(`${CONFIG.authority}/authorize?${p}`);
}

/** Call once on load. Returns 'signed-in' | 'silent-failed' | 'none'. */
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return 'none';
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(SS_KEY) || 'null'); sessionStorage.removeItem(SS_KEY); } catch {}
  history.replaceState(null, '', redirectUri());
  if (!saved || saved.state !== q.get('state')) throw new AuthError('Sign-in was interrupted. Please try again.', 'state');
  if (q.has('error')) {
    if (saved.silent) return 'silent-failed';
    throw new AuthError(q.get('error_description') || 'Microsoft sign-in was cancelled.', q.get('error'));
  }
  await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: saved.verifier, ...(saved.scope ? { scope: saved.scope } : {}) });
  ls.set(LS_SEEN, '1'); if (saved.scope) ls.set(saved.scope.includes('Files.Read.All') ? LS_FAM : LS_GOLD, '1');
  return 'signed-in';
}

async function tokenRequest(fields) {
  const body = new URLSearchParams({ client_id: clientId(), scope: CONFIG.scopes, ...fields });
  let r; try { r = await fetch(`${CONFIG.authority}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }); }
  catch { throw new AuthError('No internet connection.', 'offline'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new AuthError(j.error_description?.split('\r\n')[0] || 'Microsoft sign-in failed.', j.error || 'token');
  tokens = { access: j.access_token, refresh: j.refresh_token || tokens?.refresh, exp: Date.now() + ((j.expires_in || 3600) - 120) * 1000 };
  if (tokens.refresh) ls.set(LS_RT, tokens.refresh);
  if (j.id_token) { try { const c = JSON.parse(atob(j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); account = { name: c.name || '', username: c.preferred_username || c.email || '' }; } catch {} }
}

/** Signs in again from the saved refresh token without leaving the page. Returns true, false (needs login) or 'offline'. */
// ---- Optional read-only access to the family's My Gold folder (asked for only when the person taps Connect).
// The normal sign-in stays limited to MyFin's own app folder. The extra Files.Read token is requested on demand
// from the same refresh token, kept in memory, and used only to read one small file.
export const goldGranted = () => ls.get(LS_GOLD) === '1';
export const goldRevoke = () => { ls.del(LS_GOLD); extra.gold = null; };
// ---- Optional read-only access to the family companion's shared folder (Files.Read.All: read files that were
// shared with you). Asked for only when Family > Connect is tapped; used only for GET requests to that one folder.
export const familyGranted = () => ls.get(LS_FAM) === '1';
export const familyRevoke = () => { ls.del(LS_FAM); extra.family = null; };
const extra = { gold: null, family: null };
async function extraToken(kind, scope, flag, msg) {
  const t = extra[kind]; if (t && t.exp > Date.now()) return t.access;
  const rt = tokens?.refresh || ls.get(LS_RT); if (!rt) throw new AuthError('Please sign in again.', 'expired');
  let r; try { r = await fetch(`${CONFIG.authority}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId(), grant_type: 'refresh_token', refresh_token: rt, scope: `${scope} offline_access` }) }); }
  catch { throw new AuthError('No internet connection.', 'offline'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) { if (/consent|interaction|invalid_grant/.test(j.error || '')) ls.del(flag); throw new AuthError(msg, j.error || 'token'); }
  if (j.refresh_token) { if (tokens) tokens.refresh = j.refresh_token; ls.set(LS_RT, j.refresh_token); }
  extra[kind] = { access: j.access_token, exp: Date.now() + ((j.expires_in || 3600) - 120) * 1000 };
  return extra[kind].access;
}
export const goldToken = () => extraToken('gold', 'Files.Read', LS_GOLD, 'Connect My Gold again to allow read-only access.');
export const familyToken = () => extraToken('family', 'Files.Read.All', LS_FAM, 'Connect the family folder again to allow read-only access.');

export async function restore() {
  const rt = ls.get(LS_RT); if (!rt || tokens || !clientId()) return !!tokens;
  try { await tokenRequest({ grant_type: 'refresh_token', refresh_token: rt }); ls.set(LS_SEEN, '1'); return true; }
  catch (e) { if (e.code === 'offline') return 'offline'; ls.del(LS_RT); return false; }
}

/** A valid access token, refreshed in memory when needed. */
export async function accessToken() {
  if (tokens?.access && tokens.exp > Date.now()) return tokens.access;
  if (!tokens?.refresh) throw new AuthError('Please sign in again.', 'expired');
  refreshing ||= tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh }).catch((e) => { tokens = null; if (e.code !== 'offline') ls.del(LS_RT); throw e; }).finally(() => { refreshing = null; });
  await refreshing; return tokens.access;
}

export function signOut({ everywhere = false } = {}) {
  tokens = null; account = null; extra.gold = extra.family = null; ls.del(LS_SEEN); ls.del(LS_RT); ls.del(LS_GOLD); ls.del(LS_FAM);
  if (everywhere) location.assign(`${CONFIG.authority}/logout?post_logout_redirect_uri=${encodeURIComponent(redirectUri())}`);
}

// Test hook: lets the automated tests run without Microsoft. Only active on localhost.
if (['localhost', '127.0.0.1'].includes(location.hostname) && window.__MYFYN_TEST_TOKEN__) {
  tokens = { access: window.__MYFYN_TEST_TOKEN__, refresh: null, exp: Date.now() + 3600e3 };
  account = { name: 'Test User', username: 'test@example.com' };
}
