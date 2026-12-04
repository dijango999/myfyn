// All encryption happens here, on the device, with reviewed primitives only:
//   • Argon2id (libsodium) turns the master password into a key-encryption key
//   • AES-256-GCM (WebCrypto) encrypts every file, with a fresh random 96-bit nonce each time
//   • HKDF-SHA256 turns the recovery key / passkey PRF output into key-encryption keys
//   • X25519 sealed boxes (libsodium) let other apps drop items into MyFyn's inbox
// No custom cryptography. Plain keys never leave memory and are zeroed on lock.
import sodium from '../vendor/sodium.mjs';

const te = new TextEncoder(), td = new TextDecoder();
export const b64 = (u8) => { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export const randomId = (n = 12) => Array.from(randomBytes(n), (b) => b.toString(16).padStart(2, '0')).join('');
export const zero = (u8) => { if (u8 && u8.fill) u8.fill(0); };

let ready = null;
export const sodiumReady = () => (ready ||= sodium.ready.then(() => sodium));

// ------------------------------------------------------------------ keys
async function aesKey(raw, usages = ['encrypt', 'decrypt']) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usages);
}

/** Master password → AES key (Argon2id). Returns { key, salt, ops, memMiB }. */
export async function passwordKey(password, { salt, ops, memMiB }) {
  const s = await sodiumReady();
  const saltBytes = salt ? unb64(salt) : s.randombytes_buf(s.crypto_pwhash_SALTBYTES);
  const raw = s.crypto_pwhash(32, password.normalize('NFKC'), saltBytes, ops, memMiB * 1024 * 1024, s.crypto_pwhash_ALG_ARGON2ID13);
  const key = await aesKey(raw); zero(raw);
  return { key, salt: b64(saltBytes), ops, memMiB };
}

async function hkdfKey(secret, info) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(info) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** A new random data key. Returns { raw, key }; raw is kept only to re-wrap it. */
export async function newDataKey() { const raw = randomBytes(32); return { raw, key: await aesKey(raw) }; }
export async function dataKeyFromRaw(raw) { return aesKey(raw); }

/** Lock (wrap) a data key with a key-encryption key. aad binds it to its purpose. */
export async function wrap(kek, raw, aad) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, kek, raw);
  return { iv: b64(iv), ct: b64(ct) };
}
export async function unwrap(kek, w, aad) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv), additionalData: te.encode(aad) }, kek, unb64(w.ct)));
}

// ------------------------------------------------------------------ files
/** Encrypts a JSON value into an envelope bound to its logical name. */
export async function seal(key, name, value) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('myfyn:' + name) }, key, te.encode(JSON.stringify(value)));
  return JSON.stringify({ v: 1, alg: 'A256GCM', n: name, iv: b64(iv), ct: b64(ct) });
}
/** Opens an envelope; fails if it was altered, swapped with another file, or the key is wrong. */
export async function open(key, name, text) {
  let env; try { env = JSON.parse(text); } catch { throw new Error(`${name}: not a MyFyn file`); }
  if (env.v !== 1 || env.alg !== 'A256GCM' || env.n !== name) throw new Error(`${name}: unexpected file format`);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv), additionalData: te.encode('myfyn:' + name) }, key, unb64(env.ct));
  return JSON.parse(td.decode(pt));
}

export async function sha256(text) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(text))), (b) => b.toString(16).padStart(2, '0')).join(''); }

// ------------------------------------------------------------------ recovery key
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U
export function newRecoveryKey() {
  const bytes = randomBytes(30); // 240 bits → exactly 48 characters
  let bits = '', out = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  zero(bytes);
  return out.match(/.{4}/g).join('-'); // 12 groups of 4
}
export function normaliseRecoveryKey(input) {
  const s = String(input || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{48}$/.test(s)) return null;
  return s.match(/.{4}/g).join('-');
}
export async function recoveryKek(recoveryKey) {
  const norm = normaliseRecoveryKey(recoveryKey); if (!norm) throw new Error('That recovery key is not complete — it has 12 groups of 4 characters.');
  return hkdfKey(te.encode(norm), 'myfyn-recovery-v1');
}

