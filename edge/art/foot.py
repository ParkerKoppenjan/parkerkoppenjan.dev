"""Where the painting stops: the last firs, the violet and rose laid in under them, a brush running dry, and bare canvas.

    foot.py <public folder>

writes foot.avif (2400 wide, for under the picture) and foot-tall.avif (its left end, for the tall one), linen.avif (a tile
of the bare canvas), linen-creep.avif (how far ink runs at each point of that tile, as soak.py does for the paint) and
tack.webp (a steel drawing pin with its shadow, which holds the projects' pictures).

Same simulator, brushes, weave and light as sisters.py, at the same scale, so one canvas runs through both. The page keeps
the painting above whole: only the tips of these firs stand over its lower edge.
"""
import os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.expanduser('~/.claude/skills/procedural-painting/scripts'))
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from atelier import *
from atelier import canvas_weave

UNIT = 1395                       # the height sisters.py paints at: every size below is a fraction of it, as there
GESSO = '#f5f1ef'
OVER, DEEP = 130, 920             # pixels standing over the picture, and in all
W, H = 2480, DEEP + 40
LIGHT, GLOSS = (-0.55, -0.62), .16

def canvas(ground, seed=11):
    p = Painting(W, H, seed=seed, ground=ground, log=False)
    p.px = UNIT / 1000; p.tooth = canvas_weave(H, W, 3.6 * p.px, np.random.default_rng(5))
    p.q[:] = p.q.mean((0, 1)); return p

def paint(p):
    k = UNIT / H; x, y = p.x * H / UNIT, (p.y * H - 20 - OVER) / UNIT      # y is 0 at the picture's lower edge
    n = lambda s, o, seed: p.noise(s * k, o, seed=seed)
    big, mid = n(.22, 2, 1), n(.05, 3, 2)
    up = np.pi / 2 + .28 * n(.05, 2, 3); level = .10 * n(.25, 2, 4)
    S = lambda a, b, t: lerp(np.broadcast_to(np.array(rgb(a), F32), (H, W, 3)), np.broadcast_to(np.array(rgb(b), F32), (H, W, 3)), t)
    fir = S('#17232b', '#2b3a3a', smoothstep(-.4, 1.6, n(.02, 2, 5)))
    dusk = S('#4a5478', '#8d83a4', smoothstep(-.8, 1.0, mid + .5 * big)); rose = S('#c79fa3', '#e8b89f', smoothstep(-.8, 1.0, big))
    end = .245 + .060 * big + .022 * mid                                     # how far down the paint reaches here
    band = lambda a, b: smoothstep(-.012, .012, y - a) * smoothstep(b, b - .10, y)
    # first the thin colour a painter scrubs on before the picture, dragged level and running out
    p.strokes(band(.02, end + .11), rose, flow=level, size=.034 * k, length=13, density=.42, pickup=.1, dry=.84, load=.55, thickness=.4, jitter=.04, hue=.04, name='rose')
    p.strokes(band(.02, end + .03), dusk, flow=level, size=.036 * k, length=12, density=.62, pickup=.25, dry=.72, load=.65, thickness=.5, jitter=.05, hue=.05, name='dusk')
    p.strokes(band(.02, end - .07), S('#2f4150', '#53607c', smoothstep(-.6, .9, mid)), flow=level, size=.028 * k, length=9, density=.8, pickup=.35, dry=.45, load=.8, thickness=.7, jitter=.06, hue=.04, name='ground')
    # then the bank of firs, solid at the picture's edge and broken into single touches below it
    r = np.random.RandomState(4); tips = np.full(W, .0, F32); xs = np.arange(W) / UNIT
    for _ in range(74):
        c = r.uniform(0, W / UNIT); h = .014 + .075 * r.rand() ** 2.2 * (.45 + 1.1 * np.clip(abs(c - .95) / .8, 0, 1))
        tips = np.maximum(tips, h - np.abs(xs - c) * r.uniform(3.2, 5.2))
    solid = smoothstep(-.003, .003, y + np.maximum(tips, .017 + .005 * np.clip(n(.03, 2, 6)[0], -1, 1)))
    low = np.maximum(.066 + .020 * big + .016 * n(.09, 2, 8) + .016 * mid, .042)
    p.mass(solid * (y < low), fir, flow=up, sizes=(.022 * k, .011 * k), length=3.2, pickup=.1, jitter=.06, hue=.04, overshoot=0, clip=.35, tol=.05, thickness=.8, name='firs')
    p.strokes(smoothstep(.02, .03, y) * smoothstep(low + .085, low - .01, y), fir, flow=up, size=.016 * k, length=6, density=.8, pickup=.15, dry=.45, load=.75, jitter=.07, hue=.05, thickness=1.0, name='breaking up')
    p.strokes(band(.07, end + .055) * .5, S('#2b3a44', '#4a5478', smoothstep(-.5, .8, big)), flow=up, size=.013 * k, length=6, density=.20, pickup=.1, dry=.8, load=.5, jitter=.08, hue=.05, thickness=.9, name='last touches')
    p.strokes(solid * (y < low), fir, flow=.9 * n(.012, 2, 7), size=.0055 * k, length=3, density=.6, pickup=.1, jitter=.10, hue=.05, thickness=1.2, name='boughs')
    return x, y

