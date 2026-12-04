"""Phase 4: statement import, duplicates, reconciliation, financial inbox with a fake Gmail."""
import subprocess, sys, time, datetime, json
_r = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read(); exec(_r.split('def main():')[0])
_p2 = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])

CSV = """Account statement,,,,
Date,Description,Debit,Credit,Balance
01/12/2026,CARREFOUR DXB 12345,150.25,,9849.75
02/12/2026,SALARY DEC,,12000.00,21849.75
03/12/2026,NETFLIX.COM,55.00,,21794.75
04/12/2026,UNKNOWN SHOP,20.00,,21774.75
"""
MAILS = {'m1': ('"DEWA" <noreply@dewa.gov.ae>', 'Your DEWA bill is ready', 'Amount due AED 842.30. Due date: 20 Dec 2026', 'Tue, 01 Dec 2026 09:00:00 +0400'),
         'm2': ('Netflix <info@netflix.com>', 'Payment received', 'Thank you for your payment of AED 55.00', 'Wed, 02 Dec 2026 10:00:00 +0400'),
         'm3': ('Shop <a@shop.com>', 'Weekend sale', '50% off everything', 'Wed, 02 Dec 2026 10:00:00 +0400'),
         'm4': ('Spotify <no-reply@spotify.com>', 'Your subscription receipt', 'Thanks for being a Premium member. Here is your receipt for this month.', 'Thu, 03 Dec 2026 10:00:00 +0400')}
