# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""Builds the arena's scenery atlases, one per theme, from the drawn sheets.

    uv run tools/arena-decor.py <raw dir>

<raw dir> holds decor-{a,b,c}.png (things apart from each other on #FF00FF) and mill-{a,c}.png (the windmill on the
left, its sails on the right). Writes public/assets/arena/decor-{a,b,c}.webp and the frame rectangles public/decor.js.
Every atlas also gets a soft round shadow. The sails' frame is a square centred on their hub, so it turns in place.
A windmill drawn among a decor sheet's things is left out: the mill sheets replace it."""
import importlib.util
import json
import pathlib
import sys

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sprite_atlas', ROOT / 'tools' / 'sprite-atlas.py')
sys.dont_write_bytecode = True
atlas = importlib.util.module_from_spec(spec)
spec.loader.exec_module(atlas)

SCALE = 0.55        # sheet px → atlas px: about two screen pixels for one of a phone's
MILL = 0.3          # the mill sheets are drawn much larger
WIDTH, PAD = 512, 4
# the things of each sheet in reading order; None: not used
NAMES = {'a': ['fir', 'fir2', 'oak', 'thatch', 'house', None, 'hay', 'well'],
         'b': ['pine', 'pine2', 'rocks', 'tower', 'banner', 'hut', 'rock'],
         'c': ['cherry', 'cherry2', None, 'shroomRed', 'shroomOrange', 'bush', 'shroom']}
# per mill sheet, in its pixels: the hub on the mill, the hub of the sails
HUBS = {'a': ((307, 590), (926, 590)), 'c': ((288, 586), (894, 603))}


def components(alpha):
    """Boxes (x0, y0, x1, y1, mask) of the things on a sheet; near parts (a rock by a house) are one thing."""
    step = 4
    h, w = alpha.shape[0] // step * step, alpha.shape[1] // step * step
    small = (alpha[:h, :w] > 0.5).reshape(h // step, step, w // step, step).any(axis=(1, 3))
    wide = atlas.grow(small, 2)
    label, found = np.zeros(wide.shape, int), []
    for y, x in zip(*np.nonzero(wide)):
        if label[y, x]:
            continue
        n, todo = len(found) + 1, [(y, x)]
        label[y, x] = n
        while todo:
            cy, cx = todo.pop()
            for ny in range(max(cy - 1, 0), min(cy + 2, wide.shape[0])):
                for nx in range(max(cx - 1, 0), min(cx + 2, wide.shape[1])):
                    if wide[ny, nx] and not label[ny, nx]:
                        label[ny, nx] = n
                        todo.append((ny, nx))
        found.append(n)
    out = []
    for n in found:
        if ((label == n) & small).sum() < 40:       # a stray speck
            continue
        mask = np.zeros(alpha.shape, bool)
        mask[:h, :w] = np.repeat(np.repeat(label == n, step, 0), step, 1)
        ys, xs = np.nonzero(mask & (alpha > 0.02))
        out.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1, mask))
    return out


def reading_order(boxes):
    rows = []
    for b in sorted(boxes, key=lambda b: (b[1] + b[3]) / 2):
        mid = (b[1] + b[3]) / 2
        if rows and mid - rows[-1][0] < 150:
            rows[-1][1].append(b)
        else:
            rows.append((mid, [b]))
    return [b for _, row in rows for b in sorted(row, key=lambda b: b[0])]


def shrink(rgba, scale=SCALE):
    """Scaled with premultiplied alpha, so no magenta or black fringe comes in from the background."""
    pre = rgba.copy()
    pre[..., :3] *= pre[..., 3:]
    size = (max(1, round(rgba.shape[1] * scale)), max(1, round(rgba.shape[0] * scale)))
    bands = [np.asarray(Image.fromarray(pre[..., i], 'F').resize(size, Image.LANCZOS)) for i in range(4)]
    out = np.clip(np.dstack(bands), 0, 1)
    out[..., :3] = np.clip(out[..., :3] / np.maximum(out[..., 3:], 1e-4), 0, 1)
    out[out[..., 3] < 0.02] = 0
    return out


