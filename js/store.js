// The encrypted vault: keyring, documents, saving with conflict checks, backups and restore.
// Layout in OneDrive › Apps › MyFyn:
//   keyring.json            wrapped (locked) keys and key-derivation settings — no plain keys
//   db/manifest.bin         encrypted: which random file name holds which document
//   db/<random>.bin         encrypted documents
//   backups/<date>-<id>.bin encrypted snapshots of every document
//   inbox/                  items sealed to MyFin's inbox key by other apps (phase 3+)
import { CONFIG } from './config.js';
import * as D from './drive.js';
import * as C from './crypto.js';

const KEYRING = 'keyring.json', MANIFEST = 'db/manifest.bin';
const SCHEMA = 1;
export const DEFAULT_SETTINGS = { primaryCurrency: 'AED', secondaryCurrency: 'INR', numberFormat: 'international', hideAmounts: false, theme: 'system', lockMinutes: '5' };
/** Settings as a plain object, defaults filled in. */
export function settings() { const r = records('settings'); return { ...DEFAULT_SETTINGS, ...Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x.v])) }; }
export async function setSetting(key, value) { return mutate('settings', (r) => { r[key] = { v: value }; }); }
const listeners = new Set();
export const on = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = (type, detail = {}) => listeners.forEach((fn) => { try { fn(type, detail); } catch {} });

const S = { damaged: new Set(), keyring: null, keyringETag: null, dk: null, manifest: null, manifestETag: null, docs: new Map(), dirty: new Set(), inbox: null, saving: null };
const device = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Browser');
const now = () => new Date().toISOString();
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

export const isUnlocked = () => !!S.dk;
export const keyring = () => S.keyring;
export const hasUnsaved = () => S.dirty.size > 0;
export const damaged = () => [...S.damaged];
export const docNames = () => [...S.docs.keys()];

// ------------------------------------------------------------------ keyring
export async function loadKeyring() {
  await D.ensureRoot();
  const f = await D.readText(KEYRING);
  if (!f) { S.keyring = null; S.keyringETag = null; return null; }
  const k = JSON.parse(f.text);
  if (k.format !== 'myfyn-keyring' || k.v !== 1) throw new Error('keyring.json is not a MyFin keyring.');
  S.keyring = k; S.keyringETag = f.eTag; return k;
}
async function saveKeyring(next) {
  const r = await D.writeText(KEYRING, JSON.stringify(next, null, 1), { ifMatch: S.keyringETag });
  S.keyring = next; S.keyringETag = r.eTag;
}

/** First run: create keys, keyring, manifest and the first documents. */
export async function createVault(password, recoveryKey) {
  if (await D.stat(KEYRING)) throw new Error('A MyFin vault already exists in this OneDrive. Unlock it instead.');
  const dk = await C.newDataKey();
  const pk = await C.passwordKey(password, { ops: CONFIG.kdf.ops, memMiB: CONFIG.kdf.memMiB });
  const inbox = await C.newInboxKeys();
  const keyring = {
    format: 'myfyn-keyring', v: 1, created: now(),
    kdf: { alg: 'argon2id13', ops: pk.ops, memMiB: pk.memMiB, salt: pk.salt },
    wraps: { password: await C.wrap(pk.key, dk.raw, 'myfyn:dk:password'), recovery: await C.wrap(await C.recoveryKek(recoveryKey), dk.raw, 'myfyn:dk:recovery'), passkeys: [] },
    inbox: { publicKey: inbox.publicKey, secret: await C.seal(dk.key, 'inbox-secret', inbox.secretKey) },
    recoveryConfirmed: now(),
  };
  const r = await D.writeText(KEYRING, JSON.stringify(keyring, null, 1), { create: true });
  S.keyring = keyring; S.keyringETag = r.eTag; S.dk = dk; S.inbox = inbox;
  S.manifest = { schema: SCHEMA, files: {}, created: now() }; S.manifestETag = null; S.docs.clear();
  await log('vault-created', 'Vault created and encrypted');
  // One record per setting, so two devices changing different settings never overwrite each other.
  await mutate('settings', (rec) => { for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) rec[k] = { v }; });
  await backupNow('first');
  emit('unlocked');
}

async function useDataKey(raw) {
  S.dk = { raw, key: await C.dataKeyFromRaw(raw) };
  S.inbox = { publicKey: S.keyring.inbox.publicKey, secretKey: await C.open(S.dk.key, 'inbox-secret', S.keyring.inbox.secret) };
  await loadAll();
  emit('unlocked');
}

