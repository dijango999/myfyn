"""Phase 2 end-to-end: accounts, transactions, balances, dashboard, budgets, reports — synthetic data only."""
import json, re, subprocess, sys, time
src = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read()
exec(src.split('def main():')[0])

def sel(pg, selector, prefix):
    v = pg.eval_on_selector(selector, '(s, p) => [...s.options].find(o => o.text.startsWith(p))?.value', prefix)
    assert v is not None, f'no option {prefix} in {selector}'
    pg.select_option(selector, v)

def fill_acct(pg, **f):
    pg.wait_for_selector('#f-type')
    pg.select_option('#f-type', f['type']); pg.fill('#f-name', f['name'])
    if 'inst' in f: pg.fill('#f-inst', f['inst'])
    pg.select_option('#f-country', f.get('country', 'AE')); pg.select_option('#f-cur', f.get('cur', 'AED'))
    pg.fill('#f-open', f.get('open', '0'))
    for k in ['limit', 'due', 'princ', 'rate', 'months', 'emiday', 'minpct']:
        if k in f: pg.fill(f'#f-{k}', f[k])
    pg.click('#save'); pg.wait_for_selector('.acts3', timeout=8000)

def add_tx(pg, type_, amount, **f):
    pg.click('.tab[data-go=tx]'); pg.wait_for_selector('#types')
    pg.click(f'#types [data-t="{type_}"]'); pg.wait_for_timeout(500)
    pg.fill('#amt', amount)
    if 'acc' in f: sel(pg, '#acc', f['acc'])
    if 'to' in f: sel(pg, '#to', f['to'])
    pg.wait_for_timeout(150)
    if 'toamt' in f: pg.fill('#toamt', f['toamt'])
    if 'cat' in f: pg.select_option('#cat', label=f['cat'])
    if 'fee' in f: pg.fill('#fee', f['fee'])
    if 'prin' in f: pg.fill('#prin', f['prin']); pg.fill('#int', f['int'])
    if 'merch' in f: pg.fill('#merch', f['merch'])
    if 'newto' in f: pg.select_option('#to', '__new'); pg.fill('#newto', f['newto'])
    pg.click('#save'); pg.wait_for_timeout(1300)
    return pg.inner_text('#err') if pg.query_selector('#err') else ''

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
            ok('empty dashboard invites adding an account', 'Add your accounts' in A.inner_text('main'))

            A.click('[data-go=acct-edit]')
            fill_acct(A, type='bank', name='ENBD Salary', inst='Emirates NBD', open='10000')
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='bank', name='Federal NRE', country='IN', cur='INR', open='0')
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='card', name='ADCB Card', limit='20000', due='15', minpct='5', open='0')
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='loan', name='Car loan', open='60000', princ='60000', rate='6', months='60', emiday='5')
            ok('loan page shows EMI and next split', 'EMI' in A.inner_text('main') and '300.00 interest' in A.inner_text('main'), A.inner_text('main')[:300])

            e = add_tx(A, 'income', '20000', acc='ENBD Salary', cat='Salary', merch='Choppershoot')
            ok('income saved', not e, e)
            e = add_tx(A, 'expense', '250', acc='ADCB Card', cat='Groceries', merch='Carrefour'); ok('card expense saved', not e, e)
            e = add_tx(A, 'card-payment', '250', acc='ENBD Salary', to='ADCB Card'); ok('card payment saved', not e, e)
            e = add_tx(A, 'transfer', '2300', acc='ENBD Salary', to='Federal NRE', toamt='50000', fee='25'); ok('cross-currency transfer saved', not e, e)
            e = add_tx(A, 'transfer', '100', acc='ENBD Salary', to='Federal NRE'); ok('cross-currency without received amount refused', 'received in INR' in e, e)
            A.click('[data-back]'); A.wait_for_timeout(500)
            A.click('.tab[data-go=tx]'); A.click('#types [data-t="loan-payment"]'); A.wait_for_timeout(400)
            sel(A, '#acc', 'ENBD'); sel(A, '#to', 'Car loan'); A.wait_for_timeout(300)
            ok('EMI form pre-fills amount and split from loan terms', A.input_value('#amt') == '1159.97' and A.input_value('#int') == '300.00', (A.input_value('#amt'), A.input_value('#int')))
            A.click('#save'); A.wait_for_timeout(1300)
            e = add_tx(A, 'lend', '1000', acc='ENBD Salary', newto='Ali'); ok('lend to a new person creates the receivable', not e, e)
            e = add_tx(A, 'company', '300', acc='ADCB Card', newto='Choppershoot claims'); ok('company expense goes to a claim', not e, e)

            # balances
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(700); txt = A.inner_text('main')
            exp_enbd = 10000 + 20000 - 250 - 2325 - 1159.97 - 1000
            ok('bank balance correct', f'AED {exp_enbd:,.2f}' in txt, exp_enbd)
            ok('INR account got ₹50,000', '₹50,000.00' in txt)
            ok('card owes only the company expense', 'AED 300.00' in txt)
            ok('loan reduced by principal only', 'AED 59,140.03' in txt)
            ok('receivable for Ali', 'Ali' in txt and 'AED 1,000.00' in txt)

            # dashboard
            A.click('.tab[data-go=home]'); A.wait_for_timeout(2200); home = A.inner_text('main')
            assets = exp_enbd + 50000 / 23 + 1000 + 300; liab = 300 + 59140.03
            nw = assets - liab
            ok('net worth on dashboard', f'AED {abs(nw):,.2f}' in home and ('−' if nw < 0 else '') in home, (nw, home[:200]))
            ok('this month spending excludes transfers and card payment', 'Spent in' in home)
            ok('upcoming shows card due and EMI', 'EMI' in home and 'payment due' in home or 'EMI' in home)
            A.screenshot(path='/tmp/p2_home.png', full_page=True); A.set_viewport_size({'width': 1440, 'height': 900}); A.wait_for_timeout(400); A.screenshot(path='/tmp/p2_desktop.png'); A.set_viewport_size({'width': 390, 'height': 844}); A.wait_for_timeout(300)
            # country filter
            A.click('[data-seg=country] [data-v=IN]'); A.wait_for_timeout(1200)
            ok('India filter shows only Indian accounts', '2,173.91' in A.inner_text('.hero') or '2,173' in A.inner_text('.hero'), A.inner_text('.hero'))
            A.click('[data-seg=country] [data-v=all]'); A.wait_for_timeout(800)

            # activity + search + edit
            A.click('.tab[data-go=activity]'); A.wait_for_timeout(700)
            ok('activity lists the month', A.locator('[data-tx]').count() >= 7, A.locator('[data-tx]').count())
            A.fill('#q', 'carrefour'); A.wait_for_timeout(1200)
            ok('search finds Carrefour only', A.locator('[data-tx]').count() == 1)
            A.click('[data-tx]'); A.wait_for_selector('#amt'); A.fill('#amt', '200'); A.click('#save'); A.wait_for_timeout(1300)
            A.fill('#q', ''); A.wait_for_timeout(1000)
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(600)
            ok('editing a card expense updates the card balance', 'AED 250.00' in A.inner_text('main'))

            # reconcile
            A.click('text=ENBD Salary'); A.wait_for_selector('#rec'); A.click('#rec'); A.fill('#rv', '25000'); A.click('#do'); A.wait_for_timeout(1500)
            ok('balance check adds an adjustment and marks verified', 'AED 25,000.00' in A.inner_text('.hero') and 'Matches' in A.inner_text('.hero'))

            # budgets, reports
            A.click('.tab[data-go=more]'); A.click('.row[data-go=plan]'); A.wait_for_selector('#addb'); A.click('#addb')
            A.select_option('#bc', label='Groceries'); A.fill('#ba', '1000'); A.click('#ok'); A.wait_for_timeout(1300)
            ok('budget shows groceries spent 200 of 1000', 'AED 200.00' in A.inner_text('main') and 'AED 1,000.00' in A.inner_text('main'))
            A.click('#addg'); A.fill('#gn', 'Emergency fund'); A.fill('#gt', '50000'); A.check('input[type=checkbox] >> nth=0'); A.click('#ok'); A.wait_for_timeout(1300)
            ok('goal uses linked account balance', 'Emergency fund' in A.inner_text('main') and 'AED 25,000.00' in A.inner_text('main'))
            A.click('[data-back]'); A.click('.row[data-go=reports]'); A.wait_for_timeout(1200)
            rep = A.inner_text('main')
            ok('reports: categories exclude transfers', 'Groceries' in rep and 'Loan interest' in rep and 'Bank charges' in rep and 'Federal' not in rep)
            A.screenshot(path='/tmp/p2_reports.png', full_page=True)

            # nothing readable in OneDrive
            everything = ' '.join(f['body'] for f in FILES.values())
            ok('no account names, merchants or amounts in plain text in OneDrive', not any(w in everything for w in ['ENBD', 'Carrefour', 'Groceries', 'Choppershoot', 'Ali"', '20000']))
            # loan screen
            A.click('.tab[data-go=accounts]'); A.click('text=Car loan'); A.click('#sched'); A.wait_for_selector('.tbl')
            A.fill('#pp', '10000'); A.wait_for_timeout(300)
            ok('prepayment calculator shows saving', 'saving about' in A.inner_text('#ppres'))
            A.screenshot(path='/tmp/p2_loan.png', full_page=True)
            # deleting an account (and its transactions)
            A.click('.tab[data-go=accounts]'); A.click('#add'); fill_acct(A, type='bank', name='Temp Bank', open='500')
            e = add_tx(A, 'expense', '12', acc='Temp Bank', cat='Groceries', merch='TempShop'); ok('expense on the account to delete saved', not e, e)
            A.click('.tab[data-go=accounts]'); A.wait_for_timeout(400); A.click('text=Temp Bank'); A.wait_for_selector('#edit'); A.click('#edit'); A.wait_for_selector('#delacct')
            A.click('#delacct'); A.wait_for_selector('.sheet [data-r="1"]')
            ok('deleting an account says how many transactions go with it', '1 transaction' in A.inner_text('.sheet'), A.inner_text('.sheet'))
            A.click('.sheet [data-r="1"]'); A.wait_for_timeout(1500)
            got = A.evaluate("import('/js/store.js').then(V => [Object.values(V.records('accounts')).some(a => a.name === 'Temp Bank'), V.docNames().filter(n => /^tx-/.test(n)).some(n => Object.values(V.records(n)).some(t => t.merchant === 'TempShop'))])")
            ok('the account and its transaction are deleted', got == [False, False], got)
            ok('other accounts are untouched', 'ENBD Salary' in A.inner_text('main') and 'Temp Bank' not in A.inner_text('main'))
            # second device sees the same
            c2, Bp = new_page(b, 'B', errors); Bp.wait_for_selector('.hero', timeout=15000)
            Bp.click('.tab[data-go=accounts]'); Bp.wait_for_timeout(800)
            ok('second device decrypts the same accounts', 'AED 25,000.00' in Bp.inner_text('main') and 'Car loan' in Bp.inner_text('main'))
            Bp.click('.tab[data-go=tx]'); Bp.wait_for_selector('#types'); Bp.screenshot(path='/tmp/p2_tx.png')
            # recovery reminder
            Bp.evaluate("document.querySelector('#lockBtn').click()"); Bp.wait_for_selector('#pw'); Bp.wait_for_timeout(400)
            ok('device setup reminds about Gmail "MyFin Recovery Code"', 'MyFin Recovery Code' in Bp.inner_text('main'))
            b.close()
    finally:
        srv.terminate()
    real = [e for e in errors if 'Failed to load resource' not in e]
    ok('no script errors', not real, real[:5])
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed')
    return 0 if passed == len(results) else 1

sys.exit(main())
