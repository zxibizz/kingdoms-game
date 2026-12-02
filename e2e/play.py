"""Browser check of a whole loop: home → map → fight (cards played through the page) → reward → map.
pwpy e2e/play.py [url]   (default: starts the game's server on :18491). Screenshots: ~/tmp/e2e/kingdoms/"""
import os, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright
OUT = pathlib.Path.home() / 'tmp/e2e/kingdoms'; OUT.mkdir(parents=True, exist_ok=True)
url = sys.argv[1] if len(sys.argv) > 1 else None
srv = None
if not url:
    env = dict(os.environ, PORT='18491', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ['PATH'])
    srv = subprocess.Popen(['node', 'server/server.js'], cwd=pathlib.Path(__file__).parent.parent, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.2); url = 'http://127.0.0.1:18491/'
errs = []; played = 0; mode = after = None
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text[:200]))
        pg.goto(url + '?speed=6'); pg.wait_for_function("window.__k && window.__k.mode === 'home'", timeout=240000)
        pg.wait_for_timeout(1500); pg.screenshot(path=str(OUT / '1-home.png'))
        pg.click('#btnNew'); pg.wait_for_timeout(1200); pg.screenshot(path=str(OUT / '2-map.png'))
        pg.click('#btnFight'); pg.wait_for_timeout(1500); pg.screenshot(path=str(OUT / '3-fight-start.png'))
        # drag the first affordable card onto the field like a finger
        card = pg.locator('#handRow .kc').nth(1).bounding_box()
        pg.mouse.move(card['x'] + 30, card['y'] + 40); pg.mouse.down(); pg.mouse.move(250, 520, steps=8); pg.wait_for_timeout(300)
        pg.screenshot(path=str(OUT / '4-drag-ghost.png')); pg.mouse.up(); pg.wait_for_timeout(500)
        played = pg.evaluate("window.__k.S.log.filter(l => l.team === 0).length")
        print('played by drag:', played)
        # then keep playing through the page's hook until the fight ends
        for k in range(200):
            st = pg.evaluate("(() => { const k = window.__k; if (k.mode !== 'battle' || k.S.over) return 'over'; const S = k.S; const i = S.hand[0].findIndex(c => S.energy[0] >= k.cost(c)); if (i >= 0) { const id = S.hand[0][i].id; if (k.cards[id].kind === 'spell') k.play(i, 2.6, id === 'blessing' ? 3 : -5.5); else k.play(i, (Math.random() < .5 ? -2.6 : 2.6), 2.2); } return 'ok'; })()")
            if k == 25: pg.screenshot(path=str(OUT / '5-fight-mid.png'))
            if st == 'over': break
            pg.wait_for_timeout(250)
        pg.wait_for_timeout(1500); pg.screenshot(path=str(OUT / '6-fight-end.png'))
        res = pg.evaluate("[window.__k.S.winner, window.__k.S.over, Math.round(window.__k.S.t), window.__k.mode]"); print('winner/over/t/mode', res)
        pg.click('#endBtn'); pg.wait_for_timeout(800); pg.screenshot(path=str(OUT / '7-after.png'))
        mode = pg.evaluate("window.__k.mode"); print('mode after fight:', mode)
        if mode == 'reward':   # the upgrade: pick it, pick the first card it fits, take
            pg.click('[data-o="1"]'); pg.click('#btnTake'); pg.wait_for_timeout(500); pg.screenshot(path=str(OUT / '8-pick.png'))
            pg.click('.deckGrid .kc:not(.off)'); pg.click('#btnReplace'); pg.wait_for_timeout(800); pg.screenshot(path=str(OUT / '9-map2.png'))
            after = pg.evaluate("window.__k.mode"); print('mode:', after, 'node:', pg.evaluate("window.__k.run.node"), 'levels:', pg.evaluate("window.__k.run.deck.map(c => c.lvl).join('')"))
        b.close()
finally:
    if srv: srv.terminate()
print('errors:', errs[:8])
fails = []
if played < 1: fails.append('no card was placed by dragging')
if mode not in ('reward', 'end'): fails.append(f'after the fight: {mode}')
if mode == 'reward' and after != 'map': fails.append(f'after the reward: {after}')
if errs: fails.append('page errors')
print('FAILED: ' + '; '.join(fails) if fails else 'passed')
sys.exit(1 if fails else 0)
