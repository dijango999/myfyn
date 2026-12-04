// node tests/famitem.test.mjs
import * as F from '../js/famitem.js';
let pass = 0, fail = 0;
const ok = (name, c, x = '') => { if (c) pass++; else { fail++; console.log('FAIL', name, x); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };

const pk = 'A'.repeat(43) + '=';
const link = F.pairingLink('https://x.test/myfyn/', pk, 'INR');
ok('pairing link uses the hash, not the query', link.startsWith('https://x.test/myfyn/#family=') && !link.includes('?'));
ok('pairing link round-trips', JSON.stringify(F.readPairing(link.split('/myfyn/')[1])) === JSON.stringify({ k: pk, cur: 'INR' }));
ok('pairing link holds no names', !F.unb64url(link.split('family=')[1]).match(/name|people/));
ok('bad pairing rejected', F.readPairing('#family=abc') === null && F.readPairing('#family=' + F.b64url('{"v":1,"k":"x","cur":"INR"}')) === null);

const code = F.folderCode({ driveId: 'b!abc123', id: 'ABC!123', name: 'Ayesha' });
ok('folder code round-trips', JSON.stringify(F.readFolderCode(`  here: ${code} \n`)) === JSON.stringify({ driveId: 'b!abc123', folderId: 'ABC!123', name: 'Ayesha' }));
ok('unicode name in folder code', F.readFolderCode(F.folderCode({ driveId: 'b!abc123', id: 'ABC!123', name: 'ആയിഷ' })).name === 'ആയിഷ');
ok('garbage code rejected', F.readFolderCode('MYFIN-FAMILY-zzz') === null && F.readFolderCode('hello') === null);
ok('code with odd ids rejected', F.readFolderCode(F.folderCode({ driveId: '../../x', id: 'a b', name: 'n' })) === null);

const good = { v: 1, kind: 'expense', id: 'abcd1234ef', rev: 1, date: '2026-12-03', amount: 125050, cur: 'INR', cat: 'Education', what: 'School bus\u0007 fee', who: 'Kids', by: 'Ayesha', at: '2026-12-03T10:00:00Z' };
const c = F.check(good, 'INR');
ok('valid expense passes', c.amount === 125050 && c.cat === 'Education' && c.who === 'Kids');
ok('control characters stripped', c.what === 'School bus  fee', JSON.stringify(c.what));
ok('unknown category falls back', F.check({ ...good, cat: '<script>' }, 'INR').cat === 'Miscellaneous');
ok('income fallback category', F.check({ ...good, kind: 'income', cat: 'x' }, 'INR').cat === 'Other income');
ok('wrong currency refused', throws(() => F.check({ ...good, cur: 'AED' }, 'INR'), /currency/));
ok('negative amount refused', throws(() => F.check({ ...good, amount: -5 }, 'INR'), /amount/));
ok('fractional amount refused', throws(() => F.check({ ...good, amount: 1.5 }, 'INR'), /amount/));
ok('bad date refused', throws(() => F.check({ ...good, date: '2026-13-45' }, 'INR'), /date/));
ok('bad id refused', throws(() => F.check({ ...good, id: '../x' }, 'INR'), /id/));
ok('unknown kind refused', throws(() => F.check({ ...good, kind: 'transfer' }, 'INR'), /not a family/));
ok('delete needs only id and rev', F.check({ v: 1, kind: 'delete', id: 'abcd1234ef', rev: 3 }, 'INR').kind === 'delete');
const l = F.latest([{ id: 'a', rev: 1, at: '1' }, { id: 'a', rev: 3, at: '3' }, { id: 'b', rev: 1, at: '2' }, { id: 'a', rev: 2, at: '2' }]);
ok('latest keeps the newest revision of each', l.length === 2 && l.find((x) => x.id === 'a').rev === 3 && l[0].id === 'b');
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