export async function unlockWithPassword(password) {
  const k = S.keyring || await loadKeyring();
  const pk = await C.passwordKey(password, k.kdf);
  let raw; try { raw = await C.unwrap(pk.key, k.wraps.password, 'myfyn:dk:password'); } catch { throw new Error('Wrong master password.'); }
  await useDataKey(raw); await log('unlock', 'Unlocked with master password');
}
export async function unlockWithRecovery(recoveryKey) {
  const k = S.keyring || await loadKeyring();
  let raw; try { raw = await C.unwrap(await C.recoveryKek(recoveryKey), k.wraps.recovery, 'myfyn:dk:recovery'); } catch (e) { throw new Error(e.message.includes('12 groups') ? e.message : 'That recovery key does not match this vault.'); }
  await useDataKey(raw); await log('unlock-recovery', 'Unlocked with recovery key');
}
export async function unlockWithPasskey() {
  const k = S.keyring || await loadKeyring();
  if (!k.wraps.passkeys.length) throw new Error(`${C.bioName()} is not set up yet.`);
  await useDataKey(await C.unlockWithPasskey(k.wraps.passkeys)); await log('unlock-passkey', `Unlocked with ${C.bioName()}`);
}

export const dataKeyRaw = () => S.dk?.raw || null;
/** Opens the vault with a data key recovered from this device's PIN record. */
export async function unlockWithDeviceKey(raw) {
  await (S.keyring || loadKeyring());
  try { await useDataKey(raw); } catch { lock(); throw new Error('This device\'s saved PIN no longer matches the vault. Use the master password.'); }
  await log('unlock-pin', 'Unlocked with PIN');
}

// Opening with the Microsoft sign-in alone (chosen by the owner, Dec 2026): the vault key is kept in keyring.json in
// OneDrive › Apps › MyFyn, so anyone signed in to this Microsoft account can open MyFin. Files stay encrypted at rest,
// but the protection is now the Microsoft account itself (use a strong password and two-step verification there).
export const accountOpenOn = () => !!S.keyring?.wraps?.account;
export async function enableAccountOpen() {
  if (!S.dk || !S.keyring || S.keyring.wraps?.account) return;
  await saveKeyring({ ...S.keyring, wraps: { ...S.keyring.wraps, account: { key: C.b64(S.dk.raw), since: now() } } });
  await log('account-open', 'MyFin now opens with your Microsoft sign-in alone');
}
export async function unlockWithAccount() {
  const k = S.keyring || await loadKeyring();
  if (!k?.wraps?.account) throw new Error('This vault still needs the recovery key once.');
  await useDataKey(C.unb64(k.wraps.account.key));
}

/** Clears every key and every decrypted value from memory. */
export function lock() {
  if (S.dk) C.zero(S.dk.raw);
  S.dk = null; S.inbox = null; S.damaged.clear(); S.manifest = null; S.manifestETag = null; S.docs.clear(); S.dirty.clear();
  emit('locked');
}

// ------------------------------------------------------------------ key management (must be unlocked)
async function needUnlocked() { if (!S.dk) throw new Error('Unlock first.'); await loadKeyring(); }