def bleed(rgba, steps=6):
    """The colour of the nearest solid pixels under the transparent ones: mipmaps do not darken the edges."""
    rgb, known = rgba[..., :3].copy(), rgba[..., 3] > 0.02
    for _ in range(steps):
        total, count = np.zeros_like(rgb), np.zeros(known.shape)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            k = np.roll(known, (dy, dx), (0, 1))
            total += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            count += k
        new = ~known & (count > 0)
        rgb[new] = total[new] / count[new][:, None]
        known |= new
    return np.dstack([rgb, rgba[..., 3]])


def cut(sheet, box):
    x0, y0, x1, y1, mask = box
    part = sheet[y0:y1, x0:x1].copy()
    part[~mask[y0:y1, x0:x1]] = 0
    return part


def shadow():
    y, x = np.mgrid[-1:1:64j, -1:1:64j]
    t = np.clip((1 - np.hypot(x, y)) / 0.55, 0, 1)
    out = np.zeros((64, 64, 4), np.float32)
    out[..., :3] = (0.07, 0.11, 0.03)
    out[..., 3] = 0.42 * t * t * (3 - 2 * t)
    return out


def pack(frames):
    """Shelves, the tallest first."""
    rects, x, y, shelf = {}, PAD, PAD, 0
    for name, f in sorted(frames.items(), key=lambda kv: -kv[1].shape[0]):
        h, w = f.shape[:2]
        if x + w + PAD > WIDTH:
            x, y, shelf = PAD, y + shelf + PAD, 0
        rects[name] = [x, y, w, h]
        x, shelf = x + w + PAD, max(shelf, h)
    sheet = np.zeros((-(-(y + shelf + PAD) // 4) * 4, WIDTH, 4), np.float32)
    for name, (px, py, w, h) in rects.items():
        sheet[py:py + h, px:px + w] = frames[name]
    return sheet, rects


def main(raw):
    themes = {}
    for theme, names in NAMES.items():
        sheet = atlas.key(Image.open(raw / f'decor-{theme}.png'), all_gaps=True)
        boxes = reading_order(components(sheet[..., 3]))
        if len(boxes) != len(names):
            sys.exit(f'decor-{theme}: {len(boxes)} things, expected {len(names)}')
        frames = {n: shrink(cut(sheet, b)) for n, b in zip(names, boxes) if n}
        extra = {}
        if theme in HUBS:
            mill = atlas.key(Image.open(raw / f'mill-{theme}.png'), all_gaps=True)
            body, sails = sorted(components(mill[..., 3]), key=lambda b: b[0])
            (bx, by), (sx, sy) = HUBS[theme]
            frames['mill'] = shrink(cut(mill, body), MILL)
            extra['hub'] = [round(float(bx - body[0]) / float(body[2] - body[0]), 4),
                            round(float(by - body[1]) / float(body[3] - body[1]), 4)]
            r = int(max(sx - sails[0], sails[2] - sx, sy - sails[1], sails[3] - sy)) + 2
            square = np.zeros((2 * r, 2 * r, 4), np.float32)
            part = cut(mill, sails)
            top, left = sails[1] - (sy - r), sails[0] - (sx - r)
            square[top:top + part.shape[0], left:left + part.shape[1]] = part
            frames['sails'] = shrink(square, MILL)
        frames['shadow'] = shadow()
        out, rects = pack(frames)
        path = ROOT / 'public' / 'assets' / 'arena' / f'decor-{theme}.webp'
        Image.fromarray((bleed(out) * 255 + 0.5).astype(np.uint8), 'RGBA').save(path, quality=90, method=6, exact=True)
        themes[theme] = {'w': out.shape[1], 'h': out.shape[0], **extra, 'items': rects}
        print(path.name, f'{out.shape[1]}×{out.shape[0]}', path.stat().st_size)
    lines = ',\n'.join(f'  {t}: {json.dumps(v)}' for t, v in themes.items())
    (ROOT / 'public' / 'decor.js').write_text(
        '// Written by tools/arena-decor.py — the frames of public/assets/arena/decor-*.webp: items[name] = [x, y, w, h] in\n'
        "// pixels from the top left; hub: where the sails sit on the mill's picture (fractions of its width and height).\n"
        f'export const DECOR = {{\n{lines},\n}};\n')


if __name__ == '__main__':
    main(pathlib.Path(sys.argv[1]))
