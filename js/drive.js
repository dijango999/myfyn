// OneDrive access through Microsoft Graph, limited to MyFyn's own folder (OneDrive › Apps › MyFyn).
// Every write carries the file version (eTag) it was based on, so a newer copy is never overwritten.
import { CONFIG } from './config.js';
import { accessToken } from './auth.js';

export class DriveError extends Error {
  constructor(m, status, code) { super(m); this.name = 'DriveError'; this.status = status; this.code = code; }
  get conflict() { return this.status === 412 || this.status === 409; }
  get offline() { return this.status === 0; }
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const ROOT = '/me/drive/special/approot';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gfetch(path, { method = 'GET', headers = {}, body, json, raw = false } = {}, attempt = 0) {
  const h = { Authorization: `Bearer ${await accessToken()}`, ...headers };
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  let r;
  try { r = await fetch(CONFIG.graph + path, { method, headers: h, body }); }
  catch { throw new DriveError('No internet connection — nothing was saved.', 0, 'offline'); }
  if ((r.status === 429 || r.status === 503 || r.status === 504) && attempt < 3) {
    const wait = Math.min(8000, (+r.headers.get('Retry-After') || 1) * 1000 * (attempt + 1));
    await sleep(wait); return gfetch(path, { method, headers, body, raw }, attempt + 1);
  }
  if (raw) return r;
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new DriveError(j.error?.message || `OneDrive error ${r.status}`, r.status, j.error?.code);
  return j;
}

/** Make sure OneDrive › Apps › MyFyn exists (Graph creates it on first access). */
export async function ensureRoot() { return gfetch(`${ROOT}?$select=id,name`); }

/** Item metadata or null if it does not exist. */
export async function stat(rel) {
  try { return await gfetch(`${ROOT}:/${enc(rel)}?$select=id,name,size,eTag,lastModifiedDateTime,@microsoft.graph.downloadUrl`); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

/** Text content + eTag, or null if missing. */
export async function readText(rel) {
  const it = await stat(rel);
  if (!it) return null;
  const url = it['@microsoft.graph.downloadUrl'];
  let r;
  try { r = url ? await fetch(url, { cache: 'no-store' }) : await gfetch(`${ROOT}:/${enc(rel)}:/content`, { raw: true }); }
  catch { throw new DriveError('No internet connection.', 0, 'offline'); }
  if (!r.ok) throw new DriveError(`Could not download ${rel} (${r.status})`, r.status);
  return { text: await r.text(), eTag: it.eTag, modified: it.lastModifiedDateTime, size: it.size };
}

/**
 * Write text. ifMatch = the eTag this change was based on (412 if someone else saved first);
 * create = true refuses to overwrite an existing file (409).
 */
export async function writeText(rel, text, { ifMatch, create = false } = {}) {
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (ifMatch) headers['If-Match'] = ifMatch;
  const conflict = create ? 'fail' : 'replace';
  if (text.length > 3.5 * 1024 * 1024) return uploadLarge(rel, text, { ifMatch, conflict });
  return gfetch(`${ROOT}:/${enc(rel)}:/content?@microsoft.graph.conflictBehavior=${conflict}`, { method: 'PUT', headers, body: text });
}

async function uploadLarge(rel, text, { ifMatch, conflict }) {
  const headers = ifMatch ? { 'If-Match': ifMatch } : {};
  const s = await gfetch(`${ROOT}:/${enc(rel)}:/createUploadSession`, { method: 'POST', headers, json: { item: { '@microsoft.graph.conflictBehavior': conflict } } });
  const bytes = new TextEncoder().encode(text), CH = 16 * 320 * 1024; // 5 MiB chunks; Graph needs multiples of 320 KiB
  let res;
  for (let i = 0; i < bytes.length; i += CH) {
    const part = bytes.subarray(i, Math.min(i + CH, bytes.length));
    let r; try { r = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${i}-${i + part.length - 1}/${bytes.length}` }, body: part }); }
    catch { throw new DriveError('No internet connection — upload stopped.', 0, 'offline'); }
    if (!r.ok && r.status !== 202) throw new DriveError(`Upload failed (${r.status})`, r.status);
    res = await r.json().catch(() => null);
  }
  return res;
}

/** Files directly inside a folder: [{name, size, eTag, modified}]. Missing folder = []. */
export async function list(folder) {
  try {
    const out = []; let next = `${folder ? `${ROOT}:/${enc(folder)}:` : ROOT}/children?$select=name,size,eTag,lastModifiedDateTime,file&$top=200`;
    while (next) { const j = await gfetch(next); out.push(...j.value.filter((v) => v.file).map((v) => ({ name: v.name, size: v.size, eTag: v.eTag, modified: v.lastModifiedDateTime }))); next = j['@odata.nextLink']?.replace(CONFIG.graph, ''); }
    return out;
  } catch (e) { if (e.status === 404) return []; throw e; }
}

/** Moves a file to the OneDrive recycle bin (recoverable for 30 days). */
export async function remove(rel) {
  try { await gfetch(`${ROOT}:/${enc(rel)}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) throw e; }
}

/** Ids needed to point another account at a folder in this app folder (creating it if needed): { id, driveId, webUrl }. */
export async function folderInfo(rel) {
  const sel = '$select=id,name,webUrl,parentReference,folder';
  try { const it = await gfetch(`${ROOT}:/${enc(rel)}?${sel}`); return { id: it.id, driveId: it.parentReference?.driveId, webUrl: it.webUrl }; }
  catch (e) { if (e.status !== 404) throw e; }
  const it = await gfetch(`${ROOT}/children`, { method: 'POST', json: { name: rel, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' } });
  return { id: it.id, driveId: it.parentReference?.driveId, webUrl: it.webUrl };
}