export async function changePassword(current, next) {
  await needUnlocked();
  const old = await C.passwordKey(current, S.keyring.kdf);
  try { await C.unwrap(old.key, S.keyring.wraps.password, 'myfyn:dk:password'); } catch { throw new Error('Your current master password is wrong.'); }
  const pk = await C.passwordKey(next, { ops: CONFIG.kdf.ops, memMiB: CONFIG.kdf.memMiB });
  await saveKeyring({ ...S.keyring, kdf: { alg: 'argon2id13', ops: pk.ops, memMiB: pk.memMiB, salt: pk.salt }, wraps: { ...S.keyring.wraps, password: await C.wrap(pk.key, S.dk.raw, 'myfyn:dk:password') } });
  await log('password-changed', 'Master password changed');
}
/** After a recovery-key unlock the old password is unknown: lock the data key with a new one. */
export async function resetPassword(next) {
  await needUnlocked();
  const pk = await C.passwordKey(next, { ops: CONFIG.kdf.ops, memMiB: CONFIG.kdf.memMiB });
  await saveKeyring({ ...S.keyring, kdf: { alg: 'argon2id13', ops: pk.ops, memMiB: pk.memMiB, salt: pk.salt }, wraps: { ...S.keyring.wraps, password: await C.wrap(pk.key, S.dk.raw, 'myfyn:dk:password') } });
  await log('password-reset', 'Master password replaced after recovery-key unlock');
}
export async function replaceRecoveryKey(recoveryKey) {
  await needUnlocked();
  await saveKeyring({ ...S.keyring, recoveryConfirmed: now(), wraps: { ...S.keyring.wraps, recovery: await C.wrap(await C.recoveryKek(recoveryKey), S.dk.raw, 'myfyn:dk:recovery') } });
  await log('recovery-replaced', 'New recovery key created; the old one no longer works');
}
/** A reminder of WHERE the recovery key is kept (shown before unlocking, so never the key itself). */
export async function setRecoveryHint(text) {
  await needUnlocked();
  await saveKeyring({ ...S.keyring, recoveryHint: String(text || '').slice(0, 140) || null });
}
export async function verifyRecoveryKey(recoveryKey) {
  await needUnlocked();
  try { await C.unwrap(await C.recoveryKek(recoveryKey), S.keyring.wraps.recovery, 'myfyn:dk:recovery'); } catch { return false; }
  await saveKeyring({ ...S.keyring, recoveryConfirmed: now() }); await log('recovery-verified', 'Recovery key checked'); return true;
}
export async function addPasskey() {
  await needUnlocked();
  const w = await C.addPasskey(S.dk.raw);
  await saveKeyring({ ...S.keyring, wraps: { ...S.keyring.wraps, passkeys: [...S.keyring.wraps.passkeys.filter((p) => p.credId !== w.credId), w] } });
  await log('passkey-added', `${C.bioName()} turned on for ${w.device}`);
}
export async function removePasskey(credId) {
  await needUnlocked();
  const p = S.keyring.wraps.passkeys.find((x) => x.credId === credId);
  await saveKeyring({ ...S.keyring, wraps: { ...S.keyring.wraps, passkeys: S.keyring.wraps.passkeys.filter((x) => x.credId !== credId) } });
  await log('passkey-removed', `${C.bioName()} removed for ${p?.device || 'a device'}`);
}

// ------------------------------------------------------------------ documents
// A document is { schema, records: { id: {..., _u: updatedAt, _by: device} }, deleted: { id: when } }.
// Merging two copies keeps, for every id, whichever side changed it last — nothing is silently dropped.
const emptyDoc = () => ({ schema: SCHEMA, records: {}, deleted: {} });

async function loadAll() {
  const m = await D.readText(MANIFEST);
  if (!m) { S.manifest = { schema: SCHEMA, files: {}, created: now() }; S.manifestETag = null; S.docs.clear(); return; }
  S.manifest = await C.open(S.dk.key, 'manifest', m.text); S.manifestETag = m.eTag;
  if (S.manifest.schema > SCHEMA) throw new Error('This vault was saved by a newer MyFin. Reload to update the app.');
  S.docs.clear(); S.damaged.clear();
  await Promise.all(Object.entries(S.manifest.files).map(async ([name, id]) => {
    const f = await D.readText(`db/${id}.bin`);
    if (!f) { S.damaged.add(name); return; }
    // A damaged file doesn't block unlocking (you need to get in to restore a backup), but it can't be edited.
    let data; try { data = await C.open(S.dk.key, name, f.text); } catch { S.damaged.add(name); return; }
    S.docs.set(name, { id, eTag: f.eTag, data });
  }));
}

/** Re-reads everything from OneDrive (changes made on another device). Unsaved changes are saved first. */
export async function reload() {
  if (!S.dk) throw new Error('Unlock first.');
  if (S.dirty.size) await flush();
  await loadAll(); emit('reloaded');
}

/** A copy of a document's records (read-only view). */
export function records(name) { const d = S.docs.get(name); return clone(d?.data.records || {}); }

function mergeDocs(local, remote) {
  const out = emptyDoc();
  const ids = new Set([...Object.keys(local.records), ...Object.keys(remote.records), ...Object.keys(local.deleted), ...Object.keys(remote.deleted)]);
  for (const id of ids) {
    const l = local.records[id], r = remote.records[id];
    const del = [local.deleted[id], remote.deleted[id]].filter(Boolean).sort().at(-1);
    const rec = !l ? r : !r ? l : (l._u || '') >= (r._u || '') ? l : r;
    if (del && (!rec || del >= (rec._u || ''))) out.deleted[id] = del; else if (rec) out.records[id] = rec;
  }
  return out;
}

