// PIN unlock on this device. After the master password has been typed once, the vault key is kept here in
// two layers: locked by a key made from the PIN (Argon2id), then locked again by a non-extractable key that
// never leaves this browser's storage. Five wrong PINs delete it, and the master password is needed again.
import * as C from './crypto.js';

const DB = 'myfyn-device', ST = 'k', REC = 'pin', MAX = 5, KDF = { ops: 3, memMiB: 64 };
const open = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function tx(mode, fn) { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(ST, mode), s = t.objectStore(ST); const q = fn(s); t.oncomplete = () => { db.close(); res(q?.result); }; t.onerror = t.onabort = () => { db.close(); rej(t.error); }; }); }
const get = () => tx('readonly', (s) => s.get(REC)).catch(() => null);
const put = (v) => tx('readwrite', (s) => s.put(v, REC));
export const clear = () => tx('readwrite', (s) => s.delete(REC)).catch(() => {});
export const has = async () => !!(await get());
const AAD_PIN = 'myfyn:dk:pin', AAD_DEV = 'myfyn:dk:device';

/** Stores the data key for PIN unlock on this device (replaces any earlier one). */
export async function save(dkRaw, pin) {
  const pk = await C.passwordKey(pin, KDF);
  const inner = await C.wrap(pk.key, dkRaw, AAD_PIN);
  const deviceKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(AAD_DEV) }, deviceKey, new TextEncoder().encode(JSON.stringify(inner)));
  await put({ v: 1, deviceKey, salt: pk.salt, ...KDF, iv: C.b64(iv), ct: C.b64(ct), tries: 0 });
}

/** Returns the data key for a correct PIN. Throws Error with .code 'wrong' (tries left in .left), 'gone' (wiped or never set). */
export async function unlock(pin) {
  const r = await get(); if (!r) throw Object.assign(new Error('PIN unlock is not set up on this device.'), { code: 'gone' });
  const tries = (r.tries || 0) + 1;
  if (tries > MAX) { await clear(); throw Object.assign(new Error('Too many wrong PINs.'), { code: 'gone' }); }
  await put({ ...r, tries });                       // counted before checking, so closing the app can't reset it
  try {
    const innerText = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: C.unb64(r.iv), additionalData: new TextEncoder().encode(AAD_DEV) }, r.deviceKey, C.unb64(r.ct));
    const pk = await C.passwordKey(pin, { salt: r.salt, ops: r.ops, memMiB: r.memMiB });
    const raw = await C.unwrap(pk.key, JSON.parse(new TextDecoder().decode(innerText)), AAD_PIN);
    await put({ ...r, tries: 0 }); return raw;
  } catch {
    const left = MAX - tries;
    if (left <= 0) { await clear(); throw Object.assign(new Error('Too many wrong PINs.'), { code: 'gone' }); }
    throw Object.assign(new Error('Wrong PIN'), { code: 'wrong', left });
  }
}

// ---- "Open without unlocking" (temporary convenience, on request). The vault key is kept on this device
// locked only by a non-extractable device key, so the app opens with no password or PIN until it is turned off.
const OPEN = 'open';
export async function openSave(dkRaw) {
  const deviceKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode('myfyn:dk:open') }, deviceKey, dkRaw);
  await tx('readwrite', (s) => s.put({ v: 1, deviceKey, iv: C.b64(iv), ct: C.b64(ct) }, OPEN));
}
export const openHas = async () => !!(await tx('readonly', (s) => s.get(OPEN)).catch(() => null));
export const openClear = () => tx('readwrite', (s) => s.delete(OPEN)).catch(() => {});
export async function openKey() {
  const r = await tx('readonly', (s) => s.get(OPEN)); if (!r) throw new Error('not set');
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: C.unb64(r.iv), additionalData: new TextEncoder().encode('myfyn:dk:open') }, r.deviceKey, C.unb64(r.ct)));
}