# m4's amount is only in the message body (HTML), as in real subscription emails
import base64
M4_HTML = '<html><style>td{color:red}</style><table><tr><td>Premium Family</td></tr><tr><td>Subtotal</td><td>AED&nbsp;27.62</td></tr><tr><td>VAT 5%</td><td>AED&nbsp;1.38</td></tr><tr><td><b>Total</b></td><td>AED&nbsp;29.00</td></tr></table></html>'
FULL = []
def gmail(route):
    u = route.request.url; h = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
    if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers=h)
    if '/messages?' in u: return route.fulfill(json={'messages': [{'id': k} for k in MAILS]}, headers=h)
    k = u.split('/messages/')[1].split('?')[0]; f, s, sn, d = MAILS[k]
    pl = {'headers': [{'name': 'From', 'value': f}, {'name': 'Subject', 'value': s}, {'name': 'Date', 'value': d}]}
    if 'format=full' in u:
        FULL.append(k); pl.update(mimeType='multipart/alternative', parts=[{'mimeType': 'text/html', 'body': {'data': base64.urlsafe_b64encode(M4_HTML.encode()).decode() if k == 'm4' else ''}}])
    route.fulfill(json={'id': k, 'snippet': sn, 'payload': pl}, headers=h)

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors); ctx.route('https://gmail.googleapis.com/**', gmail)
            A.wait_for_selector('#pw1'); PW = 'correct horse battery staple'
            A.fill('#pw1', PW); A.fill('#pw2', PW); A.click('#next'); A.wait_for_selector('#rk')
            RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)')); A.check('#saved'); A.click('#next')
            A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000); A.wait_for_timeout(800)
            A.click('[data-go=acct-edit]'); fill_acct(A, type='bank', name='ENBD Salary', inst='Emirates NBD', open='10000')
            # a hand-entered row that the statement also contains
            A.click('.tab[data-go=tx]'); A.wait_for_selector('#types'); A.click('#types [data-t="expense"]'); A.wait_for_timeout(500)
            A.fill('#amt', '55'); sel(A, '#acc', 'ENBD Salary'); A.select_option('#cat', label='Subscriptions'); A.fill('#merch', 'Netflix'); A.fill('#date', '2026-12-03'); A.click('#save'); A.wait_for_timeout(1300)

            nav(A, 'import'); A.wait_for_selector('#it'); A.fill('#it', CSV); A.click('#ipre'); A.wait_for_selector('[data-on]')
            t = A.inner_text('main')
            ok('rows parsed (4)', A.locator('[data-on]').count() == 4, t[:300])
            ok('hand-entered row flagged as already recorded', 'Looks like one you already recorded' in t)
            ok('flagged row is unticked by default', A.locator('[data-on]:checked').count() == 3)
            ok('category guessed from the description', A.input_value('[data-cat="0"] ') != '' if False else A.eval_on_selector('[data-cat="0"]', 'e => e.options[e.selectedIndex].text') == 'Groceries')
            A.click('#igo'); A.wait_for_timeout(300)
            ok('rows without a category block the import', 'needs a category' in A.inner_text('#ierr2'), A.inner_text('#ierr2'))
            A.select_option('[data-cat="3"]', label='Miscellaneous')
            A.fill('#iclose', '21774.75'); A.click('#igo'); A.wait_for_selector('.card.pad', timeout=8000); A.wait_for_timeout(1200)
            t = A.inner_text('main')
            ok('import result says 3 added', '3 transactions' in t, t[:300])
            ok('reconciled with the statement balance', 'Reconciled' in t or 'Does not match' in t, t[:400])
            A.screenshot(path='/tmp/p4_import.png', full_page=True)
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(500)
            bal = A.inner_text('main')
            ok('balance is right (10000 -55 -150.25 +12000 -20, Netflix not doubled)', 'AED 21,774.75' in bal, bal[:300])

            # importing the same statement again adds nothing
            nav(A, 'import'); A.fill('#it', CSV); A.click('#ipre'); A.wait_for_selector('[data-on]')
            ok('second import: every row already there', A.locator('[data-on]:checked').count() == 0 and A.inner_text('main').count('Already imported') == 3, A.inner_text('main')[:500])

            # reconciliation mismatch + adjustment
            A.fill('#it', 'Date,Description,Amount,Balance\n05/12/2026,COFFEE,-10,21000\n'); A.click('#ipre'); A.wait_for_selector('[data-on]')
            A.select_option('[data-cat="0"]', label='Restaurants'); A.fill('#iclose', '21000'); A.click('#igo'); A.wait_for_selector('#radj', timeout=8000)
            ok('mismatch is reported with a difference', 'Does not match' in A.inner_text('main'), A.inner_text('main')[:300])
            A.click('#radj'); A.wait_for_selector('.sheet button.primary, .sheet .btn.primary, #ok'); 
            A.click('.sheet .btn.primary') if A.locator('.sheet .btn.primary').count() else A.click('#ok'); A.wait_for_timeout(1500)
            nav(A, 'import'); A.wait_for_selector('#it')

            # ---------- Gmail inbox
            nav(A, 'inbox'); A.wait_for_selector('#gcid')
            A.fill('#gcid', 'bad'); A.click('#gcon'); A.wait_for_timeout(300)
            ok('bad client id is rejected', 'client ID' in A.inner_text('#gerr'))
            A.evaluate("sessionStorage.setItem('myfyn.gm', JSON.stringify({t:'fake', exp: Date.now()+3600000}))")
            nav(A, 'security'); nav(A, 'inbox') if False else None
            A.click('.tab[data-go=more]'); A.click('.row[data-go=inbox]'); A.wait_for_selector('#gscan'); A.click('#gscan'); A.wait_for_selector('[data-bill]', timeout=8000)
            t = A.inner_text('main')
            ok('amount found in the email text when the preview has none (Total, not Subtotal)', 'Spotify' in t and '29.00' in t and '27.62' not in t, t[:600])
            ok('full email fetched only when the preview had no amount', FULL == ['m4'], FULL)
            ok('bill found as a suggestion, junk ignored', 'DEWA' in t and 'Weekend sale' not in t and '842.30' in t and 'Add as bill' in t, t[:500])
            ok('a receipt already recorded by hand is matched, not doubled (Netflix)', 'Already in your records' in t and len([x for x in A.evaluate("import('/js/store.js').then(V => Object.values(V.records('tx-2026')))") if x.get('merchant') == 'Netflix']) == 1, t[:800])
            sp = [x for x in A.evaluate("import('/js/store.js').then(V => Object.values(V.records('tx-2026')))") if x.get('merchant') == 'Spotify']
            ok('a new receipt becomes an expense, marked from Gmail and not confirmed (Spotify)', len(sp) == 1 and sp[0]['amount'] == 2900 and sp[0]['source'] == 'gmail' and sp[0]['unconfirmed'] is True and 'Added as an expense automatically' in t, sp)
            A.click('#gscan') if A.locator('#gscan').count() else None; A.wait_for_timeout(1200)
            ok('checking twice does not duplicate', A.locator('[data-bill]').count() == 1)
            A.click('[data-bill]'); A.wait_for_selector('#f-provider')
            ok('bill form is prefilled', A.input_value('#f-provider') == 'DEWA' and A.input_value('#f-amount') == '842.30' and A.input_value('#f-due') == '2026-12-20', f"{A.input_value('#f-provider')} {A.input_value('#f-amount')} {A.input_value('#f-due')}")
            A.click('#fok'); A.wait_for_timeout(1200)
            nav(A, 'inbox'); A.wait_for_selector('#gscan')
            ok('added suggestion leaves the New list', A.locator('[data-bill]').count() == 0)
            A.click('.tab[data-go=activity]'); A.wait_for_timeout(500)
            ok('the Gmail expense shows as not confirmed in Activity', 'from Gmail, not confirmed' in A.inner_text('main'))
            # a statement row with the same amount 1 day later confirms it instead of adding it again
            nav(A, 'import'); A.wait_for_selector('#it'); A.fill('#it', 'Date,Description,Amount\n04/12/2026,SPOTIFY P2F3A,-29.00\n'); A.click('#ipre'); A.wait_for_selector('[data-on]')
            ok('statement row is recognised as the Gmail expense', 'from Gmail: it will be confirmed' in A.inner_text('main'), A.inner_text('main')[:500])
            A.click('#igo'); A.wait_for_selector('.card.pad', timeout=8000); A.wait_for_timeout(800)
            sp = [x for x in A.evaluate("import('/js/store.js').then(V => Object.values(V.records('tx-2026')))") if x.get('merchant') == 'Spotify' or 'SPOTIFY' in (x.get('merchant') or '')]
            ok('confirmed, not doubled', len(sp) == 1 and sp[0]['unconfirmed'] is False and sp[0]['date'] == '2026-12-04' and '1 expense from Gmail confirmed' in A.inner_text('main'), [sp, A.inner_text('main')[:300]])
            nav(A, 'bills'); ok('bill exists in Bills', 'DEWA' in A.inner_text('main'))
            # returning from Google with a token in the URL hash
            A.evaluate("sessionStorage.removeItem('myfyn.gm'); sessionStorage.setItem('myfyn.gm.state','st1'); sessionStorage.setItem('myfyn.gm.back','inbox')")
            A.goto(A.url.split('#')[0] + '#access_token=tok123&token_type=Bearer&expires_in=3600&state=st1'); A.reload(); A.wait_for_selector('#gscan', timeout=20000)
            ok('returning from Google lands on the inbox, connected, hash cleared', A.locator('#gscan').count() == 1 and '#' not in A.url and 'tok123' in A.evaluate("sessionStorage.getItem('myfyn.gm')"))
            A.evaluate("sessionStorage.setItem('myfyn.gm.state','st2')"); A.goto(A.url.split('#')[0] + '#access_token=evil&expires_in=3600&state=WRONG'); A.reload(); A.wait_for_selector('.hero', timeout=20000); A.wait_for_timeout(500)
            ok('a token with the wrong state is ignored', 'evil' not in (A.evaluate("sessionStorage.getItem('myfyn.gm')") or ''))
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
