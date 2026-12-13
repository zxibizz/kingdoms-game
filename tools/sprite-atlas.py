# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""Builds a unit's sprite atlas from its drawn sheets.

    uv run tools/sprite-atlas.py <raw dir> public/assets/chars/<unit>.webp [--all-gaps]

--all-gaps: the art has no pure #FF00FF of its own, so every patch of it is background (the lich, the cloud mage).

<raw dir> holds d0.png … d7.png: one sheet per screen direction (d0 toward the camera, then anticlockwise on screen:
d2 right, d4 away, d6 left), 1024×1024, a 4×4 grid of 256 px cells on #FF00FF. Cells in reading order: 2 stand,
8 walk, 6 attack (the 14th is the shot or the blow). The atlas is 2048×1024: a row per direction, a column per frame,
128 px cells; in every cell the lowest opaque pixel is on row 121 and the centre of mass of the figure's upper half is
at x = 64, so the figure does not shake as it steps. All sheets are scaled by 0.5."""
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw

RAW, CELL, DIRS, FRAMES = 256, 128, 8, 16
FOOT = 121          # the atlas row the feet stand on
BAND = 3            # raw px round the background where the soft edge and the magenta spill are handled
TOLERANCE = 0.12    # how far (0..1, the worst channel) a background pixel may be from #FF00FF


def grow(mask, n):
    for _ in range(n):
        m = mask.copy()
        m[1:] |= mask[:-1]
        m[:-1] |= mask[1:]
        m[:, 1:] |= mask[:, :-1]
        m[:, :-1] |= mask[:, 1:]
        mask = m
    return mask


def connected(candidate):
    """The candidate pixels joined to the edge of their cell."""
    edge = np.zeros_like(candidate)
    edge[::RAW] = edge[RAW - 1::RAW] = edge[:, ::RAW] = edge[:, RAW - 1::RAW] = True
    reach = edge & candidate
    while True:
        more = grow(reach, 1) & candidate
        if np.array_equal(more, reach):
            return reach
        reach = more


def gaps(pure, background, excess):
    """Background shut inside the figure (between a sword and the head): patches of the key colour with no purple round
    them. A patch of it in a purple hat is a highlight of the art and stays."""
    left = pure & ~background
    found = np.zeros_like(left)
    while left.any():
        y, x = divmod(int(left.argmax()), left.shape[1])
        mask = Image.fromarray(left.astype(np.uint8) * 255).copy()      # a copy: floodfill cannot write into the array
        ImageDraw.floodfill(mask, (x, y), 128)
        patch = np.asarray(mask) == 128
        left &= ~patch
        ys, xs = np.nonzero(patch)
        box = np.s_[max(ys.min() - 4, 0):ys.max() + 5, max(xs.min() - 4, 0):xs.max() + 5]
        ring = grow(patch[box], 4) & ~grow(patch[box], 2) & ~pure[box]
        if not ring.any() or (excess[box][ring] > 0.25).mean() < 0.2:
            found[box] |= patch[box]
    return found


def shadows(background, shade, excess):
    """A shadow drawn on the background under the feet: darker magenta joined to the background, low in its cell."""
    low = np.zeros_like(background)
    for y in range(0, background.shape[0], RAW):
        for x in range(0, background.shape[1], RAW):
            rows = np.nonzero((excess[y:y + RAW, x:x + RAW] < 0.2).sum(axis=1) > 2)[0]    # the figure itself
            if rows.size:
                low[y + max(rows[-1] - 24, 0):y + RAW, x:x + RAW] = True
    reach = background
    while True:
        more = reach | (grow(reach, 1) & shade & low)
        if np.array_equal(more, reach):
            return reach
        reach = more


def soft_edge(background, excess):
    """The background and the pixels of its blend into the figure: at most BAND steps out, only while the magenta does
    not grow again, so a purple part behind a dark outline is not reached."""
    band, level = background.copy(), np.where(background, excess, -1)
    for _ in range(BAND):
        near = np.full_like(level, -1)
        near[1:] = np.maximum(near[1:], level[:-1])
        near[:-1] = np.maximum(near[:-1], level[1:])
        near[:, 1:] = np.maximum(near[:, 1:], level[:, :-1])
        near[:, :-1] = np.maximum(near[:, :-1], level[:, 1:])
        more = ~band & (near >= 0) & (excess <= near + 0.05)
        band |= more
        level = np.where(more, excess, level)
    return band


def key(sheet, all_gaps=False):
    """#FF00FF → alpha with a soft edge. The background is the key colour joined to a cell's edge, the gaps shut inside
    the figure and the shadow under its feet; only they and their blend into the figure are touched, so a unit's own
    purples stay."""
    a = np.asarray(sheet.convert('RGB'), dtype=np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    excess = np.clip(np.minimum(r, b) - g, 0, None)
    distance = np.maximum(np.maximum(1 - r, g), 1 - b)                  # from #FF00FF, the worst channel
    background = connected(distance < TOLERANCE)
    background |= distance < 0.05 if all_gaps else gaps(distance < 0.05, background, excess)
    background = shadows(background, (excess > 0.45) & (np.abs(r - b) < 0.12) & (g < 0.1), excess)
    band = soft_edge(background, excess)
    ratio = excess / np.maximum(np.maximum(r, b), 1e-3)                 # 1 on pure magenta, also on a dark blend of it
    alpha = np.where(band, np.clip((0.62 - ratio) / 0.3, 0, 1), 1.0)
    alpha[background] = 0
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


def main(src, dst, all_gaps=False):
    atlas = np.zeros((DIRS * CELL, FRAMES * CELL, 4), np.uint8)
    cut = []
    for d in range(DIRS):
        sheet = Image.open(pathlib.Path(src) / f'd{d}.png')
        if sheet.size != (RAW * 4, RAW * 4):
            sys.exit(f'd{d}.png is {sheet.size[0]}×{sheet.size[1]}, expected {RAW * 4}×{RAW * 4}')
        rgba = key(sheet, all_gaps)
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
    if len(sys.argv) not in (3, 4) or sys.argv[3:] not in ([], ['--all-gaps']):
        sys.exit('usage: uv run tools/sprite-atlas.py <raw dir> <atlas.webp> [--all-gaps]')
    main(sys.argv[1], sys.argv[2], len(sys.argv) == 4)
