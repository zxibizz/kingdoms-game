"""Renders the card pictures (public/assets/cards/<id>.png) from the game itself: pwpy tools/portraits.py
Run after changing a unit's look (model, weapon, scale, attack pose). Needs Chromium via Playwright."""
import base64, os, pathlib, subprocess, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; OUT = ROOT / 'public/assets/cards'; OUT.mkdir(parents=True, exist_ok=True)
env = dict(os.environ, PORT='18502', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ['PATH'])
srv = subprocess.Popen(['node', 'server/server.js'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.2)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        pg.goto('http://127.0.0.1:18502/?portraits'); pg.wait_for_function('window.__portraits', timeout=300000)
        for k, v in pg.evaluate('window.__portraits').items():
            if v: (OUT / f'{k}.png').write_bytes(base64.b64decode(v.split(',')[1])); print(k, (OUT / f'{k}.png').stat().st_size)
        b.close()
finally: srv.terminate()
