"""Phase 6: recovery. What happens when OneDrive files are damaged or missing, saves fail half-way, the keyring is
altered, and backups pile up. (run.py already covers: wrong password, recovery-key reset, two-device merge,
tampered backup, offline flag.) Synthetic data only."""
import os, subprocess, sys, time, json, urllib.parse
_d = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(_d, 'run.py')).read().split('def main():')[0])
_p2 = open(os.path.join(_d, 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])
exec('def create_vault' + open(os.path.join(_d, 'phase5.py')).read().split('def create_vault', 1)[1].split('def main():')[0])

FAIL_PUT = [0]   # number of upcoming PUTs to fail with 500
def flaky_graph(route):
    if route.request.method == 'PUT' and FAIL_PUT[0] > 0:
        FAIL_PUT[0] -= 1; return route.fulfill(status=500, json={'error': {'code': 'generalException', 'message': 'Server error'}})
    return graph(route)

PW = 'correct horse battery staple'
def relock(A):
    A.click('#lockBtn'); A.wait_for_selector('#pw'); A.fill('#pw', PW); A.click('#go'); A.wait_for_selector('.hero', timeout=20000); A.wait_for_timeout(500)
def V(A, js): return A.evaluate(f"import('/js/store.js').then(V => {js})")

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors); ctx.route('https://graph.microsoft.com/**', flaky_graph)
            RK = create_vault(A)
            before = set(FILES)
            A.click('[data-go=acct-edit]'); fill_acct(A, type='bank', name='ENBD Salary', open='10000')
            acc_file = [k for k in set(FILES) - before if k.startswith('db/') and k != 'db/manifest.bin'][0]
            good = FILES[acc_file]['body']
            bk = V(A, "V.backupNow('manual')").split('/')[1]

            # ---------- 1. a damaged document
            env = json.loads(good); env['ct'] = env['ct'][:-8] + ('A' * 8 if not env['ct'].endswith('A' * 8) else 'B' * 8)
            FILES[acc_file]['body'] = json.dumps(env)
            relock(A)
            t = A.inner_text('main')
            ok('a damaged file does not block unlocking', A.is_visible('.hero'))
            ok('home says which data could not be opened, and that nothing was overwritten', "couldn't be opened" in t and 'accounts' in t and 'Nothing was overwritten' in t, t[:300])
            err = A.evaluate("import('/js/store.js').then(V => V.mutate('accounts', r => { r.x = { name: 'x' }; })).then(() => '', e => e.message)")
            ok('changing damaged data is refused (so the damage is never saved over)', 'damaged' in err, err)
            ok('the damaged file is left untouched in OneDrive', FILES[acc_file]['body'] == json.dumps(env))
            nav(A, 'health'); A.wait_for_selector('.hero')
            ok('security check flags it', 'Some data could not be opened' in A.inner_text('main'))
            V(A, f"V.restoreBackup('{bk}')"); A.wait_for_timeout(500)
            relock(A)
            ok('restoring the backup brings the account back', 'ENBD Salary' in json.dumps(V(A, "V.records('accounts')")) and not V(A, 'V.damaged()'))

            # ---------- 2. a document file deleted from OneDrive
            del FILES[acc_file]
            relock(A)
            ok('a missing file is reported as damaged, not as empty', V(A, 'V.damaged()') == ['accounts'])
            V(A, f"V.restoreBackup('{bk}')"); relock(A)
            ok('restore recreates the missing file', acc_file in FILES and 'ENBD Salary' in json.dumps(V(A, "V.records('accounts')")))

            # ---------- 3. a save that fails half-way
            FAIL_PUT[0] = 1
            e1 = V(A, "V.setSetting('primaryCurrency', 'INR').then(() => '', e => e.message)")
            ok('a failed save is reported', e1 != '' and 'error' in A.get_attribute('#status', 'class'), e1)
            ok('the change is still pending, not lost', V(A, 'V.hasUnsaved()') is True)
            V(A, "V.setSetting('secondaryCurrency', 'USD')")
            ok('the next save sends both changes', V(A, 'V.hasUnsaved()') is False)
            relock(A)
            s = V(A, 'V.settings()')
            ok('both changes are in OneDrive after unlocking again', s['primaryCurrency'] == 'INR' and s['secondaryCurrency'] == 'USD', s)
            # 503s are retried automatically
            calls0 = len(CALLS); FAIL_PUT[0] = 0
            BUSY = [2]
            def busy(route):
                if route.request.method == 'PUT' and BUSY[0] > 0: BUSY[0] -= 1; return route.fulfill(status=503, headers={'Retry-After': '0'}, json={'error': {'message': 'busy'}})
                return flaky_graph(route)
            ctx.unroute('https://graph.microsoft.com/**'); ctx.route('https://graph.microsoft.com/**', busy)
            e2 = V(A, "V.setSetting('theme', 'dark').then(() => '', e => e.message)")
            ok('a busy OneDrive (503) is retried until it accepts', e2 == '' and V(A, "V.settings().theme") == 'dark', e2)
            ctx.unroute('https://graph.microsoft.com/**'); ctx.route('https://graph.microsoft.com/**', flaky_graph)

            # ---------- 4. keyring altered: password unlock fails safely, the recovery key still opens the vault
            kr = json.loads(FILES['keyring.json']['body']);
            kr['wraps']['password']['ct'] = 'A' + kr['wraps']['password']['ct'][1:] if kr['wraps']['password']['ct'][0] != 'A' else 'B' + kr['wraps']['password']['ct'][1:]
            FILES['keyring.json']['body'] = json.dumps(kr)
            A.click('#lockBtn'); A.wait_for_selector('#pw'); A.reload(); A.wait_for_selector('#pw', timeout=20000)
            A.fill('#pw', PW); A.click('#go'); A.wait_for_timeout(2500)
            ok('an altered password lock is refused, not crashed', 'Wrong master password' in A.inner_text('#err') and not A.is_visible('.hero'))
            A.click('#rec'); A.wait_for_selector('#np1'); A.fill('#rk', RK); NEW = 'a brand new password 2026'; A.fill('#np1', NEW); A.fill('#np2', NEW); A.click('#go'); A.wait_for_selector('.hero', timeout=20000)
            ok('the recovery key still opens the vault and sets a new password', A.is_visible('.hero') and 'ENBD Salary' in json.dumps(V(A, "V.records('accounts')")))
            A.click('#lockBtn'); A.wait_for_selector('#pw'); A.fill('#pw', NEW); A.click('#go'); A.wait_for_selector('.hero', timeout=20000)
            ok('the repaired password lock works', A.is_visible('.hero'))

            # ---------- 5. backups are capped at 30
            for _ in range(33): V(A, "V.backupNow('manual')")
            n = len([k for k in FILES if k.startswith('backups/')])
            ok('only the newest 30 backups are kept', n == 30, n)
            ok('the newest backup still passes its check', V(A, "V.listBackups().then(l => V.inspectBackup(l[0].name)).then(s => !!s.sha256)") is True)
            real = [e for e in errors if 'Failed to load resource' not in e and '500' not in e and '503' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
