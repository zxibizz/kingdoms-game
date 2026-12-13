# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""Builds a unit's sprite atlas from its drawn sheets.

    uv run tools/sprite-atlas.py <raw dir> public/assets/chars/<unit>.webp [--strict-key]

--strict-key: for a unit drawn in a purple close to the key (the battlemage's hat), which the normal key cuts out; only
the colour right next to #FF00FF counts as background.

<raw dir> holds d0.png … d7.png: one sheet per screen direction (d0 toward the camera, then anticlockwise on screen:
d2 right, d4 away, d6 left), 1024×1024, a 4×4 grid of 256 px cells on #FF00FF. Cells in reading order: 2 stand,
8 walk, 6 attack (the 14th is the shot or the blow). The atlas is 2048×1024: a row per direction, a column per frame,
128 px cells; in every cell the lowest opaque pixel is on row 121 and the centre of mass of the figure's upper half is
at x = 64, so the figure does not shake as it steps. All sheets are scaled by 0.5."""
import pathlib
import sys

import numpy as np
from PIL import Image

RAW, CELL, DIRS, FRAMES = 256, 128, 8, 16
FOOT = 121          # the atlas row the feet stand on
BAND = 3            # raw px round the background where the soft edge and the magenta spill are handled


def grow(mask, n):
    for _ in range(n):
        m = mask.copy()
        m[1:] |= mask[:-1]
        m[:-1] |= mask[1:]
        m[:, 1:] |= mask[:, :-1]
        m[:, :-1] |= mask[:, 1:]
        mask = m
    return mask


def key(sheet, strict=False):
    """#FF00FF → alpha with a soft edge. Only the background and a thin band round it are touched, so a unit's own
    purples stay."""
    a = np.asarray(sheet.convert('RGB'), dtype=np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    excess = np.clip(np.minimum(r, b) - g, 0, None)
    background = (excess > 0.45) & (np.abs(r - b) < 0.3)
    if strict:
        background = np.maximum(np.maximum(1 - r, g), 1 - b) < 0.12
    band = grow(background, BAND)
    ratio = excess / np.maximum(np.maximum(r, b), 1e-3)                 # 1 on pure magenta, also on a dark blend of it
    alpha = np.where(band, np.clip((0.62 - ratio) / 0.3, 0, 1), 1.0)
    alpha[background & (ratio > 0.62)] = 0
    spill = np.where(band, excess, 0)                                   # the purple halo: red and blue down to green
    return np.dstack([r - spill, g, b - spill, alpha]).astype(np.float32)


def anchor(cell):
    """Where the cell's figure stands: (x of the upper half's centre of mass, the lowest opaque row)."""
    solid = cell[..., 3] > 0.5
    if not solid.any():
        return None
    ys = np.nonzero(solid.any(axis=1))[0]
    top, bottom = ys[0], ys[-1]
    upper = np.where(solid, cell[..., 3], 0)[top:(top + bottom) // 2 + 1]
    x = (upper.sum(axis=0) * (np.arange(RAW) + 0.5)).sum() / upper.sum()
    return x, bottom


def place(cell, x, bottom):
    """The raw cell moved so that the figure stands at the anchor; also the number of opaque pixels pushed out."""
    dx = int(round(RAW / 2 - x))
    dy = (FOOT * 2 + 1) - int(bottom)
    pad = RAW
    big = np.zeros((RAW + 2 * pad, RAW + 2 * pad, 4), np.float32)
    big[pad + dy:pad + dy + RAW, pad + dx:pad + dx + RAW] = cell
    out = big[pad:pad + RAW, pad:pad + RAW]
    lost = int((big[..., 3] > 0.5).sum() - (out[..., 3] > 0.5).sum())
    return out, lost


def half(cell):
    """256 → 128 on premultiplied colour, so the transparent background does not bleed into the edge."""
    pre = cell.copy()
    pre[..., :3] *= pre[..., 3:]
    small = pre.reshape(CELL, 2, CELL, 2, 4).mean(axis=(1, 3))
    small[..., :3] /= np.maximum(small[..., 3:], 1e-4)
    return (small * 255 + 0.5).clip(0, 255).astype(np.uint8)


def main(src, dst, strict=False):
    atlas = np.zeros((DIRS * CELL, FRAMES * CELL, 4), np.uint8)
    cut = []
    for d in range(DIRS):
        sheet = Image.open(pathlib.Path(src) / f'd{d}.png')
        if sheet.size != (RAW * 4, RAW * 4):
            sys.exit(f'd{d}.png is {sheet.size[0]}×{sheet.size[1]}, expected {RAW * 4}×{RAW * 4}')
        rgba = key(sheet, strict)
        for f in range(FRAMES):
            y, x = f // 4 * RAW, f % 4 * RAW
            cell = rgba[y:y + RAW, x:x + RAW]
            at = anchor(cell)
            if at is None:
                cut.append(f'd{d} frame {f}: empty')
                continue
            solid = cell[..., 3] > 0.5
            if solid[0].any() or solid[-1].any() or solid[:, 0].any() or solid[:, -1].any():
                cut.append(f'd{d} frame {f}: touches the edge of its cell in the sheet')
            moved, lost = place(cell, *at)
            if lost:
                cut.append(f'd{d} frame {f}: {lost} px outside the atlas cell')
            atlas[d * CELL:(d + 1) * CELL, f * CELL:(f + 1) * CELL] = half(moved)
    pathlib.Path(dst).parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(atlas, 'RGBA').save(dst, 'WEBP', quality=90, alpha_quality=100, method=6)
    print(f'{dst}: {pathlib.Path(dst).stat().st_size / 1024:.0f} KB')
    print('cut frames:' if cut else 'cut frames: none', *cut, sep='\n  ')


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if a != '--strict-key']
    if len(args) != 2:
        sys.exit('usage: uv run tools/sprite-atlas.py <raw dir> <atlas.webp> [--strict-key]')
    main(*args, strict='--strict-key' in sys.argv)
