"""Saved sign-in: opens without a Microsoft redirect; falls back when the saved token is rejected."""
import subprocess, sys, time
src = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'run.py')).read(); exec(src.split('def main():')[0])

def page(b, rt, ok_token, nav):
    ctx = b.new_context(viewport={'width': 390, 'height': 844})
    ctx.add_init_script("try{localStorage.setItem('myfyn.clientId','11111111-2222-3333-4444-555555555555');localStorage.setItem('myfyn.pinAsked','1');sessionStorage.setItem('myfyn.intro','1');" + (f"localStorage.setItem('myfyn.rt','{rt}');" if rt else '') + "}catch{}")
    ctx.route('https://graph.microsoft.com/**', graph); ctx.route('https://dl.files.1drv.com/**', download)
    calls = []
    def token(route):
        calls.append(route.request.post_data or '')
        if ok_token: route.fulfill(json={'access_token': 'at', 'refresh_token': 'r2', 'expires_in': 3600, 'id_token': ''})
        else: route.fulfill(status=400, json={'error': 'invalid_grant', 'error_description': 'expired'})
    ctx.route('https://login.microsoftonline.com/**/token', token)
    ctx.route('https://login.microsoftonline.com/**/authorize*', lambda r: (nav.append(r.request.url), r.abort()))
    pg = ctx.new_page(); pg.goto(f'http://localhost:{PORT}/'); return ctx, pg, calls

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            nav = []
            ctx, pg, calls = page(b, 'r1', True, nav); pg.wait_for_timeout(2500)
            ok('saved token signs in without leaving the page', not nav and any('refresh_token=r1' in c for c in calls), (nav, calls))
            ok('lands on the vault screen, not Microsoft', pg.query_selector('#pw1') is not None or pg.query_selector('#pw') is not None, pg.inner_text('body')[:120])
            ok('rotated refresh token is saved', pg.evaluate("localStorage.getItem('myfyn.rt')") == 'r2')
            nav2 = []
            ctx2, pg2, calls2 = page(b, 'dead', False, nav2); pg2.wait_for_timeout(2500)
            ok('rejected token is dropped and normal sign-in is offered', pg2.evaluate("localStorage.getItem('myfyn.rt')") is None)
            nav3 = []
            ctx3, pg3, calls3 = page(b, None, True, nav3); pg3.wait_for_timeout(1500)
            ok('no saved token: no token call', not calls3)
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed')
    return 0 if passed == len(results) else 1
sys.exit(main())
