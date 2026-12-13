"""Speed probe on scripted boards: peak draw calls, frame and JS time, shader programs before/after, load time.
pwpy e2e/probe.py [A|B] [url]   A: 14 units a side of the first cards + 2 buildings + spells (comparable with 0.2.0);
B: the worst case — every card with both evolutions in turn, seals, pairs, summoners up to the token cap. Software GL here: compare numbers, do not read them
as a phone's. The board is spawned through the page's own modules (core.spawn), topped up every 3 s for 24 s while fewer than 30 units stand."""
import json, os, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright
board = sys.argv[1] if len(sys.argv) > 1 else 'A'
url = sys.argv[2] if len(sys.argv) > 2 else None
srv = None
if not url:
    env = dict(os.environ, PORT='18493', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ['PATH'])
    srv = subprocess.Popen(['node', 'server/server.js'], cwd=pathlib.Path(__file__).parent.parent, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.2); url = 'http://127.0.0.1:18493/'
WAVE = """async ([board, wave]) => {
  const core = await import(new URL('core.js', location.href).href), k = window.__k, S = k.S;
  const A = ['knight', 'archer', 'brute', 'cloudmage', 'gang', 'battlemage', 'knight', 'archer', 'gang', 'battlemage', 'cloudmage', 'brute'];
  const B = Object.keys(core.CARDS).filter(id => core.CARDS[id].kind === 'unit' && !core.CARDS[id].token);
  const ids = board === 'A' ? A : B;
  if (S.units.filter(u => !u.token).length >= 30) return S.units.length;   // keep the board full, not growing (summoned units come on top, up to their cap)
  if (board === 'B') for (const team of [0, 1]) for (let i = 0; i < 3; i++) core.spawn(S, team, { id: 'lich', lvl: 3, evo: 'a' }, 0, -3 + i * 3, (team ? -1 : 1) * 6.5).forEach(u => { u.sumT = 0.3; });
  for (const team of [0, 1]) {
    const sz = team === 0 ? 1 : -1;
    ids.forEach((id, i) => { const c = board === 'A' ? { id, lvl: 1 } : { id, lvl: 3, evo: (i + wave) % 2 ? 'a' : 'b', seal: ['blast', 'rime', 'leech', 'armor', 'twin'][i % 5] }; core.spawn(S, team, board === 'A' ? id : c, board === 'A' ? 1 : undefined, -3.6 + (i % 6) * 1.44, sz * (1.4 + Math.floor(i / 6) * 1.2)); });
    for (const [id, x] of board === 'A' ? [['catapult', -1.5], ['watchtower', 1.5]] : [['catapult', -2], ['watchtower', 0], ['barracks', 2]]) core.spawn(S, team, board === 'A' ? id : { id, lvl: 3, evo: wave % 2 ? 'a' : 'b' }, board === 'A' ? 1 : undefined, x, sz * 4.4);
    for (const id of board === 'A' ? ['starfall', 'blessing'] : ['starfall', 'blessing', 'coldsnap']) core.spawn(S, team, board === 'A' ? id : { id, lvl: 3, evo: wave % 2 ? 'a' : 'b' }, board === 'A' ? 1 : undefined, (team ? 1 : -1) * 1.5, -sz * 1.6);
  }
  return S.units.length;
}"""
# counts texture uploads to the GPU; atlas_uploads: those 2048 wide (the drawn units' atlases)
TEXTURES = """(() => { window.__tex = { all: 0, atlas: 0 };
  for (const name of ['texImage2D', 'texSubImage2D']) { const real = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...a) { window.__tex.all++; if (a.some(x => x && x.width === 2048 && x.height === 1024)) window.__tex.atlas++; return real.apply(this, a); }; } })()"""
out = {}
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.add_init_script(TEXTURES)
        pg.goto(url + '?fight'); pg.wait_for_function("window.__k && window.__k.mode === 'battle'", timeout=300000)
        out['load_ms'] = pg.evaluate("(window.__loadT || []).slice(-1)[0]?.[1]")
        out['programs_before'] = pg.evaluate("window.__k.V.renderer.info.programs.length")
        pg.evaluate("window.__tex.all = window.__tex.atlas = 0, window.__perfStats.frames.length = 0, window.__perfStats.js.length = 0, window.__peak = 0, window.__units = 0")
        pg.evaluate("setInterval(() => { const k = window.__k; window.__peak = Math.max(window.__peak, k.V.renderer.info.render.calls); window.__units = Math.max(window.__units, k.S.units.length); window.__tokens = Math.max(window.__tokens || 0, k.S.units.filter(u => u.token && u.team === 0).length); }, 50)")
        for i in range(8):
            pg.evaluate(WAVE, [board, i]); pg.wait_for_timeout(3000)
        st = pg.evaluate("(() => { const s = window.__perfStats, q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length * p)]; }; return { frames: s.frames.length, frame_med: q(s.frames, .5), frame_p90: q(s.frames, .9), js_med: q(s.js, .5), js_p90: q(s.js, .9) }; })()")
        out.update(st); out['peak_draws'] = pg.evaluate("window.__peak"); out['peak_units'] = pg.evaluate("window.__units"); out['peak_tokens_a_side'] = pg.evaluate("window.__tokens")
        tex = pg.evaluate("window.__tex"); out['tex_uploads'] = tex['all']; out['atlas_uploads'] = tex['atlas']
        out['programs_after'] = pg.evaluate("window.__k.V.renderer.info.programs.length"); out['errors'] = errs[:5]
        b.close()
finally:
    if srv: srv.terminate()
print(board, json.dumps({k: (round(v, 2) if isinstance(v, float) else v) for k, v in out.items()}))
sys.exit(1 if out.get('errors') else 0)