def linen(size=1200, period=5.0):
    """The same bare weave as canvas_weave, but closed on itself so it can be laid edge to edge, with the gesso's own strokes."""
    rng = np.random.default_rng(9)
    def soft(s, seed):
        a = ndi.gaussian_filter(np.random.default_rng(seed).standard_normal((size, size)), s, mode='wrap'); return a / a.std()
    y, x = np.mgrid[0:size, 0:size].astype(F32)
    fx, fy = (x + .30 * period * soft(15, 1)) / period, (y + .30 * period * soft(15, 2)) / period
    rx, ry = fx - np.floor(fx), fy - np.floor(fy); over = (np.floor(fx) + np.floor(fy)) % 2 == 0
    warp = np.sin(np.pi * rx) ** .8 * (.55 + .45 * np.sin(np.pi * ry)); weft = np.sin(np.pi * ry) ** .8 * (.55 + .45 * np.sin(np.pi * rx))
    h = np.where(over, warp, weft) * (1 + .2 * soft(5, 3)) + .08 * soft(.5, 4)
    lo, hi = np.percentile(h, [1, 99]); return np.clip((h - lo) / (hi - lo), 0, 1).astype(F32)

def shown(ground):
    """The strip on one ground. Two grounds tell paint from canvas."""
    p = canvas(ground); _, y = paint(p); return p.render(gloss=GLOSS, light=LIGHT), y