/**
 * Changes a document and saves it. fn(records) edits the records object in place.
 * Resolves only after OneDrive has accepted the change.
 */
export async function mutate(name, fn) {
  if (!S.dk) throw new Error('Locked — unlock to make changes.');
  if (S.damaged.has(name)) throw new Error(`"${name}" is damaged or missing in OneDrive — restore a backup from Security before changing it.`);
  if (!navigator.onLine) { emit('status', { state: 'offline' }); throw new D.DriveError('You are offline — MyFin can only save when connected.', 0, 'offline'); }
  const cur = S.docs.get(name) || { id: null, eTag: null, data: emptyDoc() };
  const before = clone(cur.data.records);
  const recs = clone(cur.data.records);
  fn(recs);
  const t = now(), data = { schema: SCHEMA, records: {}, deleted: { ...cur.data.deleted } };
  for (const [id, r] of Object.entries(recs)) data.records[id] = JSON.stringify(r) === JSON.stringify(before[id]) ? r : { ...r, _u: t, _by: device() };
  for (const id of Object.keys(before)) if (!(id in recs)) data.deleted[id] = t;
  S.docs.set(name, { ...cur, data }); S.dirty.add(name);
  return flush();
}

/** Saves every changed document, then the manifest. Safe to call again after a failure. */
export function flush() {
  S.saving ||= (async () => {
    emit('status', { state: 'saving' });
    try {
      while (S.dirty.size) for (const name of [...S.dirty]) await saveDoc(name);
      emit('status', { state: 'saved', at: now() });
    } catch (e) {
      emit('status', { state: e.offline ? 'offline' : 'error', message: e.message });
      throw e;
    } finally { S.saving = null; }
  })();
  return S.saving;
}

async function saveDoc(name, attempt = 0) {
  const d = S.docs.get(name);
  let id = d.id, isNew = false;
  if (!id) { id = C.randomId(); isNew = true; }
  try {
    const r = await D.writeText(`db/${id}.bin`, await C.seal(S.dk.key, name, d.data), isNew ? { create: true } : { ifMatch: d.eTag });
    S.docs.set(name, { id, eTag: r.eTag, data: d.data });
    if (isNew) await saveManifest((m) => { m.files[name] = id; });
    S.dirty.delete(name);
  } catch (e) {
    if (!(e instanceof D.DriveError) || !e.conflict || attempt > 2) throw e;
    // Someone (another device) saved first: download theirs, merge record by record, try again.
    const f = await D.readText(`db/${id}.bin`);
    if (f) {
      const remote = await C.open(S.dk.key, name, f.text);
      S.docs.set(name, { id, eTag: f.eTag, data: mergeDocs(d.data, remote) });
      emit('merged', { name });
    }
    return saveDoc(name, attempt + 1);
  }
}

async function saveManifest(fn, attempt = 0) {
  const m = clone(S.manifest); fn(m); m.updated = now();
  try {
    const r = await D.writeText(MANIFEST, await C.seal(S.dk.key, 'manifest', m), S.manifestETag ? { ifMatch: S.manifestETag } : { create: true });
    S.manifest = m; S.manifestETag = r.eTag;
  } catch (e) {
    if (!(e instanceof D.DriveError) || !e.conflict || attempt > 2) throw e;
    const f = await D.readText(MANIFEST);
    const remote = await C.open(S.dk.key, 'manifest', f.text);
    S.manifest = { ...remote, files: { ...remote.files, ...S.manifest.files } }; S.manifestETag = f.eTag;
    return saveManifest(fn, attempt + 1);
  }
}

// ------------------------------------------------------------------ security log
export async function log(type, text) {
  if (!S.dk) return;
  const id = `${Date.now().toString(36)}-${C.randomId(4)}`;
  try { await mutate('security-log', (r) => { r[id] = { type, text, at: now(), device: device() }; }); } catch {}
}
export function securityLog() { return Object.values(records('security-log')).sort((a, b) => (b.at > a.at ? 1 : -1)); }

// ------------------------------------------------------------------ backups
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

export async function listBackups() {
  return (await D.list('backups')).filter((f) => f.name.endsWith('.bin')).sort((a, b) => (a.name < b.name ? 1 : -1));
}

