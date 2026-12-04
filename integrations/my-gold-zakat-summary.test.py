import subprocess, sys, time, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8791', '-d', '/home/claude/dijango999/my-gold'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
res = []
def ok(n, c, e=''): res.append(c); print('PASS' if c else 'FAIL', n, e if not c else '')
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = b.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('**/*', lambda r: r.continue_() if 'localhost' in r.request.url else r.abort())
        pg.goto('http://localhost:8791/'); pg.wait_for_selector('[data-a=demo]', timeout=15000); pg.click('[data-a=demo]'); pg.wait_for_timeout(2500)
        pg.evaluate("S.rates = {usd: 2650, aed: 2650*3.6725, inr: 2650*85, at: Date.now(), src:'test'}; render()")
        pg.evaluate("S.data.settings.zakatCombine = true; S.data.items.forEach(i => { if (i.type !== 'jewellery') i.weight = (+i.weight || 0) * 3 }); render()")
        s = pg.evaluate("buildZakatSummary()")
        ok('combined family is above nisab (non-zero)', s and s['amounts']['AED'] > 0, str(s))
        ok('summary built', s and s['kind'] == 'zakat-summary' and 'AED' in s['amounts'] and 'INR' in s['amounts'], str(s))
        due = pg.evaluate("zakatDueTotal()"); ok('AED amount equals the app\'s own zakat total', abs(s['amounts']['AED'] - round(due, 2)) < 0.01, f"{s['amounts']} {due}")
        ok('no items, weights or photos leak into the file', set(s.keys()) <= {'app','kind','version','zakatDate','hijri','amounts','grams','combined','updated'}, str(s.keys()))
        ok('zakat date is a date', len(s['zakatDate']) == 10)
        # publisher with a stubbed Graph
        pg.evaluate("window.__puts = []; g = async (path, o) => { window.__puts.push({path, body: o && o.body}); return { json: async () => ({}) }; }; S.demo = false; tokens = {access:'x', exp: Date.now()+1e6}; LOC = {driveId:'d', id:'i', path:'p'}; localStorage.removeItem('mg.zpub')")
        pg.evaluate("publishZakat()"); pg.wait_for_timeout(300)
        puts = pg.evaluate("window.__puts"); ok('published once to zakat-summary.json', len(puts) == 1 and 'zakat-summary.json' in puts[0]['path'] and ':/content' in puts[0]['path'], str(puts)[:200])
        pg.evaluate("publishZakat()"); pg.wait_for_timeout(200); ok('unchanged amount is not re-published', pg.evaluate("window.__puts.length") == 1)
        pg.evaluate("S.rates = {usd: 5300, aed: 5300*3.6725, inr: 5300*85, at: Date.now(), src:'test'}"); pg.evaluate("publishZakat()"); pg.wait_for_timeout(300)
        ok('a changed amount is published again', pg.evaluate("window.__puts.length") == 2)
        pg.evaluate("S.demo = true; localStorage.removeItem('mg.zpub')"); pg.evaluate("publishZakat()"); pg.wait_for_timeout(200)
        ok('demo mode never publishes', pg.evaluate("window.__puts.length") == 2)
        ok('no script errors', not errs, errs[:2])
        b.close()
finally: srv.terminate()
print(sum(res), '/', len(res)); sys.exit(0 if all(res) else 1)
