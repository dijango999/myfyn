"""Quick open: after one master-password unlock the app opens with no password or PIN, until turned off."""
import subprocess, sys, time
src = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read(); exec(src.split('def main():')[0])
INIT = INIT.replace("localStorage.setItem('myfyn.quickOff', '1'); ", '')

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
            A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000); A.wait_for_timeout(1500)
            ok('no PIN offer while quick open is on', not A.query_selector('#pn1'))
            A.reload(); A.wait_for_selector('.hero', timeout=20000)
            ok('reopening needs no master password or PIN', A.is_visible('.hero') and not A.query_selector('#pw') and not A.query_selector('#pinlock'))
            A.click('#lockBtn'); A.wait_for_selector('#pw', timeout=8000)
            ok('the lock button still really locks', A.is_visible('#pw'))
            A.fill('#pw', PW); A.click('#go'); A.wait_for_selector('.hero', timeout=15000)
            ok('master password still works', True)
            A.evaluate("0"); 
            nav(A, 'security'); A.wait_for_selector('[data-act=quick-tog]'); A.click('[data-act=quick-tog]'); A.wait_for_timeout(1200)
            ok('turning it off is shown', 'Off' in A.inner_text('[data-act=quick-tog]'), A.inner_text('[data-act=quick-tog]'))
            A.reload(); A.wait_for_selector('#pw', timeout=20000); A.wait_for_timeout(1200)
            ok('with it off, the master password is asked again', A.is_visible('#pw'))
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
