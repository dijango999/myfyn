"""Phase 6: performance with a large vault (5 years, ~20,000 transactions), including the chunked upload used for
files over 3.5 MB. Prints timings; fails only when a screen is clearly too slow. Synthetic data only."""
import os, subprocess, sys, time, urllib.parse
_d = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(_d, 'run.py')).read().split('def main():')[0])
_p2 = open(os.path.join(_d, 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])
exec('def create_vault' + open(os.path.join(_d, 'phase5.py')).read().split('def create_vault', 1)[1].split('def main():')[0])

SESS = {}   # upload session id -> {'rel', 'parts': bytearray, 'if_match'}
LARGE = []

def big_graph(route):
    """Adds Graph's upload sessions (used above 3.5 MB) to the fake OneDrive."""
    u = urllib.parse.urlparse(route.request.url); path = urllib.parse.unquote(u.path)
    if route.request.method == 'POST' and path.endswith(':/createUploadSession'):
        rel = path.split('approot:/', 1)[1][:-len(':/createUploadSession')]
        im = route.request.headers.get('if-match'); f = FILES.get(rel)
        if im and (not f or f['etag'] != im): return route.fulfill(status=412, json={'error': {'code': 'resourceModified', 'message': 'eTag mismatch'}})
        sid = f's{len(SESS)}'; SESS[sid] = {'rel': rel, 'buf': bytearray()}
        return route.fulfill(json={'uploadUrl': f'https://up.1drv.com/up/{sid}'})
    return graph(route)

def upload(route):
    sid = route.request.url.rsplit('/', 1)[1]; s = SESS[sid]
    rng = route.request.headers.get('content-range', '')  # bytes a-b/total
    a, rest = rng.replace('bytes ', '').split('-'); b, total = rest.split('/')
    body = route.request.post_data_buffer or b''
    assert int(a) == len(s['buf']) and int(b) - int(a) + 1 == len(body), rng
    s['buf'] += body
    h = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'PUT'}
    if len(s['buf']) < int(total): return route.fulfill(status=202, json={'nextExpectedRanges': [f'{len(s["buf"])}-']}, headers=h)
    e = etag(); FILES[s['rel']] = {'body': s['buf'].decode(), 'etag': e, 'mod': now()}; LARGE.append((s['rel'], int(total)))
    return route.fulfill(status=201, json={'id': s['rel'], 'eTag': e}, headers=h)

SEED = """async ({ years, perYear, big }) => {
  const V = await import('/js/store.js');
  const acc = Object.entries(V.records('accounts')), cats = Object.entries(V.records('categories')).filter(([, c]) => c.kind === 'expense').map(([id]) => id);
  const bank = acc.find(([, a]) => a.type === 'bank')[0], card = acc.find(([, a]) => a.type === 'card')[0];
  const merch = ['Carrefour', 'Lulu', 'ADNOC', 'Talabat', 'Noon', 'Amazon', 'DEWA', 'du', 'Starbucks', 'Union Coop'];
  const t0 = performance.now();
  for (let y = 0; y < years; y++) {
    const year = 2026 - y, n = y === 0 ? big : perYear;
    await V.mutate(`tx-${year}`, (r) => {
      for (let i = 0; i < n; i++) {
        const m = String(1 + (i % 12)).padStart(2, '0'), d = String(1 + (i % 28)).padStart(2, '0');
        const id = `t${year}${i.toString(36)}`;
        if (i % 40 === 0) r[id] = { type: 'income', date: `${year}-${m}-${d}`, account: bank, amount: 1500000, currency: 'AED', category: 'i00', merchant: 'Salary', rates: { AED: 1, INR: 0.0435 }, source: 'manual', _c: new Date().toISOString() };
        else r[id] = { type: 'expense', date: `${year}-${m}-${d}`, account: i % 3 ? bank : card, amount: 500 + (i * 37) % 40000, currency: 'AED', category: cats[i % cats.length], merchant: merch[i % merch.length], notes: i % 7 ? '' : 'weekly shop for the house', rates: { AED: 1, INR: 0.0435 }, source: 'import', _c: new Date().toISOString() };
      }
    });
  }
  return performance.now() - t0;
}"""

