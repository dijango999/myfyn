// The family companion's message format, shared by both sides. Pure functions (tested in Node).
//
//   Pairing link (owner → companion):  <app url>#family=<b64url {v:1, k: inbox public key, cur}>
//   Folder code  (companion → owner):  MYFIN-FAMILY-<b64url {v:1, d: driveId, f: folderId, n: name}>
//   Entry file   (companion's OneDrive › Apps › MyFyn › family/<id>-<rev>.json):
//       { v:1, kind:'myfin-family', s: <sealed box of an item, readable only by the owner's vault> }
//   Item: { v:1, kind:'expense'|'income'|'delete', id, rev, date, amount (minor units), cur, cat, what, who, by, at }

export const EXPENSE_CATS = ['Groceries', 'Household', 'Education', 'Medical', 'Family', 'Utilities', 'Internet & mobile', 'Rent', 'Travel', 'Shopping', 'Restaurants', 'Gifts', 'Charity', 'Taxes', 'Property', 'Miscellaneous'];
export const INCOME_CATS = ['Gift received', 'Rent received', 'Interest', 'Other income'];
export const DEFAULT_PEOPLE = ['Kids', 'Parents', 'Household', 'Myself'];

export const b64url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)));

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

export function pairingLink(base, publicKey, cur = 'INR') { return `${base}#family=${b64url(JSON.stringify({ v: 1, k: publicKey, cur }))}`; }
export function readPairing(hash) {
  const m = /^#?family=([A-Za-z0-9_-]{20,})$/.exec(hash || ''); if (!m) return null;
  try { const p = JSON.parse(unb64url(m[1])); if (p.v === 1 && /^[A-Za-z0-9+/]{43}=$/.test(p.k) && /^[A-Z]{3}$/.test(p.cur)) return { k: p.k, cur: p.cur }; } catch {}
  return null;
}

export function folderCode({ driveId, id, name }) { return `MYFIN-FAMILY-${b64url(JSON.stringify({ v: 1, d: driveId, f: id, n: str(name, 40) }))}`; }
export function readFolderCode(text) {
  const m = /MYFIN-FAMILY-([A-Za-z0-9_-]+)/.exec(String(text || '').replace(/\s+/g, '')); if (!m) return null;
  try { const c = JSON.parse(unb64url(m[1])); if (c.v === 1 && /^[A-Za-z0-9!._-]{4,80}$/.test(c.d) && /^[A-Za-z0-9!._-]{4,120}$/.test(c.f)) return { driveId: c.d, folderId: c.f, name: str(c.n, 40) }; } catch {}
  return null;
}

/** Validates a decrypted item. Returns a clean copy, or throws with the reason. */
export function check(x, cur) {
  if (!x || x.v !== 1 || !['expense', 'income', 'delete'].includes(x.kind)) throw new Error('not a family entry');
  if (!/^[a-z0-9]{8,40}$/.test(x.id || '')) throw new Error('bad id');
  if (!Number.isInteger(x.rev) || x.rev < 1 || x.rev > 1e6) throw new Error('bad revision');
  const out = { kind: x.kind, id: x.id, rev: x.rev, by: str(x.by, 40), at: str(x.at, 30) };
  if (x.kind === 'delete') return out;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '') || Number.isNaN(Date.parse(`${x.date}T12:00:00Z`))) throw new Error('bad date');
  if (!Number.isInteger(x.amount) || x.amount <= 0 || x.amount > 1e11) throw new Error('bad amount');
  if (x.cur !== cur) throw new Error(`currency ${str(x.cur, 3)} is not ${cur}`);
  const cats = x.kind === 'income' ? INCOME_CATS : EXPENSE_CATS;
  return { ...out, date: x.date, amount: x.amount, cur: x.cur, cat: cats.includes(x.cat) ? x.cat : x.kind === 'income' ? 'Other income' : 'Miscellaneous', what: str(x.what, 80), who: str(x.who, 40) };
}

/** Of several revisions of the same entries, keeps the newest of each. */
export function latest(items) {
  const by = new Map(); for (const x of items) { const p = by.get(x.id); if (!p || x.rev > p.rev) by.set(x.id, x); }
  return [...by.values()].sort((a, b) => (a.at < b.at ? -1 : 1));
}
