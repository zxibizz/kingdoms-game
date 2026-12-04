"""Browser check of the march: home → March → map → a fight on every map (cards played through the page like the
smart bot would: units at the front of the quietest road, spells on the tower the army fights) → result.
pwpy e2e/march.py [url] [maps]   Screenshots: ~/tmp/e2e/kingdoms-march/"""
import os, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright
OUT = pathlib.Path.home() / 'tmp/e2e/kingdoms-march'; OUT.mkdir(parents=True, exist_ok=True)
url = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith('http') else None
maps = int(sys.argv[-1]) if sys.argv[-1].isdigit() else 2
srv = None
if not url:
    env = dict(os.environ, PORT='18492', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ['PATH'])
    srv = subprocess.Popen(['node', 'server/server.js'], cwd=pathlib.Path(__file__).parent.parent, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.2); url = 'http://127.0.0.1:18492/'
PLAY = """(() => { const k = window.__k; if (k.mode !== 'battle' || k.S.over) return 'over'; const S = k.S;
  const i = S.hand[0].findIndex(c => S.energy[0] >= k.cost(c)); if (i < 0) return 'wait';
  const id = S.hand[0][i].id, kind = k.cards[id].kind, foes = S.towers.filter(t => t.hp > 0);
  if (kind === 'spell') { const t = foes.sort((a, b) => Math.hypot(a.x, a.z - 8) - Math.hypot(b.x, b.z - 8))[0]; k.play(i, t.x, t.z); return 'spell'; }
  const r = S.march.roads[S.t % 30 < 15 ? 0 : S.march.roads.length - 1];
  for (let s = r.len; s >= 0; s -= 0.3) { let j = 1; while (j < r.pts.length - 1 && r.cum[j] < s) j++; const f = (s - r.cum[j - 1]) / (r.cum[j] - r.cum[j - 1]), x = r.pts[j - 1][0] + (r.pts[j][0] - r.pts[j - 1][0]) * f, z = r.pts[j - 1][1] + (r.pts[j][1] - r.pts[j - 1][1]) * f; if (k.play(i, x, z)) return 'unit'; }
  return 'none'; })()"""
errs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text[:200]))
        pg.goto(url + '?speed=4&lang=ru'); pg.wait_for_function("window.__k && window.__k.mode === 'home'", timeout=240000)
        pg.wait_for_timeout(1200); pg.screenshot(path=str(OUT / '0-home.png'))
        pg.click('#btnMarch'); pg.wait_for_timeout(1000); pg.screenshot(path=str(OUT / '1-map.png'), full_page=True)
        for m in range(maps):
            name = pg.evaluate("window.__k.run.mode + ':' + window.__k.run.stage + '-' + window.__k.run.node")
            pg.click('#btnFight'); pg.wait_for_timeout(1500); pg.screenshot(path=str(OUT / f'{m+2}a-start.png'))
            card = pg.locator('#handRow .kc').nth(0).bounding_box()
            pg.mouse.move(card['x'] + 30, card['y'] + 40); pg.mouse.down(); pg.mouse.move(200, 430, steps=8); pg.wait_for_timeout(300)
            pg.screenshot(path=str(OUT / f'{m+2}b-ghost.png')); pg.mouse.up(); pg.wait_for_timeout(300)
            shot = False
            for k in range(400):
                st = pg.evaluate(PLAY)
                if not shot and pg.evaluate("window.__k.S.t") > 45: pg.screenshot(path=str(OUT / f'{m+2}c-mid.png')); shot = True
                if st == 'over': break
                pg.wait_for_timeout(200)
            pg.wait_for_timeout(1200); pg.screenshot(path=str(OUT / f'{m+2}d-end.png'))
            res = pg.evaluate("[window.__k.S.winner, Math.round(window.__k.S.t), window.__k.S.flags[0]]"); print(name, 'winner/t/broken', res)
            pg.click('#endBtn'); pg.wait_for_timeout(800)
            mode = pg.evaluate("window.__k.mode")
            if mode != 'reward': print('mode after:', mode); break
            pg.click('[data-o="1"]'); pg.click('#btnTake'); pg.wait_for_timeout(400)
            pg.click('.deckGrid .kc:not(.off)'); pg.click('#btnReplace'); pg.wait_for_timeout(900)
            if pg.locator('[data-e]').count(): pg.click('[data-e="a"]'); pg.click('#btnEvo'); pg.wait_for_timeout(500)
            pg.screenshot(path=str(OUT / f'{m+2}e-map.png'), full_page=True)
        b.close()
finally:
    if srv: srv.terminate()
print('errors:', errs[:10])
