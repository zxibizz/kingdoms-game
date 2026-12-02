"""Browser check of the rewards: a new card, an upgrade up to the evolution choice, a seal, «back», the card sheet,
and a run saved by 0.2.0.   pwpy e2e/rewards.py   Screenshots: ~/tmp/e2e/kingdoms/r-*.png"""
import json, os, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright
OUT = pathlib.Path.home() / 'tmp/e2e/kingdoms'; OUT.mkdir(parents=True, exist_ok=True)
srv = subprocess.Popen(['node', 'server/server.js'], cwd=pathlib.Path(__file__).parent.parent, env = dict(os.environ, PORT='18492', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ['PATH']), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2); url = 'http://127.0.0.1:18492/'
errs, fails = [], []
def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
OLD_RUN = {'v': 1, 'seed': 5, 'stage': 1, 'node': 0, 'deck': [{'id': i, 'lvl': 3 if i == 'archer' else 1} for i in ['knight', 'archer', 'brute', 'cloudmage', 'gang', 'battlemage', 'catapult', 'starfall']], 'relics': ['freeFirst'], 'skipped': [], 'bossBonus': False,
           'reward': [{'type': 'card', 'id': 'shield'}, {'type': 'upgrade', 'index': 3}, {'type': 'relic', 'id': 'towerEnergy'}], 'over': False, 'won': False, 'fights': 3, 'stake': 0, 'unlockedNow': ['shield']}
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        pg.on('pageerror', lambda e: errs.append(str(e)[:300])); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text[:200]))
        ev = pg.evaluate; shot = lambda n: pg.screenshot(path=str(OUT / f'r-{n}.png'))
        pg.goto(url + '?fight&speed=6&lang=en'); pg.wait_for_function("window.__k && window.__k.mode === 'battle'", timeout=240000)
        ev("window.__k.end(true)"); pg.wait_for_selector('#endBtn:not([hidden])', timeout=20000); pg.click('#endBtn'); pg.wait_for_timeout(400)
        check(ev("window.__k.mode") == 'reward', 'a won fight leads to the reward')
        kinds = ev("window.__k.run.reward.map(o => o.type)"); check(len(set(kinds)) == 3 and kinds[0] == 'card' and kinds[1] == 'upgrade', f'three different kinds: {kinds}')
        # 1. a new card
        ev("window.__k.run.deck[0].lvl = 2, window.__k.run.deck[0].seal = 'echo', window.__k.reward([{ type: 'card', id: 'lich' }, { type: 'upgrade' }, { type: 'seal', id: 'twin' }])"); pg.wait_for_timeout(300); shot('1-offer')
        pg.click('[data-o="0"]'); pg.click('#btnTake'); pg.wait_for_timeout(300); pg.click('[data-r="0"]'); pg.wait_for_timeout(200); shot('2-replace')
        check('level 2' in pg.inner_text('#deck .hint') and 'seal' in pg.inner_text('#deck .hint').lower(), 'the replace screen says what is kept and lost')
        pg.click('#btnReplace'); pg.wait_for_timeout(400)
        check(ev("JSON.stringify(window.__k.run.deck[0])") == '{"id":"lich","lvl":2}' and ev("window.__k.mode") == 'map', 'the new card took the place at level 2')
        # 2. «back» takes nothing
        ev("window.__k.run.deck[1].lvl = 2, window.__k.reward([{ type: 'card', id: 'sieger' }, { type: 'upgrade' }, { type: 'seal', id: 'twin' }])"); node = ev("window.__k.run.node")
        pg.click('[data-o="1"]'); pg.click('#btnTake'); pg.wait_for_timeout(300); pg.click('#btnBack'); pg.wait_for_timeout(300)
        check(ev("window.__k.mode") == 'reward' and ev("window.__k.run.node") == node, '«back» returns to the three options')
        # 3. an upgrade to level 3 opens the evolution choice
        pg.click('[data-o="1"]'); pg.click('#btnTake'); pg.wait_for_timeout(300); shot('3-pick-upgrade'); pg.click('[data-r="1"]'); pg.click('#btnReplace'); pg.wait_for_timeout(300); shot('4-evolution')
        check(pg.locator('[data-e]').count() == 2, 'two evolutions are offered'); pg.click('[data-e="b"]'); pg.wait_for_timeout(200); shot('5-evolution-picked'); pg.click('#btnEvo'); pg.wait_for_timeout(400)
        check(ev("JSON.stringify(window.__k.run.deck[1])") == '{"id":"archer","lvl":3,"evo":"b"}', 'the card is level 3 with evolution b')
        # 4. a seal: only cards it fits
        ev("window.__k.reward([{ type: 'card', id: 'sieger' }, { type: 'upgrade' }, { type: 'seal', id: 'twin' }])"); pg.click('[data-o="2"]'); pg.click('#btnTake'); pg.wait_for_timeout(300); shot('6-pick-seal')
        off = pg.locator('.deckGrid .kc.off').count(); check(off == 2, f'Pair cannot go on the catapult and the spell ({off} cards greyed)')
        pg.click('.deckGrid .kc.off >> nth=0'); check(ev("document.querySelector('#btnReplace').disabled"), 'a greyed card cannot be picked')
        pg.click('[data-r="2"]'); pg.click('#btnReplace'); pg.wait_for_timeout(400); check(ev("window.__k.run.deck[2].seal") == 'twin', 'the seal is on the chosen card')
        # 5. the card sheet on the map, and the sealed card's cost in the hand
        shot('7-map'); pg.click('.deckStrip [data-d="1"]'); pg.wait_for_timeout(300); shot('8-sheet'); check(pg.locator('#sheet .evoRow.on').count() == 1, 'the sheet marks the taken evolution'); pg.click('#btnSheet'); check(ev("document.querySelector('#sheet').hidden"), 'the sheet closes')
        pg.click('#btnFight'); pg.wait_for_timeout(1500); shot('9-fight'); check(ev("window.__k.cost(window.__k.run.deck[2])") == 7, 'Pair: the brute costs 7')
        ev("window.__k.end(false)"); pg.wait_for_timeout(1500)
        # 6. a run saved by 0.2.0
        pg.evaluate("(run) => { localStorage.setItem('kingdoms.run', JSON.stringify({ f: 1, v: run })); }", OLD_RUN)
        pg.goto(url + '?lang=en'); pg.wait_for_function("window.__k && window.__k.mode === 'home'", timeout=240000); pg.click('#btnCont'); pg.wait_for_timeout(500); shot('10-old-save')
        check(ev("window.__k.mode") == 'reward' and ev("window.__k.run.deck[1].evo") == 'a' and ev("window.__k.run.reward.every(o => !('index' in o))"), 'a 0.2.0 run continues: evolution a, a fresh offer')
        pg.click('[data-o="1"]'); pg.click('#btnTake'); pg.wait_for_timeout(300); check(pg.locator('.deckGrid .kc.off').count() == 1, 'its level-3 card cannot be upgraded further')
        b.close()
finally: srv.terminate()
print('errors:', errs[:8])
if errs: fails.append('page errors')
print('FAILED: ' + '; '.join(fails) if fails else 'passed')
sys.exit(1 if fails else 0)
