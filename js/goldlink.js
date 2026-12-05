// Reads the final gold Zakat amount that the My Gold app publishes (zakat-summary.json). Nothing else of My Gold is read,
// and MyFin never recalculates gold Zakat, so the figure always matches My Gold exactly.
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
/** Returns { amounts:{AED,INR}, zakatDate, hijri, updated } or throws a plain-language Error. */
export async function fetchSummary() {
  const tok = await A.goldToken();
  const pm = await get('/me/drive/root:/Apps/My%20Gold/location.json', tok);
  if (!pm) throw new Error('I could not find My Gold in your OneDrive. Open My Gold once, then try again.');
  let ptr; try { ptr = JSON.parse(await text(pm)); } catch { throw new Error('My Gold\'s location file could not be read.'); }
  if (!ptr?.driveId || !ptr?.id) throw new Error('My Gold\'s location file is incomplete.');
  const sm = await get(`/drives/${encodeURIComponent(ptr.driveId)}/items/${encodeURIComponent(ptr.id)}:/zakat-summary.json`, tok);
  if (!sm) throw new Error('My Gold has not published a Zakat amount yet. Update My Gold to 1.0.26 or later and open it once.');
  let s; try { s = JSON.parse(await text(sm)); } catch { throw new Error('The My Gold Zakat file could not be read.'); }
  return check(s);
}
export function check(s) {
  if (!s || s.kind !== 'zakat-summary' || s.app !== 'my-gold' || !s.amounts || typeof s.amounts !== 'object') throw new Error('That is not a My Gold Zakat file.');
  const amounts = {}; for (const [c, v] of Object.entries(s.amounts)) if (/^[A-Z]{3}$/.test(c) && Number.isFinite(v) && v >= 0 && v < 1e9) amounts[c] = v;
  if (!Object.keys(amounts).length && !(s.value && Object.keys(s.value).length)) throw new Error('The My Gold Zakat file has no amounts.');
  // value: what all the gold is worth today (My Gold 1.0.30+). Counted as money you have on Home.
  const value = {}; if (s.value && typeof s.value === 'object') for (const [c, v] of Object.entries(s.value)) if (/^[A-Z]{3}$/.test(c) && Number.isFinite(v) && v >= 0 && v < 1e11) value[c] = v;
  return { amounts, value, zakatDate: String(s.zakatDate || '').slice(0, 10), hijri: String(s.hijri || '').slice(0, 40), updated: String(s.updated || '').slice(0, 25) };
}
