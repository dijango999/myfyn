"""Phase 7: family companion end to end. Two browsers, two fake OneDrives (owner's and the family member's).
Synthetic data only. Run: python3 tests/family.py"""
import os, subprocess, sys, time, json, urllib.parse, re
_d = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(_d, 'run.py')).read().split('def main():')[0])
_p2 = open(os.path.join(_d, 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])
exec('def create_vault' + open(os.path.join(_d, 'phase5.py')).read().split('def create_vault', 1)[1].split('def main():')[0])

FILES_W = {}            # the family member's OneDrive (their app folder)
SHARED_OK = [True]      # whether they have shared the folder with the owner
READS = []

def wife_graph(route):
    """Their phone talks to their own OneDrive: same fake as the owner's, but a separate store."""
    global FILES
    u = urllib.parse.urlparse(route.request.url); path = urllib.parse.unquote(u.path)
    if route.request.method == 'POST' and path == '/v1.0/me/drive/special/approot/children':
        return route.fulfill(status=201, json={'id': 'WFOLDER1', 'name': 'family', 'webUrl': 'https://onedrive.live.com/?id=WFOLDER1', 'parentReference': {'driveId': 'wdrive42'}})
    saved = FILES; FILES = FILES_W
    try: graph(route)
    finally: FILES = saved

def owner_graph(route):
    """The owner reads the shared folder through /drives/{id}/items/{id}/children (read-only)."""
    u = urllib.parse.urlparse(route.request.url); path = urllib.parse.unquote(u.path)
    if path.startswith('/v1.0/drives/'):
        READS.append((route.request.method, path, route.request.headers.get('authorization')))
        if route.request.method != 'GET': return route.fulfill(status=405, json={'error': {'message': 'read only'}})
        if path != '/v1.0/drives/wdrive42/items/WFOLDER1/children': return route.fulfill(status=404, json={'error': {'message': 'nf'}})
        if not SHARED_OK[0]: return route.fulfill(status=403, json={'error': {'code': 'accessDenied', 'message': 'denied'}})
        items = [{'id': 'i' + str(abs(hash(p)) % 10**8), 'name': p.split('/', 1)[1], 'size': len(f['body']), 'file': {}, '@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/W/' + urllib.parse.quote(p)} for p, f in FILES_W.items() if p.startswith('family/')]
        return route.fulfill(json={'value': items})
    return graph(route)

def wife_download(route):
    rel = urllib.parse.unquote(urllib.parse.urlparse(route.request.url).path)[len('/W/'):]
    f = FILES_W.get(rel)
    return route.fulfill(body=f['body'], headers={'Access-Control-Allow-Origin': '*'}) if f else route.fulfill(status=404, body='')

def token(route):
    body = route.request.post_data or ''
    ok_scope = 'Files.Read.All' in urllib.parse.unquote_plus(body)
    route.fulfill(json={'access_token': 'family-read-token' if ok_scope else 'x', 'expires_in': 3600}, headers={'Access-Control-Allow-Origin': '*'})

