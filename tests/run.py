"""End-to-end tests for MyFyn phase 1 against an in-memory fake OneDrive (synthetic data only).
Run: python3 tests/run.py   (serves the app on localhost:8791)"""
import json, re, subprocess, sys, time, base64, urllib.parse
from playwright.sync_api import sync_playwright

import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = next((c for c in ['/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] if os.path.exists(c)), None)
PORT = 8791
FILES = {}       # path -> {'body': str, 'etag': str, 'mod': iso}
CALLS = []
counter = [0]
results = []

def ok(name, cond, extra=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra else ''))

def etag():
    counter[0] += 1
    return f'"{{E{counter[0]}}},1"'

def now():
    return time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())

def graph(route):
    req = route.request
    u = urllib.parse.urlparse(req.url)
    path = urllib.parse.unquote(u.path)
    qs = urllib.parse.parse_qs(u.query)
    CALLS.append((req.method, path))
    if path == '/v1.0/me/drive/special/approot/children':   # top-level files of the app folder
        return route.fulfill(json={'value': [{'name': p, 'size': len(f['body']), 'eTag': f['etag'], 'lastModifiedDateTime': f['mod'], 'file': {}} for p, f in FILES.items() if '/' not in p]})
    m = re.match(r'^/v1\.0/me/drive/special/approot(?::/(.*?))?(:/(content|children|createUploadSession))?$', path)
    if not m:
        return route.fulfill(status=400, json={'error': {'message': 'bad path ' + path}})
    rel, action = m.group(1), m.group(3)
    if rel is None and req.method == 'GET':
        return route.fulfill(json={'id': 'ROOT', 'name': 'MyFyn'})
    if action == 'children':
        pre = rel.rstrip('/') + '/'
        items = [{'name': p[len(pre):], 'size': len(f['body']), 'eTag': f['etag'], 'lastModifiedDateTime': f['mod'], 'file': {}} for p, f in FILES.items() if p.startswith(pre) and '/' not in p[len(pre):]]
        if not items and not any(p.startswith(pre) for p in FILES):
            return route.fulfill(status=404, json={'error': {'code': 'itemNotFound', 'message': 'nf'}})
        return route.fulfill(json={'value': items})
    if req.method == 'GET' and action is None:
        f = FILES.get(rel)
        if not f:
            return route.fulfill(status=404, json={'error': {'code': 'itemNotFound', 'message': 'nf'}})
        return route.fulfill(json={'id': rel, 'name': rel.split('/')[-1], 'size': len(f['body']), 'eTag': f['etag'], 'lastModifiedDateTime': f['mod'], '@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/' + urllib.parse.quote(rel)})
    if req.method == 'GET' and action == 'content':
        f = FILES.get(rel)
        return route.fulfill(body=f['body']) if f else route.fulfill(status=404, json={'error': {'message': 'nf'}})
    if req.method == 'PUT' and action == 'content':
        cb = qs.get('@microsoft.graph.conflictBehavior', ['replace'])[0]
        im = req.headers.get('if-match')
        f = FILES.get(rel)
        if cb == 'fail' and f:
            return route.fulfill(status=409, json={'error': {'code': 'nameAlreadyExists', 'message': 'exists'}})
        if im and (not f or f['etag'] != im):
            return route.fulfill(status=412, json={'error': {'code': 'resourceModified', 'message': 'eTag mismatch'}})
        e = etag()
        FILES[rel] = {'body': req.post_data or '', 'etag': e, 'mod': now()}
        return route.fulfill(status=201 if not f else 200, json={'id': rel, 'eTag': e})
    if req.method == 'DELETE':
        FILES.pop(rel, None)
        return route.fulfill(status=204, body='')
    return route.fulfill(status=400, json={'error': {'message': 'unhandled'}})

def download(route):
    rel = urllib.parse.unquote(urllib.parse.urlparse(route.request.url).path.lstrip('/'))
    f = FILES.get(rel)
    return route.fulfill(body=f['body'], headers={'Access-Control-Allow-Origin': '*'}) if f else route.fulfill(status=404, body='')

INIT = """
window.__MYFYN_TEST_TOKEN__ = 'test-token';
try { localStorage.setItem('myfyn.quickOff', '1'); localStorage.setItem('myfyn.pinAsked', '1'); localStorage.setItem('myfyn.clientId', '11111111-2222-3333-4444-555555555555'); sessionStorage.setItem('myfyn.intro', '1'); } catch {}
"""

def new_page(browser, name, errors, intro=False):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark')
    ctx.add_init_script(INIT if not intro else INIT.replace("sessionStorage.setItem('myfyn.intro', '1');", ''))
    ctx.route('https://graph.microsoft.com/**', graph)
    ctx.route('https://dl.files.1drv.com/**', download)
    ctx.route('https://cdn.jsdelivr.net/npm/@fawazahmed0/**', lambda r: r.fulfill(json={'date': '2026-12-04', 'aed': {'inr': 23.0, 'usd': 0.2723, 'eur': 0.25, 'gbp': 0.21, 'sar': 1.02, 'qar': 0.99, 'omr': 0.1048, 'kwd': 0.0835, 'bhd': 0.1026}}, headers={'Access-Control-Allow-Origin': '*'}))
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and errors.append(f'{name} console: {m.text}'))
    pg.goto(f'http://localhost:{PORT}/')
    return ctx, pg

