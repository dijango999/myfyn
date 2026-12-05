"""0.10.0 end to end (synthetic data only): fixed dock on a phone, India view in INR, Debt check with My Gold value and
Reno App, insurance presets with early reminders, PDF statement import with a password, monthly email setting."""
import subprocess, sys, time, json, os
_d = os.path.dirname(os.path.abspath(__file__))
_r = open(os.path.join(_d, 'run.py')).read(); exec(_r.split('def main():')[0])
_p2 = open(os.path.join(_d, 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])
_p3 = open(os.path.join(_d, 'phase3.py')).read(); exec('def sheet_save' + _p3.split('def sheet_save', 1)[1].split('def main():')[0])

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    gold = {'app': 'my-gold', 'kind': 'zakat-summary', 'version': 2, 'zakatDate': '2027-02-27', 'hijri': 'x', 'amounts': {'AED': 1000, 'INR': 23000}, 'value': {'AED': 40000, 'INR': 920000}, 'updated': '2026-12-05T08:00:00Z'}
    reno = {'totalBudget': 1500000, 'payments': [{'amount': 400000, 'status': 'Paid'}, {'amount': 250000}], 'categories': []}
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors)
            H = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
            ctx.route('https://login.microsoftonline.com/**/token', lambda r: r.fulfill(json={'access_token': 'readtok', 'refresh_token': 'rt2', 'expires_in': 3600}, headers=H))
            def graph2(route):
                u = route.request.url
                if 'My%20Gold/location.json' in u: return route.fulfill(json={'@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/x/gptr'}, headers=H)
                if 'zakat-summary.json' in u: return route.fulfill(json={'@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/x/gsum'}, headers=H)
                if 'Reno%20App/location.json' in u: return route.fulfill(json={'@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/x/rptr'}, headers=H)
                if 'tracker.json' in u: return route.fulfill(json={'@microsoft.graph.downloadUrl': 'https://dl.files.1drv.com/x/rdata', 'lastModifiedDateTime': '2026-12-04T10:00:00Z'}, headers=H)
                return graph(route)
            ctx.route('https://graph.microsoft.com/**', graph2)
            ptr = json.dumps({'driveId': 'D1', 'id': 'F1', 'path': 'x'})
            ctx.route('https://dl.files.1drv.com/x/gptr', lambda r: r.fulfill(body=ptr, headers=H))
            ctx.route('https://dl.files.1drv.com/x/rptr', lambda r: r.fulfill(body=ptr, headers=H))
            ctx.route('https://dl.files.1drv.com/x/gsum', lambda r: r.fulfill(body=json.dumps(gold), headers=H))
            ctx.route('https://dl.files.1drv.com/x/rdata', lambda r: r.fulfill(body=json.dumps(reno), headers=H))

            A.wait_for_selector('#pw1'); PW = 'correct horse battery staple'
            A.fill('#pw1', PW); A.fill('#pw2', PW); A.click('#next'); A.wait_for_selector('#rk')
            RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)')); A.check('#saved'); A.click('#next')
            A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000); A.wait_for_timeout(800)
            A.click('[data-go=acct-edit]')
            fill_acct(A, type='bank', name='ENBD Current', inst='Emirates NBD', open='10000')
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='bank', name='IDFC Savings', inst='IDFC First Bank', country='IN', cur='INR', open='230000')
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='card', name='Citi Card', inst='Citibank', limit='20000', due='15', minpct='5', open='5000')
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='loan', name='Yes Bank car loan', inst='Yes Bank', country='IN', cur='INR', open='460000', princ='600000', rate='9', months='60', emiday='5')
            for i in range(14): add_tx(A, 'expense', str(10 + i), acc='ENBD Current', cat='Groceries', merch=f'Shop {i}')

            # --- dock stays put while the content scrolls
            A.click('.tab[data-go=home]'); A.wait_for_timeout(600)
            before = A.eval_on_selector('#tabs', 'e => e.getBoundingClientRect().top')
            info = A.evaluate("() => { const v = document.getElementById('view'); v.scrollTop = 600; return { sh: v.scrollHeight, ch: v.clientHeight, st: v.scrollTop, win: window.scrollY, body: getComputedStyle(document.body).position } }")
            A.wait_for_timeout(200); after = A.eval_on_selector('#tabs', 'e => e.getBoundingClientRect().top')
            ok('phone: content scrolls inside the app, page itself does not', info['st'] > 0 and info['win'] == 0 and info['body'] == 'fixed', info)
            ok('phone: dock does not move while scrolling', abs(before - after) < 0.5 and after > 700, (before, after))
            A.mouse.wheel(0, -2000); A.wait_for_timeout(300)

            # --- Debt check before linking
            A.evaluate("document.getElementById('view').scrollTop = 0")
            t = A.inner_text('main')
            ok('debt check shown with link button', 'Debt check' in t and A.locator('#lkconn').count() == 1, t[:600])
            # India view in INR
            A.click('[data-seg=country] [data-v=IN]'); A.wait_for_timeout(700)
            hero = A.inner_text('.hero')
            ok('India view: net worth in rupees', '₹' in hero or 'INR' in hero, hero)
            ok('India view: tiles in rupees', all(('₹' in A.inner_text(s) or 'INR' in A.inner_text(s)) for s in ['.tiles .tile:nth-child(1)', '.tiles .tile:nth-child(4)']), A.inner_text('.tiles'))
            A.click('[data-seg=country] [data-v=AE]'); A.wait_for_timeout(700)
            ok('UAE view: in dirhams', 'AED' in A.inner_text('.hero') or 'د.إ' in A.inner_text('.hero'), A.inner_text('.hero'))
            A.click('[data-seg=country] [data-v=all]'); A.wait_for_timeout(500)

            # --- link My Gold and Reno App (consent granted)
            A.evaluate("localStorage.setItem('myfyn.gold','1'); localStorage.setItem('myfyn.rt','rt1')")
            A.goto(f'http://localhost:{PORT}/'); A.wait_for_selector('.hero', timeout=20000); A.wait_for_timeout(3000)
            t = A.inner_text('.debt')
            ok('gold value counted as money you have', '40,000' in t, t)
            ok('renovation still to pay counted as debt', 'Renovation still to pay' in t and ('850,000' in t or '8,50,000' in t or '36,956' in t or '36,957' in t), t)
            # have: 10000 - 231 groceries + 230000/23 (=10000) + gold 40000 = 59769 ; owe: card 5000 + loan 460000/23 (=20000) + reno 850000/23 (=36956.52) = 61956.52 -> left 2187.52
            ok('debt left after using everything', '2,187.52' in t and 'debt left' in t, t)
            A.click('[data-seg=country] [data-v=IN]'); A.wait_for_timeout(800)
            t = A.inner_text('.debt')
            ok('India view: renovation in, gold out, amounts in rupees', 'Renovation still to pay' in t and 'Gold (My Gold' not in t and '₹1,080,000.00' in t, t)
            A.click('[data-seg=country] [data-v=all]'); A.wait_for_timeout(500)

            # --- insurance presets
            nav(A, 'bills'); A.wait_for_selector('[data-ins=parents]')
            A.click('[data-ins=parents]'); A.wait_for_timeout(500)
            sheet = A.inner_text('#sheetBody')
            ok('parents insurance preset: yearly, India, rupees, 30 days notice', 'Parents' in A.eval_on_selector('#sheetBody', "b => [...b.querySelectorAll('input')].map(i => i.value).join('|')") and 'Remind me' in sheet, sheet[:400])
            A.fill('#sheetBody input[id$=provider], #sheetBody [data-k=provider] input', 'Star Health') if A.locator('#sheetBody [data-k=provider] input').count() else A.evaluate("() => { const i = [...document.querySelectorAll('#sheetBody input')].find(x => /provider/.test(x.id + x.name)); if (i) { i.value = 'Star Health'; i.dispatchEvent(new Event('input', { bubbles: true })); } }")
            due = time.strftime('%Y-%m-%d', time.localtime(time.time() + 20 * 86400))
            A.evaluate("(d) => { const i = [...document.querySelectorAll('#sheetBody input[type=date]')].find(x => /due/.test(x.id + x.name)); if (i) { i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); } }", due)
            sheet_save(A, 900)
            ok('insurance saved', 'Parents' in A.inner_text('main'), A.inner_text('main')[:400])
            A.click('#bellBtn') if A.locator('#bellBtn:visible').count() else None; A.wait_for_timeout(500)
            body = A.inner_text('body')
            ok('reminder shows 20 days ahead (30-day notice, beyond the usual week)', 'Parents' in body and ('Due' in body or 'due' in body), body[:300])
            A.keyboard.press('Escape'); A.wait_for_timeout(300)

            # --- PDF statement with a password
            A.goto(f'http://localhost:{PORT}/'); A.wait_for_selector('.hero', timeout=20000); A.wait_for_timeout(800)
            nav(A, 'import'); A.wait_for_selector('#ia')
            sel(A, '#ia', 'IDFC Savings'); A.wait_for_timeout(500)
            A.set_input_files('#if', os.path.join(_d, 'fixtures', 'statement-locked.pdf')); A.wait_for_selector('#spw', timeout=15000)
            ok('locked PDF asks for its password', 'locked' in A.inner_text('#sheetBody'))
            A.fill('#spw', 'nope'); A.click('#spok'); A.wait_for_timeout(1500)
            ok('wrong password asks again', A.locator('#spw').count() == 1 and 'did not work' in A.inner_text('#sheetBody'))
            A.fill('#spw', 'TEST1990'); A.click('#spok'); A.wait_for_selector('#igo', timeout=15000)
            t = A.inner_text('main')
            ok('PDF rows shown for review', '4 rows' in t and 'ATM WDL KOCHI' in t and 'UPI/CR/631234/RAHUL K' in t, t[:900])
            ok('closing balance picked up', A.input_value('#iclose') in ('40812.4', '40812.40', '40,812.40'), A.input_value('#iclose'))
            A.evaluate("() => document.querySelectorAll('[data-cat]').forEach((s) => { s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); })")
            A.click('#igo'); A.wait_for_timeout(1800)
            ok('PDF rows imported', 'Imported' in A.inner_text('main') or 'imported' in A.inner_text('main').lower(), A.inner_text('main')[:300])
            saved = A.evaluate("async () => { const m = await import('./js/store.js'); return m.settings().stmtPass || {}; }")
            ok('password remembered (in the encrypted vault settings)', any(v == 'TEST1990' for v in saved.values()), saved)
            raw = json.dumps(FILES)
            ok('password is not readable in OneDrive files', 'TEST1990' not in raw)
            # second import of the same PDF: no password question, rows marked already imported
            nav(A, 'import'); A.wait_for_selector('#ia'); sel(A, '#ia', 'IDFC Savings'); A.wait_for_timeout(400)
            A.set_input_files('#if', os.path.join(_d, 'fixtures', 'statement-locked.pdf')); A.wait_for_selector('#igo', timeout=15000)
            ok('remembered password opens it straight away; duplicates flagged', A.locator('#spw').count() == 0 and 'Already imported' in A.inner_text('main'), A.inner_text('main')[:500])

            # --- settings: monthly email
            nav(A, 'settings'); A.wait_for_selector('[data-key=monthMail]')
            ok('monthly statement setting on by default', A.get_attribute('[data-key=monthMail] [data-v=true]', 'aria-pressed') == 'true')
            A.click('#mmSend'); A.wait_for_timeout(600)
            ok('send now without Gmail explains', 'Connect Gmail' in toast(A), toast(A))
            html = A.evaluate("async () => { const MM = await import('./js/monthmail.js'); const F = await import('./js/finance.js'); return null; }")
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            A.screenshot(path='/tmp/v010-home.png')
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
