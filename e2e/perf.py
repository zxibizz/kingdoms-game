"""Frame-time smoke of a fight in headless Chromium (software GL, so slower than a phone): pwpy e2e/perf.py
Prints the frame rate over 8 s of a busy fight. Software GL says little about a phone: this only catches a
fight that stalls or breaks (passes at 2 frames a second or more); real frame times need ?perf on a phone."""
import os, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright
env = dict(os.environ, PORT='18496', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ['PATH'])
srv = subprocess.Popen(['node', 'server/server.js'], cwd=pathlib.Path(__file__).parent.parent, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.2)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        pg.goto('http://127.0.0.1:18496/?fight&speed=2'); pg.wait_for_function("window.__k && window.__k.mode === 'battle'", timeout=240000)
        pg.evaluate("(() => { const k = window.__k; k.S.energy = [10, 10]; for (const [x, z] of [[-2.6, 2.5], [2.6, 2.5], [-1, 3], [1, 3]]) { const i = k.S.hand[0].findIndex(c => c.id !== 'starfall' && c.id !== 'catapult'); if (i >= 0) { k.S.energy[0] = 10; k.play(i, x, z); } } })()")
        gaps = pg.evaluate("""new Promise(res => { const g = []; let last = performance.now(); const t0 = last;
          function f(t) { g.push(t - last); last = t; if (t - t0 < 8000) requestAnimationFrame(f); else res(g); } requestAnimationFrame(f); })""")
        units = pg.evaluate("window.__k.S.units.length")
        b.close()
finally: srv.terminate()
gaps = sorted(gaps[5:]); med = gaps[len(gaps) // 2]; p90 = gaps[int(len(gaps) * 0.9)]
fps = len(gaps) / (sum(gaps) / 1000)
print(f'frames {len(gaps)}, {fps:.1f} fps, median gap {med:.1f} ms, p90 {p90:.1f} ms, units at the end {units} (software GL)')
sys.exit(0 if fps >= 2 else 1)
