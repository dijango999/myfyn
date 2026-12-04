"""Phase 5: connected services (live status, disconnect), calendar reminders (.ics), security & cost check. Synthetic data only."""
import os, subprocess, sys, time, datetime
_d = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(_d, 'run.py')).read().split('def main():')[0])
_p2 = open(os.path.join(_d, 'phase2.py')).read(); exec('def sel' + _p2.split('def sel', 1)[1].split('def main():')[0])

def create_vault(A, PW='correct horse battery staple'):
    A.wait_for_selector('#pw1'); A.fill('#pw1', PW); A.fill('#pw2', PW); A.click('#next'); A.wait_for_selector('#rk')
    RK = '-'.join(A.eval_on_selector_all('#rk span', 'e => e.map(x => x.textContent)')); A.check('#saved'); A.click('#next')
    A.fill('#last', RK[-4:]); A.click('#create'); A.wait_for_selector('.hero', timeout=15000); A.wait_for_timeout(800)
    return RK

def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8); errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx, A = new_page(b, 'A', errors)
            create_vault(A)
            A.click('[data-go=acct-edit]'); fill_acct(A, type='card', name='FAB Card', inst='FAB', open='1200', due='15')
            due = (datetime.date.today() + datetime.timedelta(days=10)).isoformat()
            # Seed a monthly bill, a yearly renewal and a Zakat record straight into the vault (same module instance as the app).
            A.evaluate("""async (due) => { const V = await import('/js/store.js');
              await V.mutate('life', (r) => { r.b1 = { kind: 'bill', provider: 'DEWA', nick: 'DEWA, villa', cat: 'electricity', amount: 84230, cur: 'AED', cycle: 1, due, status: 'active', country: 'AE' };
                r.b2 = { kind: 'bill', provider: 'AXA', nick: 'Car insurance', cat: 'insurance', amount: 250000, cur: 'AED', cycle: 12, due: '2027-03-01', status: 'active', country: 'AE' };
                r.b3 = { kind: 'bill', provider: 'Old', nick: 'Cancelled gym', cat: 'subscription', amount: 100, cur: 'AED', cycle: 1, due, status: 'cancelled' };
                r.z1 = { kind: 'zakat', date: '2026-03-20', hijri: '1 Shawwal 1447', total: 0 }; }); }""", due)

            # ---------- calendar
            nav(A, 'calendar'); A.wait_for_selector('#cgo')
            t = A.inner_text('main')
            ok('calendar screen explains it works when MyFin is closed', 'closed' in t and 'Calendar' in t, t[:200])
            with A.expect_download() as dl: A.click('#cgo')
            ok('a .ics file is downloaded', dl.value.suggested_filename == 'myfin-reminders.ics')
            ics = A.evaluate('window.__lastICS')
            ok('bill is in the calendar as a monthly event', 'SUMMARY:DEWA\\, villa due' in ics and 'RRULE:FREQ=MONTHLY' in ics, ics[:600])
            ok('yearly renewal repeats yearly', 'RRULE:FREQ=YEARLY' in ics and 'DTSTART;VALUE=DATE:20270301' in ics)
            ok('card payment due is included', 'FAB Card payment due' in ics)
            ok('next Zakat year is included', 'Zakat year complete' in ics and 'DTSTART;VALUE=DATE:20270309' in ics, [l for l in ics.split('\r\n') if 'DTSTART' in l])
            ok('cancelled bill is left out', 'Cancelled gym' not in ics)
            ok('default reminders: 1 day and 1 week before', 'TRIGGER:-PT15H' in ics and 'TRIGGER:-P6DT15H' in ics)
            ok('amounts are left out by default', '842.30' not in ics and 'AED' not in ics)
            A.select_option('#cdays', '3'); A.check('#camt')
            with A.expect_download(): A.click('#cgo')
            ics2 = A.evaluate('window.__lastICS')
            ok('amounts included when asked', '842.30' in ics2, [l for l in ics2.split('\r\n') if l.startswith('SUMMARY')][:3])
            ok('chosen reminder used', 'TRIGGER:-P2DT15H' in ics2 and 'TRIGGER:-PT15H' not in ics2)
            ok('choices are remembered', A.evaluate("localStorage.getItem('myfyn.cal.days')") == '3' and A.evaluate("localStorage.getItem('myfyn.cal.amounts')") == '1')
            ok('export is logged', any('calendar' in x for x in A.evaluate("import('/js/store.js').then(V => V.securityLog().map(e => e.type))")))

            # ---------- connected services
            A.evaluate("localStorage.setItem('myfyn.gold', '1')")
            nav(A, 'services'); A.wait_for_selector('[data-off=gold]')
            t = A.inner_text('main')
            ok('OneDrive shown as connected with the account', 'connected' in t and 'test@example.com' in t, t[:300])
            ok('My Gold shown as connected (read-only)', 'connected (read-only)' in t)
            ok('Gmail shown as not set up', 'not set up' in t)
            ok('family companion shown as not set up', 'Family companion' in t)
            ok('unavailable connectors are not listed', 'not possible' not in t and 'Not connected' not in t)
            A.click('[data-off=gold]'); A.wait_for_selector('.sheet [data-r="1"]'); A.click('.sheet [data-r="1"]'); A.wait_for_timeout(900)
            ok('disconnect removes the permission flag on this device', A.evaluate("localStorage.getItem('myfyn.gold')") is None and A.locator('[data-off=gold]').count() == 0)

            # ---------- security & cost check
            A.click('main >> text=Security & cost check'); A.wait_for_selector('.hero'); A.wait_for_timeout(300)
            t = A.inner_text('main')
            ok('the check says MyFin opens with the Microsoft sign-in and to keep two-step verification on', 'Microsoft sign-in alone' in t and 'two-step' in t, t[:500])
            ok('recovery key counts as checked (just created)', 'Recovery key checked' in t)
            ok('backups current', 'Backups are current' in t)
            ok('no Face ID or PIN nagging', 'Face ID / Touch ID not set up' not in t and 'PIN is on' not in t and 'Master password needed' not in t, t[:600])
            ok('all documents open', 'All data opens' in t)
            ok('storage used is shown', 'used by MyFin' in t and ('KB' in t or 'MB' in t))
            ok('total monthly cost is zero', 'AED 0' in t)
            # Quick open on → flagged
            A.evaluate("localStorage.removeItem('myfyn.quickOff')"); A.click('[data-back]'); A.wait_for_timeout(300); A.click('main >> text=Security & cost check'); A.wait_for_selector('.hero'); A.wait_for_timeout(300)
            ok('quick open is no longer flagged', 'Quick open is on' not in A.inner_text('main'))
            A.set_viewport_size({'width': 1440, 'height': 900}); A.wait_for_timeout(300); A.screenshot(path='/tmp/p5_health.png', full_page=True)
            real = [e for e in errors if 'Failed to load resource' not in e]; ok('no script errors', not real, real[:3])
            b.close()
    finally:
        srv.terminate()
    passed = sum(1 for _, r in results if r); print(f'\n{passed}/{len(results)} passed'); return 0 if passed == len(results) else 1
sys.exit(main())
