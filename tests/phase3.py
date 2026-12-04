"""Phase 3 end-to-end: bills, claims, Zakat, property, vehicles, education — synthetic data only."""
import re, subprocess, sys, time, datetime
_r = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read(); exec(_r.split('def main():')[0])
_p2 = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])

def sheet_save(pg, wait=700):
    pg.click('#fok'); pg.wait_for_timeout(wait)

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors)
            A.wait_for_selector('#pw1'); PW = 'correct horse battery staple'
            A.fill('#pw1', PW); A.fill('#pw2', PW); A.click('#next'); A.wait_for_selector('#rk')
            RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)')); A.check('#saved'); A.click('#next')
            A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000); A.wait_for_timeout(800)
            A.click('[data-go=acct-edit]'); fill_acct(A, type='bank', name='ENBD Salary', inst='Emirates NBD', open='10000')
            A.click('.tab[data-go=more]'); A.wait_for_selector('.row[data-go=bills]')
            ok('More menu lists the life areas', all(x in A.inner_text('main') for x in ['Bills, taxes', 'Property', 'Vehicles', 'Education', 'Company claims', 'Zakat', 'Connected services']))

            # ---------- bills
            nav(A, 'bills'); A.wait_for_selector('#add'); A.click('#add'); A.wait_for_selector('#f-provider')
            due = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
            A.fill('#f-provider', 'DEWA'); A.fill('#f-nick', 'Marina electricity'); A.select_option('#f-cat', 'electricity'); A.fill('#f-amount', '420'); A.uncheck('#f-fixed'); A.fill('#f-due', due); sheet_save(A, 1000)
            ok('bill appears in the list', 'Marina electricity' in A.inner_text('main') and 'estimate' in A.inner_text('main'), A.inner_text('main')[:300])
            A.screenshot(path='/tmp/p3_bills.png', full_page=True)
            A.click('.tab[data-go=home]'); A.wait_for_selector('.hero'); A.wait_for_timeout(400)
            ok('home shows the bill under Bills & renewals', 'Bills & renewals' in A.inner_text('main') and 'Marina electricity' in A.inner_text('main'))
            nav(A, 'bills'); A.click('[data-due=bill]'); A.wait_for_selector('#paid')
            A.click('#paid'); A.wait_for_selector('#f-amount'); A.fill('#f-amount', '455.50'); sheet_save(A, 1500)
            t = A.inner_text('main')
            ok('payment saved: history row and last paid', 'Last paid' in t and '455.50' in t, t[:400])
            ok('verified bill becomes the next estimate', 'AED 455.50' in A.inner_text('.hero'), A.inner_text('.hero'))
            nxt = (datetime.date.fromisoformat(due))
            m = nxt.month % 12 + 1; y = nxt.year + (1 if nxt.month == 12 else 0)
            A.click('[data-back]'); A.wait_for_timeout(500)
            # attach-existing: no duplicate expense
            e = add_tx(A, 'expense', '150', acc='ENBD Salary', cat='Utilities', merch='du'); ok('plain expense saved', not e, e)
            nav(A, 'bills'); A.click('#add'); A.wait_for_selector('#f-provider'); A.fill('#f-provider', 'du'); A.fill('#f-amount', '150'); A.fill('#f-due', due); sheet_save(A, 1000)
            A.click('[data-due=bill] >> nth=1') if A.locator('[data-due=bill]').count() > 1 else A.click('[data-due=bill]'); A.wait_for_selector('#paid')
            # open the du bill specifically
            if 'du' not in A.inner_text('h1').split(): 
                A.click('[data-back]'); A.wait_for_timeout(400); A.click('.row:has-text("du") >> nth=0'); A.wait_for_selector('#paid')
            A.click('#paid'); A.wait_for_selector('#f-attach'); A.select_option('#f-attach', index=1); sheet_save(A, 1500)
            ok('attached payment, not a second expense', 'Last paid' in A.inner_text('main'))
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(500)
            ok('balance counts each payment once', 'AED 9,394.50' in A.inner_text('main'), A.inner_text('main')[:300])

            # ---------- claims
            e = add_tx(A, 'company', '300', acc='ENBD Salary', newto='Choppershoot claims'); ok('company expense saved', not e, e)
            nav(A, 'claims'); A.wait_for_selector('[data-claim]')
            ok('claim shows outstanding', 'Choppershoot claims' in A.inner_text('main') and '300.00' in A.inner_text('main'))
            A.click('[data-claim]'); A.wait_for_selector('#f-status'); A.select_option('#f-status', 'approved'); sheet_save(A)
            ok('claim status saved', 'Approved' in A.inner_text('main'), A.inner_text('main')[:300])
            A.click('[data-reimb]'); A.wait_for_selector('#f-amount'); sheet_save(A, 1500)
            ok('reimbursement settles the claim', 'AED 0.00' in A.inner_text('main') and 'Reimbursed' in A.inner_text('main'), A.inner_text('main')[:400])
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(400)
            ok('reimbursement is a transfer, not income', 'AED 9,394.50' in A.inner_text('main'), A.inner_text('main')[:300])

            # ---------- zakat
            nav(A, 'zakat'); A.wait_for_selector('#setup'); A.click('#setup'); A.wait_for_selector('#f-nisab'); A.fill('#f-nisab', '1000'); sheet_save(A)
            ok('zakat on eligible cash at 2.5%', 'AED 234.86' in A.inner_text('.hero'), A.inner_text('.hero'))
            ok('zakat due is also shown in rupees', 'In rupees' in A.inner_text('.hero') and '₹' in A.inner_text('.hero'), A.inner_text('.hero'))
            A.screenshot(path='/tmp/p3_zakat.png', full_page=True)
            ok('assumptions disclosed', 'Assumptions' in A.inner_text('main') and 'not subtracted' in A.inner_text('main'))
            A.click('#gold'); A.wait_for_selector('#f-amount'); A.fill('#f-amount', '100'); sheet_save(A)
            ok('gold Zakat added once, separately', 'AED 334.86' in A.inner_text('.hero'), A.inner_text('.hero'))
            A.click('#save'); A.wait_for_selector('[data-r="1"]'); A.click('[data-r="1"]'); A.wait_for_timeout(800)
            A.click('[data-z]'); A.wait_for_selector('#pay'); A.click('#pay'); A.wait_for_selector('#f-given'); A.select_option('#f-gcur', 'AED'); A.fill('#f-given', '100'); sheet_save(A, 1500)
            ok('payment recorded against the record', 'AED 234.86' in A.inner_text('.hero'), A.inner_text('.hero'))

            # ---------- property
            nav(A, 'props'); A.click('#add'); A.wait_for_selector('#f-name'); A.fill('#f-name', 'Marina flat'); A.select_option('#f-ptype', 'apartment'); A.fill('#f-price', '800000'); A.fill('#f-value', '900000'); sheet_save(A, 1000)
            A.click('[data-p]'); A.wait_for_selector('#exp')
            ok('property shows gain on purchase', 'Up AED 100,000.00' in A.inner_text('.hero'), A.inner_text('.hero'))
            A.click('#exp'); A.wait_for_selector('#f-amount'); A.fill('#f-amount', '500'); sheet_save(A, 1500)
            ok('property expense linked', 'AED 500.00' in A.inner_text('main') and 'Spent on it' in A.inner_text('main'), A.inner_text('main')[:300])

            # ---------- vehicle
            nav(A, 'vehicles'); A.click('#add'); A.wait_for_selector('#f-name'); A.fill('#f-name', 'Corolla'); A.fill('#f-odo', '10000'); sheet_save(A, 1000)
            A.click('[data-v]'); A.wait_for_selector('#fuel')
            for odo, cost in (('10500', '200'), ('11000', '220')):
                A.click('#fuel'); A.wait_for_selector('#f-litres'); A.fill('#f-amount', cost); A.fill('#f-litres', '40'); A.fill('#f-odo', odo); A.check('#f-full'); sheet_save(A, 1600)
            t = A.inner_text('main')
            A.screenshot(path='/tmp/p3_vehicle.png', full_page=True); A.set_viewport_size({'width': 1440, 'height': 900}); A.wait_for_timeout(400); A.screenshot(path='/tmp/p3_vehicle_desktop.png'); A.set_viewport_size({'width': 390, 'height': 844})
            ok('fuel economy km/L and L/100km', '12.5' in t and '8.0' in t and '0.44' in t, t[:700])

            # ---------- education
            nav(A, 'edu'); A.click('#add'); A.wait_for_selector('#f-name'); A.fill('#f-name', 'Aisha'); A.fill('#f-school', 'GEMS'); sheet_save(A, 1000)
            A.click('[data-k]'); A.wait_for_selector('#addfee'); A.click('#addfee'); A.wait_for_selector('#f-amount'); A.fill('#f-amount', '5000'); sheet_save(A, 1000)
            A.click('#pay'); A.wait_for_selector('#f-amount'); A.fill('#f-amount', '2000'); sheet_save(A, 1500)
            ok('part payment leaves the balance', 'AED 3,000.00 left' in A.inner_text('main'), A.inner_text('main')[:400])
            A.click('#pay'); A.wait_for_selector('#f-amount'); A.fill('#f-amount', '3000'); sheet_save(A, 1500)
            ok('fee shows paid', 'Paid' in A.inner_text('main'))

            # ---------- links, services
            A.click('.tab[data-go=tx]'); A.wait_for_selector('#types'); A.click('#types [data-t="expense"]'); A.wait_for_timeout(400)
            ok('add-transaction form can link to a bill, vehicle or property', A.query_selector('#link') is not None)
            A.click('[data-back]') if A.query_selector('[data-back]') else None
            nav(A, 'services'); ok('services register is honest', 'My Gold' in A.inner_text('main') and 'not possible' not in A.inner_text('main'))

            # ---------- second device reads the same life data
            ctx2, B2 = new_page(b, 'B', errors); B2.wait_for_selector('.hero', timeout=20000)
            nav(B2, 'bills'); B2.wait_for_timeout(600)
            ok('second device decrypts bills and Zakat', 'Marina electricity' in B2.inner_text('main'))
            real = [x for x in errors if 'Failed to load resource' not in x]
            ok('no script errors', not real, real[:5])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed')
    return 0 if passed == len(results) else 1

sys.exit(main())
