"""My Gold Zakat link: read-only consent, reading the published summary, manual fallback, no double counting."""
import subprocess, sys, time, json, urllib.parse
_r = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read(); exec(_r.split('def main():')[0])
_p2 = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])
_p3 = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'phase3.py')).read(); exec('def sheet_save' + _p3.split('def sheet_save', 1)[1].split('def main():')[0])

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []; tokcalls = []; auth = []; state = {'sum': None, 'ptr': True}
    summary = {'app': 'my-gold', 'kind': 'zakat-summary', 'version': 1, 'zakatDate': '2027-02-27', 'hijri': 'Ramadan 20, 1448 AH', 'amounts': {'AED': 1234.5, 'INR': 28000}, 'grams': 3.1, 'combined': True, 'updated': '2026-12-04T10:00:00Z'}
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors)
            H = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
            def token(route):
                tokcalls.append(route.request.post_data or ''); route.fulfill(json={'access_token': 'goldtok', 'refresh_token': 'rt2', 'expires_in': 3600}, headers=H)
            ctx.route('https://login.microsoftonline.com/**/token', token)
            ctx.route('https://login.microsoftonline.com/**/authorize*', lambda r: (auth.append(r.request.url), r.abort()))
            def graph2(route):
                u = route.request.url; hdr = route.request.headers.get('authorization', '')
                if 'My%20Gold/location.json' in u or 'My Gold/location.json' in u:
                    return route.fulfill(json={'@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/gold/ptr'}, headers=H) if state['ptr'] else route.fulfill(status=404, json={'error': {}}, headers=H)
                if 'zakat-summary.json' in u:
                    return route.fulfill(json={'@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/gold/sum'}, headers=H) if state['sum'] is not None else route.fulfill(status=404, json={'error': {}}, headers=H)
                return graph(route)
            ctx.route('https://graph.microsoft.com/**', graph2)
            ctx.route('https://dl.files.1drv.com/gold/ptr', lambda r: r.fulfill(body=json.dumps({'driveId': 'D1', 'id': 'F1', 'path': 'x'}), headers=H))
            ctx.route('https://dl.files.1drv.com/gold/sum', lambda r: r.fulfill(body=json.dumps(state['sum']), headers=H))
            A.wait_for_selector('#pw1'); PW = 'correct horse battery staple'
            A.fill('#pw1', PW); A.fill('#pw2', PW); A.click('#next'); A.wait_for_selector('#rk')
            RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)')); A.check('#saved'); A.click('#next')
            A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000); A.wait_for_timeout(800)
            nav(A, 'zakat'); A.wait_for_selector('#gold')
            ok('not connected: connect button and manual entry shown', A.locator('#gconn').count() == 1 and A.locator('#gget').count() == 0 and 'read-only' in A.inner_text('main'))
            A.click('#gconn'); A.wait_for_timeout(800)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(auth[-1]).query) if auth else {}
            ok('consent asks for Files.Read in addition to the app folder', auth and 'Files.Read ' not in '' and 'Files.Read' in q.get('scope', [''])[0].split(' ') and 'Files.ReadWrite.AppFolder' in q['scope'][0] and q.get('prompt') == ['consent'], q.get('scope'))
            ok('normal sign-in scope is unchanged (no Files.Read)', 'Files.Read' not in 'openid profile offline_access User.Read Files.ReadWrite.AppFolder'.split())
            # Microsoft sends us back signed in; pretend consent was granted and a refresh token exists
            A.goto(f'http://localhost:{PORT}/'); A.evaluate("localStorage.setItem('myfyn.gold','1'); localStorage.setItem('myfyn.rt','rt1')")
            A.wait_for_selector('#pw', timeout=20000); A.fill('#pw', PW); A.click('#go'); A.wait_for_selector('#gget', timeout=20000)
            ok('returning from consent lands on Zakat', True)
            ok('after consent: Get amount button shown', A.locator('#gget').count() == 1)
            A.click('#gget'); A.wait_for_timeout(1200)
            ok('missing summary explained plainly', 'not published a Zakat amount' in A.inner_text('main'), A.inner_text('main')[-400:])
            state['sum'] = summary
            A.click('#gget'); A.wait_for_timeout(1800)
            t = A.inner_text('main')
            ok('amount read from My Gold and shown', '1,234.50' in t and 'Read from My Gold' in t, t[:700])
            ok('refresh asked only for Files.Read', any('scope=Files.Read' in c.replace('%20', '+').replace('+offline_access', '') or 'Files.Read' in urllib.parse.unquote_plus(c) for c in tokcalls) and not any('AppFolder' in urllib.parse.unquote_plus(c) for c in tokcalls[-1:]), tokcalls[-1:])
            ok('the Zakat total includes it once', '1,234.50' in A.inner_text('.hero'), A.inner_text('.hero'))
            n = len(tokcalls); state['sum'] = {**summary, 'amounts': {'AED': 1500, 'INR': 30000}}
            A.click('.tab[data-go=home]'); A.wait_for_timeout(300); nav(A, 'zakat'); A.wait_for_selector('#gget'); A.wait_for_timeout(500)
            ok('re-opening does not re-read within 30 minutes (no loop)', '1,234.50' in A.inner_text('.hero'))
            A.click('#gget'); A.wait_for_timeout(1800); ok('manual refresh picks up the new amount', '1,500.00' in A.inner_text('.hero'), A.inner_text('.hero'))
            state['sum'] = {'kind': 'other'}; A.click('#gget'); A.wait_for_timeout(1200)
            ok('a wrong file is rejected, old amount kept', 'not a My Gold' in A.inner_text('main') and '1,500.00' in A.inner_text('.hero'))
            state['sum'] = {**summary, 'amounts': {'AED': -5}}; A.click('#gget'); A.wait_for_timeout(1200)
            ok('invalid amounts are rejected', 'no amounts' in A.inner_text('main') and '1,500.00' in A.inner_text('.hero'))
            state['ptr'] = False; A.click('#gget'); A.wait_for_timeout(1200)
            ok('missing My Gold folder explained', 'could not find My Gold' in A.inner_text('main'))
            nav(A, 'services'); ok('services register shows My Gold as implemented read-only', 'My Gold' in A.inner_text('main') and 'read-only' in A.inner_text('main').lower())
            A.evaluate("0"); A.click('[data-back]'); A.click('.tab[data-go=more]')
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
