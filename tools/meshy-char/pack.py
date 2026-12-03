"""Packs a Meshy-rigged character into one game .glb (see index.html).
~/.local/bin/pwpy tools/meshy-char/pack.py spec.json in_dir out.glb
huntress.json — the spec the huntress was packed with (Meshy rigging/multi-animation output: the rig and the clips
of presets 0 Idle, 1 Walking_Woman, 14 Run_02, 224 Archery_Shot, 189 dying_backwards).
spec.json: {"name": "huntress", "model": "rigged.glb", "height": 2.25, "texture": 1024, "clips": [["clip.glb", "Idle", 0, 4]]}"""
import base64, http.server, json, pathlib, sys, threading
from playwright.sync_api import sync_playwright
spec, ind, out = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve(), pathlib.Path(sys.argv[3]).resolve()
here, pub = pathlib.Path(__file__).resolve().parent, pathlib.Path(__file__).resolve().parents[2] / 'public'
class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, p):
        p = p.split('?')[0]
        if p == '/spec.json': return str(spec)
        if p.startswith('/in/'): return str(ind / p[4:])
        if p.startswith('/vendor/'): return str(pub / p[1:])
        return str(here / (p[1:] or 'index.html'))
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader']); pg = b.new_page()
    pg.on('pageerror', lambda e: print('error:', e)); pg.on('console', lambda m: print('console:', m.text))
    pg.goto(f'http://127.0.0.1:{srv.server_port}/index.html'); pg.wait_for_function("document.title === 'done'", timeout=120000)
    out.write_bytes(base64.b64decode(pg.evaluate('window.__out'))); b.close()
srv.shutdown(); print(out, out.stat().st_size)
