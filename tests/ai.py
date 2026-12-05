"""Ask Gemini (fake Gemini API), Google/Gemini keys read from OneDrive files, and Home's 30-day bills total. Synthetic data."""
import os, subprocess, sys, time, json, urllib.parse
_d = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(_d, 'run.py')).read().split('def main():')[0])
exec('def create_vault' + open(os.path.join(_d, 'phase5.py')).read().split('def create_vault', 1)[1].split('def main():')[0])

KEY = 'AIza' + 'x' * 35
SENT = []
GM = {'m1': ('"DEWA" <noreply@dewa.gov.ae>', 'Your DEWA bill is ready', 'Amount due AED 842.30. Due date: 20 Dec 2026', 'Tue, 01 Dec 2026 09:00:00 +0400')}
def gmail(route):
    u = route.request.url; h = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
    if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers=h)
    if '/messages?' in u: return route.fulfill(json={'messages': [{'id': k} for k in GM]}, headers=h)
    k = u.split('/messages/')[1].split('?')[0]; f, s, sn, d = GM[k]
    route.fulfill(json={'id': k, 'snippet': sn, 'payload': {'headers': [{'name': 'From', 'value': f}, {'name': 'Subject', 'value': s}, {'name': 'Date', 'value': d}]}}, headers=h)
TOK = []
def google_token(route):
    h = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
    if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers=h)
    f = dict(urllib.parse.parse_qsl(route.request.post_data)); TOK.append(f)
    if f.get('client_secret') != 'GOCSPX-' + 'a' * 28: return route.fulfill(status=400, json={'error': 'invalid_client'}, headers=h)
    if f['grant_type'] == 'authorization_code': return route.fulfill(json={'access_token': 'at1', 'expires_in': 3599, 'refresh_token': 'rt1'}, headers=h)
    return route.fulfill(json={'access_token': 'at2', 'expires_in': 3599}, headers=h)
