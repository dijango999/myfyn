// Reads the renovation budget and payments that Reno App keeps in OneDrive (tracker.json). Read-only: MyFin never
// changes Reno App's file. Uses the same optional read-only OneDrive permission as the My Gold link.
import * as A from './auth.js';
import { CONFIG } from './config.js';

const G = CONFIG.graph || 'https://graph.microsoft.com/v1.0';
async function get(path, tok) {
  let r; try { r = await fetch(G + path, { headers: { Authorization: `Bearer ${tok}` } }); } catch { throw new Error('No internet connection.'); }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`OneDrive said ${r.status}.`);
  return r.json();
}
async function text(meta) {
  const r = await fetch(meta['@microsoft.graph.downloadUrl'], { cache: 'no-store' });
  if (!r.ok) throw new Error('Could not download it.'); return r.text();
}
/** Returns { budget, paid, pending, remaining, payments, cur:'INR', updated } in rupees, or throws a plain-language Error. */
export async function fetchReno() {
  const tok = await A.goldToken();
  const pm = await get('/me/drive/root:/Apps/Reno%20App/location.json', tok);
  if (!pm) throw new Error('I could not find Reno App in your OneDrive. Open Reno App once, then try again.');
  let ptr; try { ptr = JSON.parse(await text(pm)); } catch { throw new Error('Reno App\'s location file could not be read.'); }
  if (!ptr?.driveId || !ptr?.id) throw new Error('Reno App\'s location file is incomplete.');
  const tm = await get(`/drives/${encodeURIComponent(ptr.driveId)}/items/${encodeURIComponent(ptr.id)}:/tracker.json`, tok);
  if (!tm) throw new Error('Reno App has no data yet.');
  let d; try { d = JSON.parse(await text(tm)); } catch { throw new Error('Reno App\'s data file could not be read.'); }
  return summarise(d, tm.lastModifiedDateTime);
}
/** The budget figures MyFin needs, worked out the same way Reno App does. Pure, so it can be tested. */
export function summarise(d, updated = '') {
  if (!d || typeof d !== 'object') throw new Error('That is not a Reno App file.');
  const num = (v) => (Number.isFinite(+v) ? +v : 0);
  const pays = Array.isArray(d.payments) ? d.payments : [], cats = Array.isArray(d.categories) ? d.categories : [];
  const isPaid = (p) => !p.status || p.status === 'Paid';
  const paid = pays.filter(isPaid).reduce((s, p) => s + num(p.amount), 0);
  const pending = pays.filter((p) => !isPaid(p)).reduce((s, p) => s + num(p.amount), 0);
  const planned = cats.reduce((s, c) => s + num(c.quoted) * (1 + num(c.contingency)), 0);
  const budget = num(d.totalBudget) || planned;
  const remaining = Math.max(0, budget - paid, pending);
  return { budget: Math.round(budget), paid: Math.round(paid), pending: Math.round(pending), remaining: Math.round(remaining), payments: pays.length, cur: 'INR', updated: String(updated || d.savedAt || '').slice(0, 25) };
}