def nav(pg, name):
    pg.click('.tab[data-go=more]'); pg.wait_for_selector(f'.row[data-go={name}]'); pg.click(f'.row[data-go={name}]'); pg.wait_for_timeout(400)

def toast(pg):
    return pg.inner_text('#toast')

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])

            # ---------- device A: create the vault
            ctxA, A = new_page(b, 'A', errors)
            A.wait_for_selector('#pw1', timeout=8000)
            ok('fresh OneDrive shows "create master password"', A.is_visible('#pw1'))
            A.fill('#pw1', 'short'); A.fill('#pw2', 'short')
            ok('short password is refused', A.is_disabled('#next'))
            PW = 'correct horse battery staple'
            A.fill('#pw1', PW); A.fill('#pw2', PW)
            A.click('#next')
            A.wait_for_selector('#rk')
            RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)'))
            ok('recovery key is 12 groups of 4', re.fullmatch(r'([0-9A-Z]{4}-){11}[0-9A-Z]{4}', RK), RK)
            ok('continue blocked until "I stored it" is ticked', A.is_disabled('#next'))
            A.check('#saved'); A.click('#next')
            A.wait_for_selector('#last')
            A.fill('#last', 'ZZZZ' if not RK.endswith('ZZZZ') else 'YYYY'); A.click('#create')
            A.wait_for_timeout(300)
            ok('wrong last group is refused', 'not the last group' in A.inner_text('#err'))
            A.fill('#last', RK.split('-')[-1].lower()); A.click('#create')
            A.wait_for_selector('.hero', timeout=15000)
            A.screenshot(path='/tmp/myfyn_home.png', full_page=True)
            ok('vault created and home shown', A.is_visible('.hero'))

            # ---------- what is actually in OneDrive
            names = sorted(FILES)
            ok('OneDrive holds keyring, manifest, docs and a backup', 'keyring.json' in FILES and 'db/manifest.bin' in FILES and any(n.startswith('backups/') for n in names), names)
            everything = ' '.join(f['body'] for f in FILES.values())
            ok('no plain settings, password or recovery key in any file', not any(s in everything for s in ['AED', 'international', PW, RK, RK.replace('-', '')]))
            kr = json.loads(FILES['keyring.json']['body'])
            ok('keyring uses Argon2id 64 MB; the vault key is also kept for the Microsoft sign-in (owner\'s choice)', kr['kdf']['alg'] == 'argon2id13' and kr['kdf']['memMiB'] == 64 and set(kr['wraps']) == {'password', 'recovery', 'passkeys', 'account'}, list(kr['wraps']))
            ok('document file names are random', all(re.fullmatch(r'db/(manifest|[0-9a-f]{24})\.bin', n) for n in names if n.startswith('db/')))
            store = A.evaluate('() => ({ ls: Object.keys(localStorage), ss: Object.keys(sessionStorage) })')
            ok('browser storage holds no token, key or data', set(store['ls']) <= {'myfyn.clientId', 'myfyn.seen', 'myfyn.pin', 'myfyn.pinAsked', 'myfyn.rt', 'myfyn.quickOff', 'myfyn.gold', 'myfyn.back'} and set(store['ss']) <= {'myfyn.intro'}, store)

            # ---------- settings save
            nav(A, 'settings'); A.wait_for_selector('#primaryCurrency')
            A.select_option('#primaryCurrency', 'INR'); A.wait_for_timeout(1200)
            ok('a setting saves (status shows Saved)', 'saved' in A.get_attribute('#status', 'class'))
            A.click('.seg[data-key=numberFormat] button[data-v=indian]'); A.wait_for_timeout(1000)

            # ---------- lock / unlock
            A.evaluate("document.querySelector('#lockBtn').click()"); A.wait_for_selector('#pw')
            ok('lock clears the screen to the unlock page', A.is_visible('#pw') and A.is_hidden('#tabs'))
            A.fill('#pw', 'wrong password here'); A.click('#go'); A.wait_for_timeout(1500)
            ok('wrong master password is refused', 'Wrong master password' in A.inner_text('#err'))
            A.fill('#pw', PW); A.click('#go'); A.wait_for_selector('.hero', timeout=10000)
            nav(A, 'settings'); A.wait_for_selector('#primaryCurrency')
            ok('settings come back after unlock (decrypted from OneDrive)', A.input_value('#primaryCurrency') == 'INR')

            # ---------- device B: same OneDrive, concurrent edits
            ctxB, B = new_page(b, 'B', errors)
            B.wait_for_selector('.hero', timeout=15000)
            nav(B, 'settings'); B.wait_for_selector('#secondaryCurrency')
            B.select_option('#secondaryCurrency', 'USD'); B.wait_for_timeout(1200)
            # A is now one version behind; it changes a different setting
            A.click('.seg[data-key=theme] button[data-v=light]'); A.wait_for_timeout(2000)
            ok('stale device merged instead of overwriting', 'Merged' in toast(A) or 'saved' in A.get_attribute('#status', 'class'), toast(A))
            B.evaluate("document.querySelector('#lockBtn').click()"); B.fill('#pw', PW); B.click('#go'); B.wait_for_selector('.hero', timeout=10000)
            nav(B, 'settings'); B.wait_for_selector('#secondaryCurrency')
            ok('both devices\' changes survive the conflict', B.input_value('#secondaryCurrency') == 'USD' and B.get_attribute('.seg[data-key=theme] button[data-v=light]', 'aria-pressed') == 'true')

            # ---------- backup + restore
            nav(A, 'security'); A.wait_for_selector('[data-act=backup]')
            A.click('[data-act=backup]'); A.wait_for_timeout(1500)
            nb = len([n for n in FILES if n.startswith('backups/')])
            ok('manual backup added', nb >= 2, nb)
            nav(A, 'settings'); A.wait_for_selector('#primaryCurrency')
            A.select_option('#primaryCurrency', 'GBP'); A.wait_for_timeout(1200)
            nav(A, 'security'); A.wait_for_selector('[data-act=restore]')
            A.click('[data-act=restore] >> nth=0'); A.wait_for_selector('#do', timeout=6000)
            ok('backup passes its integrity check', 'Integrity check passed' in A.inner_text('#sheetBody'))
            A.click('#do'); A.wait_for_timeout(2500)
            nav(A, 'settings'); A.wait_for_selector('#primaryCurrency')
            ok('restore brings the backed-up value back', A.input_value('#primaryCurrency') == 'INR', A.input_value('#primaryCurrency'))
            ok('a safety backup was taken before restoring', len([n for n in FILES if n.startswith('backups/')]) >= nb + 1)

            # tampered backup
            bk = sorted(n for n in FILES if n.startswith('backups/'))[0]
            env = json.loads(FILES[bk]['body']); ct = bytearray(base64.b64decode(env['ct'])); ct[10] ^= 1; env['ct'] = base64.b64encode(bytes(ct)).decode()
            FILES[bk]['body'] = json.dumps(env)
            nav(A, 'security'); A.wait_for_selector('[data-act=restore]')
            A.click(f'[data-name="{bk.split("/")[1]}"]'); A.wait_for_timeout(1500)
            ok('a tampered backup is rejected, nothing restored', 'damaged or was changed' in A.inner_text('#sheetBody'))
            A.keyboard.press('Escape'); A.wait_for_timeout(400)

            # ---------- offline save is refused, not silently lost
            nav(A, 'settings'); A.wait_for_selector('#primaryCurrency')
            ctxA.set_offline(True)
            A.select_option('#primaryCurrency', 'EUR'); A.wait_for_timeout(1200)
            ok('offline change is flagged as not saved', 'offline' in A.get_attribute('#status', 'class') or 'offline' in toast(A).lower(), A.inner_text('#status') + ' / ' + toast(A))
            ctxA.set_offline(False)

            # ---------- a new device opens with the Microsoft sign-in alone (no password, PIN or recovery key)
            kr = json.loads(FILES['keyring.json']['body'])
            ok('the vault key is kept for opening with the Microsoft sign-in', 'account' in kr['wraps'], list(kr['wraps']))
            C, Cp = new_page(b, 'C', errors)
            Cp.wait_for_selector('.hero', timeout=15000)
            ok('a new device opens straight away', Cp.is_visible('.hero') and not Cp.is_visible('#pw') and not Cp.query_selector('#pinlock'))
            ok('no lock button, no PIN prompt', not Cp.is_visible('#lockBtn'))
            nav(Cp, 'security'); Cp.wait_for_selector('[data-act=forget]'); t = Cp.inner_text('main'); top = t.split('Backups')[0]
            ok('Security has no password, PIN or quick-open settings', 'master password' not in top.lower() and 'PIN' not in top and 'Quick open' not in top, top[:400])
            ok('Security says plainly that the Microsoft account is the protection', 'Microsoft sign-in alone' in top and 'two-step' in top)
            ok('security activity is logged', 'Restored the backup' in t and 'Microsoft sign-in alone' in t)
            Cp.click('[data-act=forget]'); Cp.wait_for_selector('[data-r="1"]'); Cp.click('[data-r="1"]'); Cp.wait_for_timeout(800)
            Cp.reload(); Cp.wait_for_selector('.hero', timeout=15000)
            ok('after Forget this device it still opens with the Microsoft sign-in', Cp.is_visible('.hero'))
            # an older vault without that (e.g. before 0.7.1) asks for the recovery key once, then never again
            kr2 = dict(kr); kr2['wraps'] = {k: v for k, v in kr['wraps'].items() if k != 'account'}; FILES['keyring.json']['body'] = json.dumps(kr2)
            D2, Dp = new_page(b, 'D', errors); Dp.wait_for_selector('#pw', state='visible', timeout=15000)
            ok('an older vault asks for the recovery key once', 'Set up this device' in Dp.inner_text('main'))
            Dp.fill('#pw', RK.lower().replace('-', ' ')); Dp.click('#go'); Dp.wait_for_selector('.hero', timeout=15000); Dp.wait_for_timeout(1500)
            ok('...after which the vault opens with the Microsoft sign-in everywhere', 'account' in json.loads(FILES['keyring.json']['body'])['wraps'])

            # ---------- opening animation, light theme screenshot
            ctxI, I = new_page(b, 'I', errors, intro=True)
            I.wait_for_timeout(900); I.screenshot(path='/tmp/myfyn_intro.png')
            I.wait_for_selector('.hero', timeout=15000); I.wait_for_timeout(600)
            ok('opening plays then MyFin opens', I.is_visible('.hero') and 'gone' in I.get_attribute('#splash', 'class'))
            b.close()
    finally:
        srv.terminate()
    real = [e for e in errors if 'Failed to load resource' not in e]
    ok('no script errors', not real, real[:5])
    passed = sum(1 for _, r in results if r)
    print(f'\n{passed}/{len(results)} passed')
    return 0 if passed == len(results) else 1

sys.exit(main())
