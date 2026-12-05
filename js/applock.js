// App lock: a 4-digit passcode (6 digits for locks made before 0.10.0) (the same on every device, kept in the encrypted vault) and, per device,
// Face ID / Touch ID through a passkey (iCloud Keychain, or Bitwarden if it is your passkey manager).
// It is a screen lock over a vault that is already open: it keeps people who pick up your phone or Mac out.
// The passcode field is a normal password field, so Bitwarden can save and fill it.
const LEN = 4, BIO = 'myfyn.bio';
/** Digits in this lock's passcode: new locks record it; older ones were 6. */
export const lenOf = (lock) => (lock && lock.len) || 6;
const enc = new TextEncoder();
const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hash(code, salt, it) {
  const k = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256));
}
export const valid = (code) => new RegExp(`^\\d{${LEN}}$`).test(code);
/** The value stored in the vault setting `appLock`. */
export async function make(code) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), it = 310000;
  return { s: b64(salt), h: b64(await hash(code, salt, it)), it, len: code.length, since: new Date().toISOString() };
}
export async function check(lock, code) {
  if (!lock || !new RegExp(`^\\d{${lenOf(lock)}}$`).test(code)) return false;   // the lock's own length (6 for older locks)
  const a = await hash(code, unb64(lock.s), lock.it || 310000), b = unb64(lock.h); let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// ---- Face ID / Touch ID (a passkey for this site, kept per device)
export const bioName = () => (/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'Face ID' : /Mac/.test(navigator.userAgent) ? 'Touch ID' : 'Fingerprint or face');
export const bioCan = () => !!(window.PublicKeyCredential && navigator.credentials?.create);
export const bioOn = () => { try { return !!JSON.parse(localStorage.getItem(BIO) || 'null')?.id; } catch { return false; } };
export const bioOff = () => { try { localStorage.removeItem(BIO); } catch {} };
export async function bioSetup() {
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: 'MyFin', id: location.hostname },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'MyFin app lock', displayName: 'MyFin app lock' },
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000, attestation: 'none',
  } });
  localStorage.setItem(BIO, JSON.stringify({ id: b64(cred.rawId), since: new Date().toISOString() }));
}
async function bioCheck() {
  const r = JSON.parse(localStorage.getItem(BIO) || 'null'); if (!r) return false;
  const got = await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: unb64(r.id) }],
  } });
  return !!got && got.response?.authenticatorData?.byteLength > 32 && (new Uint8Array(got.response.authenticatorData)[32] & 0x04) !== 0; // UV flag: Face ID / Touch ID / device passcode was used
}

/** Full-screen lock. Resolves when unlocked. onForgot() when the user cannot remember the passcode. */
export function gate({ lock, mark, onForgot }) {
  if (document.getElementById('pinlock')) return Promise.resolve();
  const N = lenOf(lock);
  return new Promise((resolve) => {
    const el = document.createElement('div'); el.id = 'pinlock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'MyFin is locked');
    const back = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5H9l-6 7 6 7h12z"/><path d="m12 9 6 6m0-6-6 6"/></svg>';
    const face = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9v4h-1M9.5 15.5a3.5 3.5 0 0 0 5 0"/></svg>';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', bioOn() ? 'bio' : '', '0', 'del'];
    el.innerHTML = `<div class="pl-box"><img src="${mark}" alt="" class="pl-mark"><h2>Enter passcode</h2>
      <form id="plform" autocomplete="on" class="pl-form"><input type="text" name="username" autocomplete="username" value="MyFin" tabindex="-1" aria-hidden="true" class="pl-user">
      <div class="pl-dots" aria-hidden="true">${'<i></i>'.repeat(N)}</div>
      <input id="plin" class="pl-hidden" type="password" name="password" autocomplete="current-password" inputmode="numeric" pattern="[0-9]*" maxlength="${N}" aria-label="Passcode"></form>
      <p class="err" id="plerr" role="alert"></p>
      <div class="pl-pad">${keys.map((k) => k === 'bio' ? `<button type="button" class="pl-k pl-fn" id="plbio" aria-label="Use ${bioName()}">${face}</button>`
        : k === 'del' ? `<button type="button" class="pl-k pl-fn" data-k="del" aria-label="Delete">${back}</button>`
        : k ? `<button type="button" class="pl-k" data-k="${k}">${k}</button>` : '<span></span>').join('')}</div>
      <button type="button" class="link small" id="plforgot">Forgot passcode?</button></div>`;
    document.body.appendChild(el);
    const inp = el.querySelector('#plin'), err = el.querySelector('#plerr'), dots = [...el.querySelectorAll('.pl-dots i')];
    let tries = 0, waitUntil = 0, busy = false;
    const paint = () => dots.forEach((d, i) => d.classList.toggle('on', i < inp.value.length));
    const done = () => { el.remove(); resolve(); };
    async function test() {
      const v = inp.value.replace(/\D/g, '').slice(0, N); if (inp.value !== v) inp.value = v;
      paint();
      if (v.length < N || busy) return;
      if (Date.now() < waitUntil) { err.textContent = `Too many tries. Wait ${Math.ceil((waitUntil - Date.now()) / 1000)} s.`; inp.value = ''; paint(); return; }
      busy = true;
      if (await check(lock, v)) return done();
      tries++; inp.value = ''; paint(); busy = false; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); navigator.vibrate?.(60);
      if (tries >= 5) { waitUntil = Date.now() + 30000 * 2 ** (tries - 5); err.textContent = `Wrong passcode. Wait ${Math.round((waitUntil - Date.now()) / 1000)} s.`; }
      else err.textContent = 'Wrong passcode';
    }
    el.querySelector('#plform').addEventListener('submit', (e) => { e.preventDefault(); test(); });
    inp.addEventListener('input', test);
    // Tapping the dots opens the keyboard, where a password manager (Bitwarden) can fill the passcode.
    el.querySelector('.pl-dots').addEventListener('click', () => inp.focus());
    el.addEventListener('click', (e) => {
      const b = e.target.closest('.pl-k[data-k]'); if (!b) return;
      inp.value = b.dataset.k === 'del' ? inp.value.slice(0, -1) : (inp.value + b.dataset.k).slice(0, N); test();
    });
    const bio = async () => {
      try { if (await bioCheck()) return done(); err.textContent = `${bioName()} was not used. Enter the passcode.`; }
      catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') err.textContent = `${bioName()} did not work here. Enter the passcode.`; }
    };
    el.querySelector('#plbio')?.addEventListener('click', bio);
    el.querySelector('#plforgot').addEventListener('click', () => onForgot?.());
    if (bioOn()) bio(); else if (!/iPhone|iPad|Android/.test(navigator.userAgent)) inp.focus();
  });
}
