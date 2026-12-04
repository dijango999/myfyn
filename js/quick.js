// Quick PIN and app update.
// The PIN is only a screen gate over a session that is already unlocked: it protects nothing by itself
// and no encryption key is ever stored on the device. A cold start, 5 wrong PINs, or 30 minutes behind
// the PIN screen all require the master password again.
const KEY = 'myfyn.pin';
const enc = new TextEncoder();
const b64 = (u) => btoa(String.fromCharCode(...u));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function hash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 300000 }, k, 256));
}
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
export const hasPin = () => !!read();
export const validPin = (p) => /^\d{4}$/.test(p);
export async function setPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  localStorage.setItem(KEY, JSON.stringify({ s: b64(salt), h: b64(await hash(pin, salt)) }));
}
export async function checkPin(pin) {
  const r = read(); if (!r) return false;
  const a = await hash(pin, unb64(r.s)), b = unb64(r.h); let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
export const clearPin = () => { try { localStorage.removeItem(KEY); } catch {} };
export const asked = () => { try { return localStorage.getItem('myfyn.pinAsked') === '1'; } catch { return true; } };
export const markAsked = () => { try { localStorage.setItem('myfyn.pinAsked', '1'); } catch {} };

/** Drops the cached copy of the app and reloads the newest version from the website. */
export async function updateApp() {
  try { const regs = await navigator.serviceWorker?.getRegistrations?.(); await Promise.all((regs || []).map((r) => r.unregister())); } catch {}
  try { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); } catch {}
  location.replace(location.pathname + '?u=' + Date.now());
}

/** Full-screen PIN gate. onUnlock() on success; onFail() after 5 wrong tries or "use master password". */
export function showPinLock({ onUnlock, onFail, mark, verify, title = 'Enter your PIN', cancelText = 'Use master password' }) {
  if (document.getElementById('pinlock')) return;
  const el = document.createElement('div'); el.id = 'pinlock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Enter PIN');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  el.innerHTML = `<img src="${mark}" alt="" class="pl-mark"><h2>${title}</h2><div class="pl-dots" id="pld"><i></i><i></i><i></i><i></i></div><p class="err" id="plerr" role="alert"></p>
    <div class="pl-pad">${keys.map((k) => k ? `<button type="button" class="pl-k" data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>` : '<span></span>').join('')}</div>
    <button type="button" class="btn" id="pluse">${cancelText}</button>`;
  document.body.appendChild(el);
  let v = '', tries = 0, busy = false;
  const dots = () => el.querySelectorAll('#pld i').forEach((d, i) => d.classList.toggle('on', i < v.length));
  const close = () => { removeEventListener('keydown', onKey); el.remove(); };
  async function push(k) {
    if (busy) return;
    if (k === '⌫') v = v.slice(0, -1); else if (v.length < 4) v += k;
    dots(); if (v.length < 4) return;
    busy = true;
    const pin = v; let res = false, leftOv = null;
    try { res = await (verify ? verify(pin) : checkPin(pin)); } catch (e) { if (e.code === 'wrong') { leftOv = e.left; } else { v = ''; dots(); el.querySelector('#plerr').textContent = e.message || 'Could not unlock'; if (e.code === 'gone') { close(); onFail(e.message); return; } busy = false; return; } }
    if (res) { close(); onUnlock(pin); return; }
    tries++; v = ''; dots(); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); navigator.vibrate?.(60);
    const left = leftOv != null ? leftOv : 5 - tries;
    if (left <= 0) { close(); onFail('wrong'); return; }
    el.querySelector('#plerr').textContent = `Wrong PIN — ${left} ${left === 1 ? 'try' : 'tries'} left`; busy = false;
  }
  const onKey = (e) => { if (/^\d$/.test(e.key) || e.key === 'Backspace') push(e.key === 'Backspace' ? '⌫' : e.key); };
  addEventListener('keydown', onKey);
  el.addEventListener('click', (e) => { const b = e.target.closest('.pl-k'); if (b) push(b.dataset.k); });
  el.querySelector('#pluse').addEventListener('click', () => { close(); onFail(); });
  return close;
}