export async function backupNow(reason = 'manual') {
  if (!S.dk) throw new Error('Unlock first.');
  const files = {}; for (const [name, d] of S.docs) files[name] = d.data;
  const body = { schema: SCHEMA, created: now(), reason, device: device(), files };
  const snapshot = { ...body, sha256: await C.sha256(JSON.stringify(body)) };
  const fname = `backups/${stamp()}-${C.randomId(3)}.bin`;
  await D.writeText(fname, await C.seal(S.dk.key, 'backup', snapshot), { create: true });
  await pruneBackups();
  return fname;
}

async function pruneBackups() {
  const all = await listBackups();
  for (const f of all.slice(CONFIG.keepBackups)) await D.remove(`backups/${f.name}`);
}

/** Backs up once a day, on the first unlock of the day. */
export async function dailyBackup() {
  const latest = (await listBackups())[0];
  if (!latest || Date.now() - Date.parse(latest.modified) > 20 * 3600e3) return backupNow('daily');
  return null;
}

/** Opens a backup and checks it is complete and unaltered. */
export async function inspectBackup(fileName) {
  const f = await D.readText(`backups/${fileName}`);
  if (!f) throw new Error('That backup no longer exists.');
  let snap; try { snap = await C.open(S.dk.key, 'backup', f.text); } catch { throw new Error('This backup is damaged or was changed — it can\'t be opened, so nothing was restored.'); }
  const { sha256, ...body } = snap;
  if (sha256 !== await C.sha256(JSON.stringify(body))) throw new Error('This backup failed its integrity check — it was not restored.');
  return snap;
}

/** Replaces every document with the backup's copy. A safety backup of the current state is taken first. */
export async function restoreBackup(fileName) {
  const snap = await inspectBackup(fileName);
  await backupNow('before-restore');
  const t = now();
  for (const [name, data] of Object.entries(snap.files)) {
    const cur = S.docs.get(name) || (S.manifest.files[name] ? { id: S.manifest.files[name], eTag: null } : null);
    S.damaged.delete(name);
    S.docs.set(name, { id: cur?.id || null, eTag: cur?.eTag || null, data });
    S.dirty.add(name);
  }
  // Documents that did not exist at backup time are kept but emptied, so nothing is deleted outright.
  for (const [name, cur] of S.docs) if (!(name in snap.files)) { S.docs.set(name, { ...cur, data: { ...emptyDoc(), deleted: Object.fromEntries(Object.keys(cur.data.records).map((id) => [id, t])) } }); S.dirty.add(name); }
  await flushRestore();
  await log('restore', `Restored the backup from ${snap.created.slice(0, 16).replace('T', ' ')}`);
  emit('restored');
}
async function flushRestore() {
  // A restore must win over the current copy, so each write uses the latest eTag without merging.
  for (const name of [...S.dirty]) {
    const d = S.docs.get(name);
    if (d.id) { const st = await D.stat(`db/${d.id}.bin`); d.eTag = st?.eTag || null; }
    let id = d.id || C.randomId();
    const r = await D.writeText(`db/${id}.bin`, await C.seal(S.dk.key, name, d.data), d.eTag ? { ifMatch: d.eTag } : { create: true });
    S.docs.set(name, { id, eTag: r.eTag, data: d.data });
    if (!d.id) await saveManifest((m) => { m.files[name] = id; });
    S.dirty.delete(name);
  }
  emit('status', { state: 'saved', at: now() });
}

// ------------------------------------------------------------------ inbox
export const inboxPublicKey = () => S.keyring?.inbox?.publicKey;
export async function openInboxItem(sealed) { if (!S.inbox) throw new Error('Unlock first.'); return C.openFromInbox(S.inbox, sealed); }

/** Facts for the status screen — no secrets. */
export async function health() {
  const backups = await listBackups().catch(() => []);
  return {
    documents: S.docs.size,
    passkeys: (S.keyring?.wraps.passkeys || []).map(({ credId, device: dv, added }) => ({ credId, device: dv, added })),
    recoveryConfirmed: S.keyring?.recoveryConfirmed,
    kdf: S.keyring?.kdf && { alg: S.keyring.kdf.alg, memMiB: S.keyring.kdf.memMiB, ops: S.keyring.kdf.ops },
    lastBackup: backups[0]?.modified || null,
    backups: backups.length,
  };
}
