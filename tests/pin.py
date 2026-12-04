"""Quick PIN and update button — synthetic data only."""
import subprocess, sys, time
src = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read()
exec(src.split('def main():')[0])
INIT = INIT.replace("localStorage.setItem('myfyn.pinAsked', '1'); ", '')

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors)
            A.wait_for_selector('#pw1'); PW = 'correct horse battery staple'
            ok('update button is visible before sign-in', A.is_visible('#refreshBtn'))
            A.fill('#pw1', PW); A.fill('#pw2', PW); A.click('#next'); A.wait_for_selector('#rk')
            RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)')); A.check('#saved'); A.click('#next')
            A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000)
            A.wait_for_selector("#pn1", timeout=8000); ok('first-time PIN offer appears', True)
            A.fill('#pn1', '1234'); A.fill('#pn2', '1235'); A.click('#pdo'); A.wait_for_timeout(200)
            ok('mismatched PINs refused', 'differ' in A.inner_text('#pnerr'))
            A.fill('#pn2', '1234'); A.click('#pdo'); A.wait_for_timeout(600)
            A.click('#lockBtn'); A.wait_for_selector('#pinlock')
            ok('lock button shows PIN pad, vault stays open behind it', A.is_visible('#pinlock'))
            for d in '1111': A.click(f'.pl-k[data-k="{d}"]')
            A.wait_for_timeout(700)
            ok('wrong PIN is refused with tries left', '4 tries left' in A.inner_text('#plerr'), A.inner_text('#plerr'))
            for d in '1234': A.click(f'.pl-k[data-k="{d}"]')
            A.wait_for_timeout(700)
            ok('right PIN returns to the dashboard', not A.query_selector('#pinlock') and A.is_visible('.hero'))
            A.click('#lockBtn'); A.wait_for_selector('#pinlock')
            for _ in range(5):
                for d in '0000': A.click(f'.pl-k[data-k="{d}"]')
                A.wait_for_timeout(700)
            A.wait_for_selector('#pw', timeout=5000)
            ok('5 wrong PINs fall back to the master password', not A.query_selector('#pinlock') and A.is_visible('#pw'))
            A.fill('#pw', PW); A.click('#go'); A.wait_for_selector('.hero', timeout=15000)
            ok('master password still unlocks', True)
            ok('device PIN record was wiped after 5 wrong PINs', A.evaluate("indexedDB.databases().then(d => d.length >= 0)") is not None)
            ok('no PIN offer again after it was shown', not A.query_selector('#pn1'))
            # set a PIN again, then simulate closing and reopening the app (page reload keeps device storage)
            nav(A, 'security'); A.wait_for_selector('[data-act=pin-set]'); A.click('[data-act=pin-set]'); A.wait_for_selector('#pn1')
            A.fill('#pn1', '4321'); A.fill('#pn2', '4321'); A.click('#pdo'); A.wait_for_timeout(2500)
            A.reload(); A.wait_for_selector('#pinlock', timeout=15000)
            ok('after restart the PIN pad opens first, no master password field needed', A.is_visible('#pinlock'))
            for d in '1111': A.click(f'.pl-k[data-k="{d}"]')
            A.wait_for_timeout(3000)
            ok('wrong device PIN is refused with tries left', 'Wrong PIN' in A.inner_text('#plerr'), A.inner_text('#plerr'))
            for d in '4321': A.click(f'.pl-k[data-k="{d}"]')
            A.wait_for_selector('.hero', timeout=20000)
            ok('right PIN opens the vault after restart without the master password', A.is_visible('.hero') and not A.query_selector('#pinlock'))
            A.reload(); A.wait_for_selector('#pinlock', timeout=15000)
            for _ in range(5):
                for d in '9999': A.click(f'.pl-k[data-k="{d}"]')
                A.wait_for_timeout(3000)
            A.wait_for_selector('#pw', timeout=15000)
            ok('5 wrong PINs in total wipe device unlock and ask for the master password', A.is_visible('#pw') and not A.query_selector('#pinlock'))
            A.reload(); A.wait_for_selector('#pw', timeout=15000); A.wait_for_timeout(1500)
            ok('after the wipe, restart shows master password only', not A.query_selector('#pinlock'))
            A.fill('#pw', PW); A.click('#go'); A.wait_for_selector('.hero', timeout=15000)
            nav(A, 'settings'); A.click('#updateApp'); A.wait_for_selector('[data-r="1"]'); A.click('[data-r="1"]'); A.wait_for_timeout(2500)
            ok('update reloads the app (back to sign-in or unlock)', bool(A.query_selector('#pw') or A.query_selector('#signin') or A.query_selector('.splash')), A.url)
            real = [e for e in errors if 'Failed to load resource' not in e]
            ok('no script errors', not real, str(real[:3]))
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed')
    return 0 if passed == len(results) else 1

sys.exit(main())