PNG = bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000100ffff03000006000557bfabd40000000049454e44ae426082')
def gemini(route):
    h = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST'}
    r = route.request
    if r.method == 'OPTIONS': return route.fulfill(status=204, headers=h)
    if r.headers.get('x-goog-api-key') != KEY: return route.fulfill(status=400, json={'error': {'message': 'API key not valid.'}}, headers=h)
    if r.url.split('?')[0].endswith('/models'):
        return route.fulfill(json={'models': [{'name': 'models/gemini-2.0-flash', 'supportedGenerationMethods': ['generateContent']}, {'name': 'models/gemini-2.5-flash', 'supportedGenerationMethods': ['generateContent']}, {'name': 'models/gemini-2.5-flash-image', 'supportedGenerationMethods': ['generateContent']}, {'name': 'models/embedding-001', 'supportedGenerationMethods': ['embedContent']}]}, headers=h)
    body = json.loads(r.post_data); SENT.append((r.url, body))
    if 'registration card' in json.dumps(body):
        return route.fulfill(json={'candidates': [{'content': {'parts': [{'text': json.dumps({'make': 'Toyota', 'model': 'Land Cruiser', 'year': 2022, 'reg': 'Dubai A 12345', 'vin': 'JTMHV05J804123456', 'regExp': '2027-03-14', 'insuranceExp': '2027-03-10', 'fuel': 'petrol', 'country': 'AE', 'regDate': '2022-03-15'})}]}}]}, headers=h)
    if body.get('generationConfig', {}).get('responseMimeType') == 'application/json':
        return route.fulfill(json={'candidates': [{'content': {'parts': [{'text': json.dumps({'merchant': 'Lulu Hypermarket', 'amount': 128.5, 'currency': 'AED', 'date': '2026-12-02', 'category': 'Groceries', 'notes': 'weekly shop'})}]}}]}, headers=h)
    return route.fulfill(json={'candidates': [{'content': {'parts': [{'text': 'You spent **AED 456.20** on groceries.\n\n- Carrefour: AED 456.20'}]}}]}, headers=h)

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors); ctx.route('https://generativelanguage.googleapis.com/**', gemini); ctx.route('https://gmail.googleapis.com/**', gmail); ctx.route('https://oauth2.googleapis.com/token', google_token)
            create_vault(A)
            ok('chat button shows once unlocked', A.is_visible('#aiFab'))
            A.click('#aiFab'); A.wait_for_selector('#aiRetry')
            ok('without a key it explains how to add one', 'MyFin Gemini API Key' in A.inner_text('#aiPanel'))
            FILES['MyFin Gemini API Key.rtf'] = {'body': r'{\rtf1\ansi {\fonttbl\f0 Helvetica;} \f0 ' + KEY + r'\par }', 'etag': etag(), 'mod': now()}
            FILES['MyFin Google Client ID.rtf'] = {'body': r'{\rtf1\ansi \f0 625951852097-abc123.apps.googleusercontent.com\par }', 'etag': etag(), 'mod': now()}
            A.click('#aiRetry'); A.wait_for_selector('#aiQ')
            ok('key is read from the OneDrive file', 'MyFin Gemini API Key.rtf' in A.inner_text('#aiPanel'))
            A.evaluate("""async () => { const V = await import('/js/store.js');
              await V.mutate('accounts', r => { r.a1 = { type: 'bank', name: 'ENBD Salary', country: 'AE', currency: 'AED', opening: 500000, openingDate: '2026-11-01' }; r.a2 = { type: 'card', name: 'FAB Card', country: 'AE', currency: 'AED', opening: -120000, openingDate: '2026-11-01', dueDay: 15 }; });
              const c = Object.entries(V.records('categories')).find(([, x]) => x.name === 'Groceries')[0];
              const d = new Date().toISOString().slice(0, 10);
              await V.mutate('tx-' + d.slice(0, 4), r => { r.t1 = { type: 'expense', date: d, account: 'a1', amount: 45620, currency: 'AED', category: c, merchant: 'Carrefour' }; });
              const due = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
              await V.mutate('life', r => { r.b1 = { kind: 'bill', provider: 'DEWA', amount: 84230, cur: 'AED', cycle: 1, due: due(5), status: 'active' };
                r.b2 = { kind: 'bill', provider: 'Netflix', amount: 5500, cur: 'AED', cycle: 1, due: due(40), status: 'active' };
                r.b3 = { kind: 'bill', provider: 'Old', amount: 10000, cur: 'AED', cycle: 0, due: due(-3), status: 'active' }; }); }""")
            A.fill('#aiQ', 'How much on groceries this month?'); A.press('#aiQ', 'Enter'); A.wait_for_selector('.ai-msg.bot b', timeout=8000)
            ok('answer shown, with bold kept and no raw markdown', 'AED 456.20' in A.inner_text('.ai-msg.bot') and '**' not in A.inner_text('#aiPanel'))
            url, body = SENT[-1]; sysmsg = body['systemInstruction']['parts'][0]['text']
            ok('newest plain flash model is used', '/models/gemini-2.5-flash:generateContent' in url, url)
            ok('the key goes in a header, not the URL', 'AIza' not in url)
            ok('with "Include my numbers" Gemini gets the summary', 'ENBD Salary' in sysmsg and 'Carrefour' in sysmsg and 'DEWA' in sysmsg and 'Groceries' in sysmsg, sysmsg[:400])
            A.uncheck('#aiShare'); A.wait_for_timeout(500); A.fill('#aiQ', 'And last month?'); A.press('#aiQ', 'Enter'); A.wait_for_function("document.querySelectorAll('.ai-msg.bot').length >= 2", timeout=8000)
            url, body = SENT[-1]; sysmsg = body['systemInstruction']['parts'][0]['text']
            ok('with it off, no figures are sent', 'ENBD' not in sysmsg and 'Carrefour' not in sysmsg)
            ok('the conversation continues (earlier turns sent)', len(body['contents']) == 3 and body['contents'][1]['role'] == 'model', [c['role'] for c in body['contents']])
            A.click('#aiClose')
            # Home: due in the next 30 days = DEWA 842.30 + overdue 100.00 + FAB card 1,200.00 (Netflix is 40 days out)
            A.click('.tab[data-go=activity]'); A.wait_for_timeout(300); A.click('.tab[data-go=home]'); A.wait_for_selector('.due-card')
            t = A.inner_text('.due-card')
            ok('Home shows what is due in the next 30 days, in one figure', 'AED 2,142.30' in t and '1 overdue' in t and 'Netflix' not in t, t)
            # Google client ID read from OneDrive, no typing
            nav(A, 'inbox'); A.wait_for_selector('#gcon')
            ok('Google client ID is read from the OneDrive file, field hidden', 'MyFin Google Client ID.rtf' in A.inner_text('main') and not A.is_visible('#gcid') and A.evaluate("import('/js/store.js').then(V => V.settings().gmailClientId)") == '625951852097-abc123.apps.googleusercontent.com')
            # Zakat in AED, given in INR from the AED account at the real rate
            A.evaluate("import('/js/store.js').then(V => V.mutate('life', r => { r.z1 = { kind: 'zakat', date: '2026-03-20', hijri: '1 Shawwal 1447', hijriYear: '1447', rep: 'AED', total: 1250000, eligible: 0, deductions: 0, nisab: 0, rate: 2.5, due: 1250000, gold: 0, lines: [], ded: [] }; }))")
            nav(A, 'zakat'); A.wait_for_selector('[data-z=z1]'); A.click('[data-z=z1]'); A.wait_for_selector('#pay')
            A.click('#pay'); A.wait_for_selector('#f-given')
            ok('payment form offers "Given in" INR from an AED account', A.input_value('#f-gcur') == 'INR')
            A.fill('#f-given', '50000'); A.fill('#f-sent', '2200'); A.click('#fok'); A.wait_for_timeout(1500)
            t = A.inner_text('main')
            ok('INR payment counts at the real rate (AED 2,200 paid, AED 10,300 left)', 'AED 10,300.00' in A.inner_text('.hero') and 'paid AED 2,200.00' in t, A.inner_text('.hero'))
            ok('what is left is also shown in rupees', '₹' in A.inner_text('.hero'))
            tx = A.evaluate("import('/js/store.js').then(V => Object.values(V.records('tx-2026')).find(t => t.merchant === 'Zakat'))")
            ok('the transaction keeps the rupees given and leaves the AED account', tx['given'] == {'amount': 5000000, 'currency': 'INR'} and tx['amount'] == 220000 and tx['currency'] == 'AED' and abs(tx['rates']['INR'] - 0.044) < 1e-9, tx)
            # Scan a bill: upload a photo, Gemini fills the form
            A.click('.tab[data-go=tx]'); A.wait_for_selector('#scUp')
            A.set_input_files('#scUpF', files=[{'name': 'bill.png', 'mimeType': 'image/png', 'buffer': PNG}]); A.wait_for_selector('#scMsg:has-text("Check it")', timeout=8000)
            ok('a scanned bill fills amount, shop, date and category', A.input_value('#amt') == '128.50' and A.input_value('#merch') == 'Lulu Hypermarket' and A.input_value('#date') == '2026-12-02' and A.evaluate("document.querySelector('#cat').selectedOptions[0].textContent") == 'Groceries')
            body = SENT[-1][1]; ok('the image is sent to Gemini inline, as asked for JSON', body['contents'][0]['parts'][0]['inline_data']['mime_type'] == 'image/png' and body['generationConfig']['responseMimeType'] == 'application/json')
            ok('nothing is saved until Save', 'Lulu' not in json.dumps(A.evaluate("import('/js/store.js').then(V => V.records('tx-2026'))")))
            A.evaluate("navigator.clipboard.readText = async () => 'LULU HYPERMARKET TOTAL AED 128.50 02/12/2026'"); A.fill('#amt', '')
            A.click('#scPaste'); A.wait_for_selector('#scMsg:has-text("Check it")', timeout=8000)
            ok('pasted bill text is read too', A.input_value('#amt') == '128.50' and 'TOTAL AED 128.50' in SENT[-1][1]['contents'][0]['parts'][0]['text'])
            A.click('[data-back]'); A.wait_for_timeout(400)
            # Gmail: expired sign-in shows a reconnect prompt; a valid one is checked on refresh
            A.evaluate("import('/js/store.js').then(V => V.setSetting('gmailClientId', '625951852097-abc123.apps.googleusercontent.com'))")
            A.click('.tab[data-go=activity]'); A.wait_for_timeout(300); A.click('.tab[data-go=home]'); A.wait_for_selector('.hero')
            ok('Home offers to reconnect Gmail when the sign-in has expired', A.is_visible('#gmRe'))
            # Long-lived Gmail: the client secret is in the OneDrive file; coming back from Google with a code keeps a refresh token
            FILES['MyFin Google Client ID.rtf']['body'] = r'{\rtf1 625951852097-abc123.apps.googleusercontent.com\par GOCSPX-' + 'a' * 28 + r'\par }'
            A.evaluate("sessionStorage.setItem('myfyn.gm.state', 'st2'); sessionStorage.setItem('myfyn.gm.ver', 'v'.repeat(43)); sessionStorage.setItem('myfyn.gm.back', 'inbox')")
            A.evaluate("import('/js/store.js').then(V => V.setSetting('gmailClientSecret', 'GOCSPX-' + 'a'.repeat(28)))")
            A.goto(A.url.split('?')[0].split('#')[0] + '?code=abc&state=st2'); A.wait_for_selector('#gscan', timeout=20000); A.wait_for_timeout(1500)
            ok('returning from Google with a code: tokens fetched with the secret and PKCE verifier', any(f.get('grant_type') == 'authorization_code' and f.get('code') == 'abc' and f.get('code_verifier') == 'v' * 43 for f in TOK), TOK)
            ok('the refresh token is kept in the encrypted vault, the address is cleaned', A.evaluate("import('/js/store.js').then(V => V.settings().gmailRefresh)") == 'rt1' and '?code' not in A.url)
            ok('Gmail shows as staying signed in', 'stays signed in' in A.inner_text('main'), A.inner_text('main')[:600])
            A.evaluate("sessionStorage.removeItem('myfyn.gm')")   # the hour is up
            A.evaluate("import('/js/store.js').then(V => V.mutate('inbox', r => { for (const k of Object.keys(r)) delete r[k]; }))")
            pass
            # refresh = data, update = Settings
            A.click('#refreshBtn'); A.wait_for_timeout(2500)
            ok('after the hour, refresh gets a new token silently', any(f.get('grant_type') == 'refresh_token' and f.get('refresh_token') == 'rt1' for f in TOK), TOK)
            ok('refresh also checks Gmail', 'DEWA' in json.dumps(A.evaluate("import('/js/store.js').then(V => V.records('inbox'))")))
            ok('refresh gets the latest data without offering an app update', A.locator('[data-r="1"]').count() == 0 and A.get_attribute('#refreshBtn', 'aria-label') == 'Refresh data')
            nav(A, 'settings'); A.wait_for_selector('#updateApp'); A.click('#updateApp'); A.wait_for_selector('[data-r="0"]')
            ok('Update app lives in Settings', 'Update MyFin?' in A.inner_text('#sheet')); A.click('[data-r="0"]'); A.wait_for_timeout(500)
            # Notification center
            A.evaluate("""async () => { const V = await import('/js/store.js'); const c = Object.entries(V.records('categories')).find(([, x]) => x.name === 'Groceries')[0];
              await V.mutate('budgets', r => { r.b1 = { category: c, amount: 30000, currency: 'AED' }; });
              await V.mutate('inbox', r => { r.gx = { kind: 'receipt', merchant: 'Talabat', amount: 64.5, cur: 'AED', date: new Date().toISOString().slice(0, 10), status: 'done', src: 'gmail' }; }); }""")
            A.click('.tab[data-go=activity]'); A.wait_for_timeout(300); A.click('.tab[data-go=home]'); A.wait_for_timeout(2000)
            ok('bell shows a count of things needing attention', A.is_visible('#bellN') and int(A.inner_text('#bellN')) >= 3, A.inner_text('#bellN'))
            A.click('#bellBtn'); A.wait_for_selector('#ntClose'); t = A.inner_text('#sheet')
            ok('notifications list dues, overdue, over budget and a Gmail receipt not recorded', 'DEWA' in t and 'Overdue' in t and 'Over budget: Groceries' in t and 'Not in your records: Talabat' in t, t)
            A.click('[data-n]:has-text("Over budget")'); A.wait_for_timeout(600)
            ok('tapping one opens the right screen', 'Budget' in A.inner_text('main'))
            # add your own: a new bill type
            nav(A, 'bills'); A.click('#add'); A.wait_for_selector('#f-cat'); A.select_option('#f-cat', '__add'); A.fill('#f-cat-new', 'Maid salary')
            ok('choice lists offer "Add your own"', A.is_visible('#f-cat-new'))
            A.fill('#f-provider', 'Maria'); A.fill('#f-amount', '1500'); A.click('#fok'); A.wait_for_timeout(1200)
            ok('the new type is saved and offered next time', 'Maid salary' in json.dumps(A.evaluate("import('/js/store.js').then(V => V.settings().customOpts)")) and 'Maid salary' in A.inner_text('main'), A.inner_text('main')[:300])
            A.evaluate("document.querySelector('#lockBtn').click()"); A.wait_for_selector('#pw')
            ok('chat hidden and cleared when locked', not A.is_visible('#aiFab') and A.locator('.ai-msg.me').count() == 0)
            # Vehicle: scan the registration card (front and back) and the form fills in
            A.reload(); A.wait_for_selector('.hero', timeout=20000); A.wait_for_timeout(500)
            A.evaluate("document.querySelector('.tab[data-go=more]').click()"); A.wait_for_selector('.row[data-go=vehicles]')
            A.evaluate("document.querySelector('.row[data-go=vehicles]').click()"); A.wait_for_selector('#add'); A.click('#add'); A.wait_for_selector('#vup', state='attached')
            A.set_input_files('#vup', files=[{'name': 'front.png', 'mimeType': 'image/png', 'buffer': PNG}, {'name': 'back.png', 'mimeType': 'image/png', 'buffer': PNG}])
            A.wait_for_selector('#vmsg:has-text("Filled")', timeout=8000)
            vals = A.evaluate("['name','make','model','year','reg','vin','regExp','insuranceExp','fuel','country','pdate'].map(k => document.querySelector('#f-' + k).value)")
            ok('the registration card fills the vehicle form', vals == ['Toyota Land Cruiser', 'Toyota', 'Land Cruiser', '2022', 'Dubai A 12345', 'JTMHV05J804123456', '2027-03-14', '2027-03-10', 'petrol', 'AE', '2022-03-15'], vals)
            ok('both sides are sent to Gemini', len([p for p in SENT[-1][1]['contents'][0]['parts'] if 'inline_data' in p]) == 2)
            A.click('#fok'); A.wait_for_timeout(1200)
            ok('the vehicle is saved with the card details', 'Dubai A 12345' in json.dumps(A.evaluate("import('/js/store.js').then(V => V.docNames().map(n => V.records(n)))")))

            # App lock: set a passcode, it is asked on the next open, wrong code refused, right code opens
            A.evaluate("document.querySelector('.tab[data-go=more]').click()"); A.wait_for_selector('.row[data-go=security]')
            A.evaluate("document.querySelector('.row[data-go=security]').click()"); A.wait_for_selector('[data-act=pc-set]')
            A.click('[data-act=pc-set]'); A.wait_for_selector('#pc1'); A.wait_for_timeout(700); A.fill('#pc1', '2468'); A.fill('#pc2', '2469'); A.click('#pcok')
            ok('two different passcodes are refused', 'different' in A.inner_text('#pcerr'))
            A.fill('#pc2', '2468'); A.click('#pcok'); A.wait_for_timeout(1500)
            lk = A.evaluate("import('/js/store.js').then(V => V.settings().appLock)")
            ok('the passcode is kept only as a hash in the encrypted vault', lk and 'h' in lk and '2468' not in json.dumps(lk).replace(lk.get('h', ''), '').replace(lk.get('s', ''), '') and lk.get('len') == 4, lk)
            ok('security shows the passcode is on', 'Change passcode' in A.inner_text('main'))
            A.reload(); A.wait_for_selector('#pinlock #plin', timeout=20000)
            ok('MyFin asks for the passcode when it opens', A.is_visible('#pinlock'))
            ok('the passcode field can be filled by a password manager', A.get_attribute('#plin', 'autocomplete') == 'current-password' and A.get_attribute('#plin', 'type') == 'password')
            ok('lock screen shows 4 dots and fits the screen', A.locator('.pl-dots i').count() == 4 and A.eval_on_selector('.pl-box', 'e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height < 640 }'), A.eval_on_selector('.pl-box', 'e => JSON.stringify(e.getBoundingClientRect())'))
            A.set_viewport_size({'width': 375, 'height': 667}); A.wait_for_timeout(200)
            ok('lock screen fits a small iPhone too', A.eval_on_selector('.pl-box', 'e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight }'), A.eval_on_selector('.pl-box', 'e => JSON.stringify(e.getBoundingClientRect())'))
            A.screenshot(path='/tmp/lock-small.png'); A.set_viewport_size({'width': 390, 'height': 844}); A.wait_for_timeout(200); A.screenshot(path='/tmp/lock.png')
            for k in '11': A.click(f'.pl-k[data-k="{k}"]')
            ok('dots fill as digits are tapped', A.locator('.pl-dots i.on').count() == 2)
            for k in '11': A.click(f'.pl-k[data-k="{k}"]')
            A.wait_for_timeout(800); ok('a wrong passcode is refused', A.is_visible('#pinlock') and 'Wrong' in A.inner_text('#plerr'))
            A.fill('#plin', '2468'); A.wait_for_selector('#pinlock', state='detached', timeout=5000); A.wait_for_selector('.hero', timeout=8000)
            ok('the right passcode opens MyFin', A.is_visible('.hero'))
            # a 6-digit passcode from before 0.10.0 still opens MyFin, then MyFin asks once for a 4-digit one
            A.evaluate("Promise.all([import('/js/store.js'), import('/js/applock.js')]).then(async ([V, LK]) => { const l = await LK.make('135790'); delete l.len; await V.setSetting('appLock', l); })"); A.wait_for_timeout(800)
            A.reload(); A.wait_for_selector('#pinlock #plin', timeout=20000)
            ok('old 6-digit lock shows 6 dots', A.locator('.pl-dots i').count() == 6)
            A.fill('#plin', '135790'); A.wait_for_selector('#pinlock', state='detached', timeout=5000); A.wait_for_selector('#pc1', timeout=5000)
            ok('after an old 6-digit unlock MyFin asks for a 4-digit passcode', 'Choose a 4-digit passcode' in A.inner_text('#sheetBody'))
            A.fill('#pc1', '2468'); A.fill('#pc2', '2468'); A.click('#pcok'); A.wait_for_timeout(1500)
            # Zoom is blocked
            vp = A.get_attribute('meta[name=viewport]', 'content')
            ok('zoom is turned off', 'user-scalable=no' in vp and 'maximum-scale=1' in vp, vp)
            prevented = A.evaluate("(() => { const e = new WheelEvent('wheel', { ctrlKey: true, cancelable: true, deltaY: -10 }); window.dispatchEvent(e); return e.defaultPrevented; })()")
            ok('trackpad pinch zoom is stopped', prevented is True)
            # turning it off again
            A.evaluate("document.querySelector('.tab[data-go=more]').click()"); A.wait_for_selector('.row[data-go=security]')
            A.evaluate("document.querySelector('.row[data-go=security]').click()"); A.wait_for_selector('[data-act=pc-off]')
            A.click('[data-act=pc-off]'); A.wait_for_selector('.sheet [data-r="1"]'); A.click('.sheet [data-r="1"]'); A.wait_for_timeout(1200)
            A.reload(); A.wait_for_selector('.hero', timeout=20000)
            ok('with the passcode off MyFin opens straight away', not A.query_selector('#pinlock'))
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