// ------------------------------------------------------------------ inbox (sealed boxes)
export async function newInboxKeys() { const s = await sodiumReady(); const k = s.crypto_box_keypair(); return { publicKey: b64(k.publicKey), secretKey: b64(k.privateKey) }; }
export async function sealForInbox(publicKeyB64, value) { const s = await sodiumReady(); return b64(s.crypto_box_seal(te.encode(JSON.stringify(value)), unb64(publicKeyB64))); }
export async function openFromInbox(keys, sealedB64) {
  const s = await sodiumReady();
  return JSON.parse(td.decode(s.crypto_box_seal_open(unb64(sealedB64), unb64(keys.publicKey), unb64(keys.secretKey))));
}

// ------------------------------------------------------------------ Face ID / Touch ID (passkey PRF)
const b64u = (u8) => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
export const bioName = () => (/iPhone|iPad/.test(navigator.userAgent) ? 'Face ID' : /Mac/.test(navigator.userAgent) ? 'Touch ID' : 'Device unlock');
export const bioAvailable = async () => !!(window.PublicKeyCredential && navigator.credentials?.create && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false));
const deviceName = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'This device');

async function prfGet(creds) {
  const evalByCredential = {}; for (const c of creds) evalByCredential[c.credId] = { first: unb64(c.prfSalt) };
  const a = await navigator.credentials.get({ publicKey: {
    challenge: randomBytes(32), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    hints: ['client-device'], allowCredentials: creds.map((c) => ({ type: 'public-key', id: unb64u(c.credId) })), extensions: { prf: { evalByCredential } },
  } });
  const out = a.getClientExtensionResults()?.prf?.results?.first;
  if (!out) throw new Error(`${bioName()} worked, but this browser can't unlock with it — use Safari, or your master password.`);
  return { credId: b64u(new Uint8Array(a.rawId)), secret: new Uint8Array(out) };
}

/** Registers a passkey on this device and returns a wrap of the data key for the keyring. */
export async function addPasskey(dataKeyRaw) {
  const prfSalt = randomBytes(32);
  const c = await navigator.credentials.create({ publicKey: {
    rp: { name: 'MyFin', id: location.hostname },
    user: { id: randomBytes(16), name: 'MyFin vault', displayName: 'MyFin vault' },
    challenge: randomBytes(32), pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
    timeout: 60000, hints: ['client-device'], extensions: { prf: { eval: { first: prfSalt } } },
  } });
  const credId = b64u(new Uint8Array(c.rawId));
  const ext = c.getClientExtensionResults()?.prf;
  if (!ext || (ext.enabled !== true && !ext.results?.first)) throw Object.assign(new Error(`${bioName()} can't protect encryption keys in this browser.`), { name: 'NoPRF' });
  let secret = ext.results?.first ? new Uint8Array(ext.results.first) : (await prfGet([{ credId, prfSalt: b64(prfSalt) }])).secret;
  const kek = await hkdfKey(secret, 'myfyn-passkey-v1'); zero(secret);
  return { credId, prfSalt: b64(prfSalt), device: deviceName(), added: new Date().toISOString(), ...(await wrap(kek, dataKeyRaw, 'myfyn:dk:passkey')) };
}

/** Unlocks with any registered passkey. Returns the raw data key. */
export async function unlockWithPasskey(passkeys) {
  const { credId, secret } = await prfGet(passkeys);
  const w = passkeys.find((p) => p.credId === credId); if (!w) throw new Error('This passkey is not registered with MyFin.');
  const kek = await hkdfKey(secret, 'myfyn-passkey-v1'); zero(secret);
  try { return await unwrap(kek, w, 'myfyn:dk:passkey'); } catch { throw new Error(`${bioName()} key doesn't match — use your master password.`); }
}