def tack(px=132, R=.62):
    """A flat steel drawing pin seen from straight above, under the painting's light: a turned face and a short rounded shoulder."""
    s = 4; n = px * s; y, x = (np.mgrid[0:n, 0:n] + .5) / n * 2 - 1; x, y = x + .12, y + .12
    d = np.hypot(x, y) / R; slope = (.16 * d + 2.6 * smoothstep(.80, 1.0, d) ** 1.5) / np.maximum(d, 1e-3) / R
    N = np.dstack([x * slope, y * slope, np.ones_like(x)]); N /= np.linalg.norm(N, axis=2, keepdims=True)
    L = np.array([*LIGHT, .62]); L = L / np.linalg.norm(L); ref = 2 * N[..., 2:] * N - np.array([0, 0, 1.])
    rng = np.random.default_rng(3); rings = ndi.gaussian_filter1d(rng.standard_normal(400), 1.2)      # left by the lathe
    t = (.37 + .45 * smoothstep(.45, 1.0, np.clip(ref @ L, 0, 1)) + .12 * np.clip(N @ L, 0, 1) - .20 * smoothstep(.05, .8, ref[..., 0] * .6 + ref[..., 1] * .75)
         + .03 * np.interp(d * 300, np.arange(400), rings) * (.4 + .6 * np.abs(np.cos(np.arctan2(y, x) + .85))))
    ramp = np.array([rgb(c) for c in ('#2b2d36', '#666a76', '#9c9fa9', '#c9cbd0', '#f5f4f2')])
    col = np.dstack([np.interp(t, np.linspace(0, 1, 5), ramp[:, c]) for c in range(3)]); head = smoothstep(1.0, .97, d)
    g = lambda o, b: ndi.gaussian_filter((np.hypot(x - o, y - o * 1.1) < R * .98).astype('f4'), b * n)
    dark = np.clip(.50 * g(.03, .010) + .30 * g(.09, .035), 0, .72); a = head + dark * (1 - head)
    col = (col * head[..., None] + np.array([.14, .12, .20]) * (dark * (1 - head))[..., None]) / np.maximum(a, 1e-4)[..., None]
    return Image.fromarray((np.dstack([np.clip(col, 0, 1), a]) * 255 + .5).astype('u1')).resize((px, px), Image.LANCZOS)

if __name__ == '__main__':
    out = sys.argv[1]
    with Pool(2) as pool:
        (pic, y), (dark, _) = pool.map(shown, [GESSO, '#000000'])
    cover = np.clip(1 - (blur(pic.mean(-1), 1) - blur(dark.mean(-1), 1)) / .92, 0, 1)
    cover = np.maximum(smoothstep(.35, .9, cover), smoothstep(-.012, -.002, y))      # over the picture only paint; below it the canvas too
    cover = cover * smoothstep(DEEP + 20, DEEP - 50, np.arange(H))[:, None]           # and away into the tile
    foot = Image.fromarray((np.clip(np.dstack([pic, cover]), 0, 1) * 255 + .5).astype('u1')).crop((40, 20, 2440, 20 + DEEP))
    foot.save(out + '/foot.avif', quality=52, speed=4)
    foot.crop((0, 0, 1308, DEEP)).resize((900, round(DEEP * 900 / 1308)), Image.LANCZOS).save(out + '/foot-tall.avif', quality=52, speed=4)
    tooth = linen(); n = tooth.shape[0]                                              # lit by the simulator's own light, wrapped
    tile = Painting(n * 2, n * 2, seed=1, ground=GESSO, log=False); tile.px = UNIT / 1000
    tile.q[:] = tile.q.mean((0, 1)); tile.tooth = np.tile(tooth, (2, 2)); half = slice(n // 2, n // 2 + n)
    lit = tile.render(gloss=GLOSS, light=LIGHT)[half, half]
    bare = lambda f, rows: np.asarray(Image.open(out + f).convert('RGB'))[rows].mean((0, 1)) / 255       # as a browser will show it
    aim, off = bare('/foot.avif', slice(-130, -60)), 0
    for _ in range(3):                                                                 # the two must meet in one colour
        Image.fromarray((np.clip(lit + off, 0, 1) * 255 + .5).astype('u1')).save(out + '/linen.avif', quality=62, speed=4)
        off = off + aim - bare('/linen.avif', slice(None))
    print('canvas under the paint', (aim * 255).round(1), 'and the tile', (bare('/linen.avif', slice(None)) * 255).round(1))
    creep = np.roll(.12 + .88 * smoothstep(.95, .35, tooth), (-(n // 2), -(n // 2)), (0, 1))
    Image.fromarray((creep * 255).astype('u1')).save(out + '/linen-creep.avif', quality=30, speed=4)
    tack().save(out + '/tack.webp', quality=90, method=6)
    print(*(f'{f} {os.path.getsize(out + "/" + f) // 1024} KB' for f in ('foot.avif', 'foot-tall.avif', 'linen.avif', 'linen-creep.avif', 'tack.webp')), sep=', ')