def timed(pg, fn, sel, timeout=20000):
    t = time.perf_counter(); fn(); pg.wait_for_selector(sel, timeout=timeout); return (time.perf_counter() - t) * 1000

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors)
            ctx.route('https://graph.microsoft.com/**', big_graph); ctx.route('https://up.1drv.com/**', upload)
            create_vault(A)
            A.click('[data-go=acct-edit]'); fill_acct(A, type='bank', name='ENBD', open='100000')
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(300); A.click('#add'); fill_acct(A, type='card', name='FAB Card', open='0', due='15')
            # current year: 15,000 rows (forces the >3.5 MB chunked upload); 4 earlier years: 1,500 each → ~21,000 in all
            seed_ms = A.evaluate(SEED, {'years': 5, 'perYear': 1500, 'big': 15000})
            print(f'  seeded ~21,000 transactions in {seed_ms:.0f} ms (fake OneDrive)')
            ok('a year file over 3.5 MB is saved with a chunked upload session', any(r.startswith('db/') and sz > 3.5 * 1024 * 1024 for r, sz in LARGE), LARGE)
            sizes = sorted((len(f['body']) for k, f in FILES.items() if k.startswith('db/')), reverse=True)
            print(f'  largest encrypted file {sizes[0] / 1048576:.1f} MB, total data {sum(sizes) / 1048576:.1f} MB')

            # lock → unlock (includes Argon2id at 64 MB and decrypting every file)
            A.evaluate("document.querySelector('#lockBtn').click()"); A.wait_for_selector('#pw')
            A.fill('#pw', 'correct horse battery staple')
            t_unlock = timed(A, lambda: A.click('#go'), '.hero', 30000)
            print(f'  unlock + open home: {t_unlock:.0f} ms')
            ok('unlock with ~21,000 transactions under 10 s', t_unlock < 10000, f'{t_unlock:.0f} ms')
            ok('all data came back after unlock', A.evaluate("import('/js/store.js').then(V => V.docNames().filter(n => /^tx-/.test(n)).reduce((s, n) => s + Object.keys(V.records(n)).length, 0))") == 21000)
            marks = {}
            marks['activity'] = timed(A, lambda: A.click('.tab[data-go=activity]'), '#q')
            A.fill('#q', 'Lulu'); t = time.perf_counter(); A.wait_for_timeout(50); A.wait_for_function("document.querySelectorAll('[data-tx]').length > 0"); marks['search'] = (time.perf_counter() - t) * 1000
            marks['accounts'] = timed(A, lambda: A.click('.tab[data-go=accounts]'), '#add')
            marks['home'] = timed(A, lambda: A.click('.tab[data-go=home]'), '.hero')
            A.click('.tab[data-go=more]'); A.wait_for_selector('.row[data-go=reports]')
            A.evaluate("document.querySelector('.row[data-go=reports]').scrollIntoView({ block: 'center' })"); marks['reports'] = timed(A, lambda: A.click('.row[data-go=reports]'), 'main h1')
            A.click('.tab[data-go=more]'); A.wait_for_selector('.row[data-go=bills]')
            A.evaluate("document.querySelector('.row[data-go=bills]').scrollIntoView({ block: 'center' })"); marks['bills'] = timed(A, lambda: A.click('.row[data-go=bills]'), '#add')
            for k, v in marks.items(): print(f'  {k}: {v:.0f} ms')
            ok('every main screen opens in under 3 s', all(v < 3000 for v in marks.values()), marks)
            # saving one transaction rewrites only its year file
            before = {k: f['etag'] for k, f in FILES.items() if k.startswith('db/')}
            t = time.perf_counter(); A.evaluate("import('/js/store.js').then(V => V.mutate('tx-2024', (r) => { r.tperf = { type: 'expense', date: '2024-05-01', account: Object.keys(V.records('accounts'))[0], amount: 100, currency: 'AED', category: 'e00' }; }))"); t_save = (time.perf_counter() - t) * 1000
            changed = [k for k, f in FILES.items() if k.startswith('db/') and before.get(k) != f['etag']]
            print(f'  one save: {t_save:.0f} ms, files rewritten: {len(changed)}')
            ok('a change rewrites one file, not the whole vault', len(changed) == 1, changed)
            # backups of a large vault still pass their integrity check
            t = time.perf_counter(); name = A.evaluate("import('/js/store.js').then(V => V.backupNow('perf'))"); t_bk = (time.perf_counter() - t) * 1000
            okb = A.evaluate("(n) => import('/js/store.js').then(V => V.inspectBackup(n.split('/')[1])).then(s => Object.keys(s.files).length)", name)
            print(f'  full backup: {t_bk:.0f} ms')
            ok('large backup written and verified', okb >= 8, okb)
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
