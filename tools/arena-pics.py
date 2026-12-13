# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""Builds the arena's building pictures from their drawn originals.

    uv run tools/arena-pics.py <raw dir>

<raw dir> holds one PNG per picture on #FF00FF (the names below). The key colour is cut out (as in sprite-atlas.py),
the picture is cropped to what is drawn, scaled to its width and written to public/assets/arena/<name>.webp. The arena
(public/view.js) gives each its width in world units; the height follows the picture."""
import importlib.util
import pathlib
import sys

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True                              # no __pycache__ in tools/
spec = importlib.util.spec_from_file_location('atlas', ROOT / 'tools/sprite-atlas.py')
atlas = importlib.util.module_from_spec(spec)
spec.loader.exec_module(atlas)

# name → width in pixels: about three times what a phone shows
WIDTH = {'tower': 320, 'castle': 512, 'watchtower': 288, 'catapult': 288, 'barracks': 320}
PICS = {f'{kind}_{team}': w for kind, w in WIDTH.items() for team in ('blue', 'red')} | {'frost_red': 320, 'ruin': 320}
EDGE = 4            # clear pixels round the picture


def build(src, width):
    px = atlas.key(Image.open(src), all_gaps=True)             # the buildings have no purple of their own
    alpha = px[..., 3]
    ys, xs = np.nonzero(alpha > 0.5)
    px = px[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    # scaled with the colour weighted by the alpha, so the clear pixels do not darken the edge
    pre = np.dstack([px[..., :3] * px[..., 3:], px[..., 3]])
    w = width - 2 * EDGE
    h = round(px.shape[0] * w / px.shape[1])
    small = np.dstack([np.asarray(Image.fromarray(pre[..., i].astype(np.float32), 'F').resize((w, h), Image.LANCZOS))
                       for i in range(4)])
    a = np.clip(small[..., 3:], 0, 1)
    rgb = np.clip(small[..., :3] / np.maximum(a, 1e-3), 0, 1)
    out = np.zeros((h + 2 * EDGE, width, 4), np.float32)
    out[EDGE:-EDGE, EDGE:-EDGE] = np.dstack([rgb, np.where(a < 0.02, 0, a)])
    return Image.fromarray(np.round(out * 255).astype(np.uint8), 'RGBA')


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    raw, out = pathlib.Path(sys.argv[1]), ROOT / 'public/assets/arena'
    for name, width in PICS.items():
        im = build(raw / f'{name}.png', width)
        im.save(out / f'{name}.webp', quality=85, method=6)
        print(f'{name}: {im.width}×{im.height}, {(out / f"{name}.webp").stat().st_size // 1024} KiB')


if __name__ == '__main__':
    main()