def fam_files(): return sorted(p for p in FILES_W if p.startswith('family/'))

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            # ---------- owner: vault, own account, family set-up
            ctxA, A = new_page(b, 'Owner', errors)
            ctxA.route('https://graph.microsoft.com/**', owner_graph); ctxA.route('https://dl.files.1drv.com/W/**', wife_download)
            ctxA.route('https://login.microsoftonline.com/**', token)
            create_vault(A)
            A.click('[data-go=acct-edit]'); fill_acct(A, type='bank', name='ENBD Salary', inst='Emirates NBD', open='50000')
            nav(A, 'family'); A.wait_for_selector('#fset')
            ok('family screen explains what they can and cannot see', "can't see your accounts" in A.inner_text('main'))
            A.click('#fset'); A.wait_for_selector('#f-name'); A.fill('#f-name', 'Ayesha'); A.click('#fok'); A.wait_for_selector('#fsend', timeout=8000)
            accts = A.evaluate("import('/js/store.js').then(V => Object.values(V.records('accounts')).map(a => [a.name, a.currency, a.country]))")
            ok('a new INR account is created for them', ["Ayesha's account", 'INR', 'IN'] in accts, accts)
            A.click('#fsend'); A.wait_for_selector('#f-from'); A.fill('#f-amount', '1000'); A.fill('#f-recv', '22500'); A.click('#fok'); A.wait_for_timeout(1500)
            t = A.inner_text('main')
            ok('money sent shows as left in their account', '22,500' in t and 'You sent' in t, t[:400])
            A.click('#fpair'); A.wait_for_selector('#plink'); link = A.input_value('#plink'); A.click('#px'); A.wait_for_timeout(400)
            ok('pairing link carries the key in the hash only', '#family=' in link and '?' not in link.split('#')[0].replace('http://', ''), link[:80])

            # ---------- their phone: companion mode
            ctxW, W = new_page(b, 'Wife', errors)
            ctxW.route('https://graph.microsoft.com/**', wife_graph)
            W.goto('about:blank'); W.goto(link); W.wait_for_selector('#cname', timeout=15000)
            ok('pairing asks for confirmation and a name', 'own' in W.inner_text('main') and W.locator('#cok').count() == 1)
            ok('pairing hash removed from the address bar', '#family' not in W.url)
            W.click('#cok'); W.wait_for_timeout(300); ok('a name is required', 'Enter your name' in W.inner_text('#err'))
            W.fill('#cname', 'Ayesha'); W.click('#cok'); W.wait_for_selector('#add', timeout=15000)
            code = W.input_value('#code')
            ok('companion home with a folder code to send', code.startswith('MYFIN-FAMILY-') and 'Hi Ayesha' in W.inner_text('main'), code[:30])
            ok('companion never creates a vault in their OneDrive', 'keyring.json' not in FILES_W and not any(k.startswith('db/') for k in FILES_W))
            ok('companion shows no owner data', 'ENBD' not in W.inner_text('main') and '50,000' not in W.inner_text('main'))

            def add(kind, amt, what, cat=None, who=None, date=None):
                W.click('#add' if kind == 'expense' else '#inc'); W.wait_for_selector('#eamt'); W.fill('#eamt', amt); W.fill('#ewhat', what)
                if cat: W.select_option('#ecat', cat)
                if who: W.click(f'#ewho [data-n="{who}"]')
                if date: W.fill('#edate', date)
                W.click('#eok'); W.wait_for_timeout(1200)
            add('expense', '2500', 'School bus', 'Education', 'Kids')
            add('expense', '800', 'Vegetables', 'Groceries', 'Parents')
            add('income', '1000', 'Gift from uncle', 'Gift received')
            files = fam_files()
            ok('three sealed entries written to their OneDrive', len(files) == 3, files)
            blob = ''.join(FILES_W[f]['body'] for f in files)
            ok('entries are sealed: no plain text, amounts or names', not any(s in blob for s in ['School', 'Vegetables', '2500', '250000', 'Kids', 'Ayesha', 'INR']))
            ok('entry files are tagged as MyFin family files', all(json.loads(FILES_W[f]['body'])['kind'] == 'myfin-family' for f in files))
            ok('all entries marked sent', 'All sent' in W.inner_text('main'))
            # edit and delete
            W.click('[data-e] >> text=School bus'); W.wait_for_selector('#eamt'); W.fill('#eamt', '2600'); W.click('#eok'); W.wait_for_timeout(1200)
            W.click('[data-e] >> text=Vegetables'); W.wait_for_selector('#edel'); W.click('#edel'); W.wait_for_selector('.sheet [data-r="1"]'); W.click('.sheet [data-r="1"]'); W.wait_for_timeout(1300)
            ok('edit and delete each add one new sealed file', len(fam_files()) == 5, fam_files())
            ok('deleted entry gone from their list', 'Vegetables' not in W.inner_text('main') and '2,600' in W.inner_text('main'))

            # ---------- owner connects the folder and checks
            A.evaluate("localStorage.setItem('myfyn.family', '1'); localStorage.setItem('myfyn.rt', 'owner-refresh-token')")  # stands in for Microsoft's one-time consent screen
            nav(A, 'family'); A.click('#fconn'); A.wait_for_selector('#fcode')
            A.fill('#fcode', 'nonsense'); A.click('#fcgo'); A.wait_for_timeout(300)
            ok('a broken code is refused', 'not complete' in A.inner_text('#fcerr'))
            A.fill('#fcode', f'Here is my code: {code}'); A.click('#fcgo'); A.wait_for_timeout(2500)
            t = A.inner_text('main')
            ok('connected: entries brought in automatically', 'Connected' in t and 'School bus' in t, t[:600])
            ok('balance = sent − spent + received (22,500 − 2,600 + 1,000)', '20,900' in t, t[:300])
            ok('the edit wins; the deleted entry never appears', '2,600' in t and 'Vegetables' not in t)
            ok('spending grouped by person and category', 'For whom' in t and 'Kids' in t and 'Education' in t)
            ok('only read requests, with the read-only token', READS and all(m == 'GET' and a == 'Bearer family-read-token' for m, _, a in READS), READS[:2])
            tx = A.evaluate("import('/js/store.js').then(V => V.docNames().filter(n => /^tx-/.test(n)).flatMap(n => Object.values(V.records(n))).filter(t => t.source === 'family').map(t => [t.type, t.amount, t.member || '', t.merchant]))")
            ok('booked as ordinary transactions on their account', sorted(tx) == sorted([['expense', 260000, 'Kids', 'School bus'], ['income', 100000, '', 'Gift from uncle']]), tx)
            A.click('#fcheck'); A.wait_for_timeout(1800)
            tx2 = A.evaluate("import('/js/store.js').then(V => V.docNames().filter(n => /^tx-/.test(n)).flatMap(n => Object.values(V.records(n))).filter(t => t.source === 'family').length)")
            ok('checking again adds nothing', tx2 == 2 and 'Nothing new' in toast(A), tx2)
            # a file that isn't a valid sealed entry is reported, nothing booked
            FILES_W['family/zzzzzzzz00-1.json'] = {'body': '{"v":1,"kind":"myfin-family","s":"AAAA"}', 'etag': '"x"', 'mod': now()}
            FILES_W['family/yyyyyyyy00-1.json'] = {'body': 'not json', 'etag': '"y"', 'mod': now()}
            A.click('#fcheck'); A.wait_for_timeout(1800)
            ok('bad files are reported, not booked', '2 entries could not be used' in A.inner_text('main') and '20,900' in A.inner_text('main'), A.inner_text('main')[:500])

            # ---------- their phone offline: entry waits, then goes when back online
            ctxW.set_offline(True); add('expense', '300', 'Medicines', 'Medical', 'Parents')
            ok('offline entry waits on the phone', 'not sent yet' in W.inner_text('main') and len(fam_files()) == 5 + 2, fam_files())
            ctxW.set_offline(False); W.evaluate("dispatchEvent(new Event('online'))"); W.wait_for_timeout(1500)
            ok('sent once back online', 'All sent' in W.inner_text('main') and len(fam_files()) == 8, fam_files())
            A.click('#fcheck'); A.wait_for_timeout(1800)
            ok('owner gets the late entry', 'Medicines' in A.inner_text('main') and '20,600' in A.inner_text('main'), A.inner_text('main')[:300])
            # folder not shared → plain message
            SHARED_OK[0] = False; A.click('#fcheck'); A.wait_for_timeout(1200)
            ok('unshared folder gives a plain instruction', 'share the "family" folder' in A.inner_text('#ferr2'), A.inner_text('#ferr2'))
            SHARED_OK[0] = True
            # Activity log + reports
            log = A.evaluate("import('/js/store.js').then(V => V.securityLog().map(e => e.text).join('|'))")
            ok('family activity is logged', 'Family entries' in log and 'Family folder' in log, log[:300])
            A.set_viewport_size({'width': 390, 'height': 844}); A.screenshot(path='/tmp/fam_owner.png', full_page=True); W.screenshot(path='/tmp/fam_phone.png', full_page=True)
            # their phone: leaving companion mode clears it
            W.click('#leave'); W.wait_for_selector('.sheet [data-r="1"]'); W.click('.sheet [data-r="1"]'); W.wait_for_timeout(1500)
            ok('leaving companion mode forgets pairing and list', W.evaluate("Object.keys(localStorage).filter(k => k.startsWith('myfyn.comp'))") == [])
            # owner disconnects
            nav(A, 'family'); A.click('#funpair'); A.wait_for_selector('.sheet [data-r="1"]'); A.click('.sheet [data-r="1"]'); A.wait_for_timeout(1200)
            ok('owner disconnect removes code and permission flag', A.locator('#fconn').count() == 1 and A.evaluate("localStorage.getItem('myfyn.family')") is None)
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
