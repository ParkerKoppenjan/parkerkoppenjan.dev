"""The Three Sisters at dusk, from the northwest.

Real ground: the elevation model gives every ridge, snowfield, fall line and cast shadow (sun at
243 degrees, a winter sunset, from the right). What the painter chooses: the colour of the light,
the sky, the mist lying in the valley and the firs at the foot of the picture.

The picture is wide and opens to the right: the three peaks hold the left half, and the right is left as
quiet, luminous sky where the page sets its text. No cloud and no strong contrast belongs there.

Values, three groups: dark firs, middle forest and mist, light snow and sky. The lightest light
is the sunlit snow on North Sister against its own blue shadow. Warm light, violet shadow.
"""
import sys, os
sys.path.insert(0, os.path.expanduser('~/.claude/skills/procedural-painting/scripts'))
from atelier import *
from atelier import _resize
from repaint import load_aov
import numpy as np
HERE = os.getcwd()  # the working folder made by render.sh
BANDS = HERE + '/work/west/bands_2560x1440_b5/aov'
LW = np.array([.299, .587, .114], F32)
W, H, GLOSS = 2480, 1395, .16            # painted a little large; the raw edge of the canvas is cut away
CROP = (40, 22, 2440, 1372)

# The same mountains for a phone held upright: the left of the scene at the foot, and a high, quiet sky above it.
# Every measure below is a fraction of the wide picture's height; TALL_U is that height in the tall canvas's pixels.
TALL = dict(W=940, H=2040, U=960, CROP=(20, 20, 920, 2020))

class Scene:
    def __init__(s, p, unit=None):
        s.p = p; s.H = H = unit or p.H; s.tall = H != p.H; s.aspect = p.W / H
        s.x = x = p.x * p.H / H; s.y = y = p.y * p.H / H - (p.H - H) / H
        s.noise = noise = lambda scale, octaves, seed: p.noise(scale * H / p.H, octaves, seed=seed)
        wide = round(H * 2480 / 1395)
        def seat(a, sky=0):
            """Cut the canvas's width from a wide layer and stand it at the foot of the canvas."""
            a = a[:, :p.W]; return np.concatenate([np.full((p.H - H,) + a.shape[1:], sky, a.dtype), a]) if s.tall else a
        A = {k: seat(v) if isinstance(v, np.ndarray) and v.shape[:2] == (H, wide) else v for k, v in load_aov(BANDS, wide, H).items()}
        s.hit = smoothstep(.35, .65, A['hit']); s.easel = A['easel']; s.elev = A['elev']
        raw = {e: seat(load_image(f'{HERE}/v_b{e}.png', wide, H) @ LW) for e in ('9', '5', '2.5')}
        # sunlit or shadowed, read off the snow; one mask per sun height
        s.lit = {e: smoothstep(a, b, blur(r, .0012 * H)) for (e, r), (a, b) in zip(raw.items(), ((.34, .66), (.32, .62), (.24, .48)))}
        s.form = np.clip((blur(raw['9'], .001 * H) - .25) / .6, 0, 1)
        g = blur(raw['9'], .0015 * H); s.relief = np.clip((g - blur(g, .022 * H)) / .10, -1, 1)
        z = s.elev
        lo, hi = 1.86, 2.10
        s.snow = smoothstep(lo, hi, z + .075 * s.noise(.045, 4, seed=11)) * s.hit
        s.rock = smoothstep(.62, .9, blur(A['slope'], .003 * H)) * s.snow
        w = blur(s.hit, .005 * H) + 1e-4
        flip = blur(A['fx'], .005 * H) / w, blur(A['fy'], .005 * H) / w
        s.fall = np.arctan2(flip[1], flip[0] + 1e-6); s.coh = np.clip(np.hypot(*flip), 0, 1)
        s.tex = s.noise(.05, 3, seed=12)
        s.near = np.clip((y - .665) / .335, 0, 1)
        s.wood = blur(np.minimum(raw['5'], .34), .005 * H); s.wood = s.wood - blur(s.wood, .05 * H)
        # the mist lies on the ground plane: long, level, thinning upward
        def stretched(dy):
            from scipy.ndimage import map_coordinates
            rng = np.random.RandomState(17); out = 0
            for o, (sx, sy, w) in enumerate(((2.2, 11, 1), (5, 24, .55), (12, 52, .3), (28, 100, .16))):
                g = blur(rng.randn(260, 260).astype(F32), 1.2); g = g / g.std()
                yy = (y + dy + .05 * x) * sy + 40 + 9 * o; xx = (x + .15 * y) * sx + 30 + 21 * o
                out = out + w * map_coordinates(g, [yy, xx], order=3, mode='wrap')
            return (out / 1.2).astype(F32)
        s.cloudn = stretched(0), stretched(.020)
        s.firs(x, y)
        s.arcs = .10 * np.sin(x * 2.1 + .8) + .16 * s.noise(.6, 2, seed=21)

    def firs(s, x, y):
        """Two stands of fir, tall at the edges, low in the middle so the valley stays open."""
        r = np.random.RandomState(8); a = s.aspect
        hill = .980 - .050 * np.exp(-((x - .02) / .30) ** 2) - .040 * np.exp(-((x - a) / .30) ** 2) + .010 * s.noise(.12, 3, seed=31)
        m = fill(hill - y, .004); s.trees = []
        def stand(n, x0, x1, h0, h1, e):
            for _ in range(n):
                u = r.rand() ** e; cx = x0 + (x1 - x0) * u
                s.trees.append((cx, (h0 + (h1 - h0) * u) * r.uniform(.62, 1.12)))
        stand(26, -.02, .42, .21, .06, 1.0); stand(26, a + .02, a - .52, .19, .055, 1.0); stand(34, .36, a - .40, .055, .045, 1.0)
        s.trees.sort(key=lambda t: t[1])
        far = np.zeros_like(x)
        for cx, h in s.trees:
            j = min(max(int(cx / a * s.p.W), 0), s.p.W - 1)
            foot = float(np.interp(cx, x[0], hill[-1] if hill.ndim == 2 else hill)) + .02
            v = np.clip((y - (foot - h)) / h, 0, 1)
            tiers = 7 + int(h * 40); saw = 1 - (v * tiers) % 1
            ph = np.sin(x * 260 + cx * 90) * .10
            half = h * .185 * v ** .85 * (1 - .42 * saw + ph)
            t = smoothstep(.0022, -.0022, np.abs(x - cx - .018 * h * np.sin(v * 9 + cx * 40)) - half - .0011) * (y > foot - h) * (y < foot + .05)
            far = np.maximum(far, t)
        s.fir = np.maximum(m, far)

    def mist(s, u):
        """Mist drifting one way through the loop; two copies cross-fade so the end meets the start."""
        x, y = s.x, s.y
        if not hasattr(s, 'mf'):
            # one wide periodic-free field, sampled at a moving offset
            rng = np.random.RandomState(5); gh, gw = 48, 60
            s.mf = blur(rng.randn(gh * 8, gw * 8).astype(F32), 13); s.mf = s.mf / s.mf.std()
        from scipy.ndimage import map_coordinates
        def f(d):
            yy = (y - .50) * 900; xx = (x + .25 + d) * 115
            return map_coordinates(s.mf, [np.clip(yy, 0, 383) * .62, np.clip(xx, 0, 479)], order=1)
        w = .5 - .5 * np.cos(2 * np.pi * u)
        D = .34
        n = np.sqrt(w) * f(D * u) + np.sqrt(1 - w) * f(D * ((u + .5) % 1) + 1.2)
        band = 1.0 * np.exp(-((y - .822 - .016 * np.sin(x * 3)) / .034) ** 2) + .62 * np.exp(-((y - .734 + .010 * np.sin(x * 4 + 1)) / .015) ** 2) + .85 * smoothstep(.875, .95, y)
        return np.clip(band * (.60 + .46 * n), 0, 1) * s.hit

    def study(s, u=0.0):
        """u is the phase of the loop: 0 the finished picture, .5 the deepest dusk, 1 the picture again."""
        p = s.p; x, y = s.x, s.y; a = s.aspect
        d = .5 - .5 * np.cos(2 * np.pi * u)                      # how far the light has gone
        c = lambda h0, h1: lerp(np.array(rgb(h0), F32), np.array(rgb(h1), F32), d)
        # --- sky: slate, lilac, rose, pale gold on the ridge; warmer toward the sun at the right
        stops = [(-.05, c('#53658c', '#46547c')), (.16, c('#7f86a6', '#6b7299')), (.31, c('#b99fad', '#9d8aa6')),
                 (.44, c('#e3b29f', '#cf9c9c')), (.55, c('#f4c9a2', '#e8b296')), (.70, c('#f8d8b4', '#f0c3a2'))]
        yy = y - .055 + .31 * smoothstep(.22, 1.05, x / a) ** 1.15 * smoothstep(-.30, .34, y) - .030 * s.noise(.55, 3, seed=41)
        if s.tall:                                               # pale enough, all the way up, for a dark pen
            stops = [(-1.15, c('#7482a8', '#6a779e')), (-.62, c('#9ea3c0', '#9095b6')), (-.24, c('#c6b0be', '#b8a2b8')),
                     (.10, c('#e6baa9', '#d8a9a7')), (.42, c('#f4c9a2', '#e8b296')), (.70, c('#f8d8b4', '#f0c3a2'))]
            yy = y + .16 * (x / a - .4) - .050 * s.noise(.55, 3, seed=41)
        sky = np.zeros((p.H, p.W, 3), F32) + stops[0][1]
        for (y0, _), (y1, c1) in zip(stops, stops[1:]):
            sky = lerp(sky, np.broadcast_to(c1, sky.shape), smoothstep(y0, y1, yy))
        # a broken bank of cloud drawn out by the wind, lit from underneath by the sun that has gone
        n0, n1 = s.cloudn
        west = smoothstep(1.08, .84, x) * (not s.tall)                          # the cloud ends before the open sky begins
        lift = (np.exp(-((y - .205 + .05 * x) / .085) ** 2) * (.62 + .58 * smoothstep(.05, .60, x)) + .22 * np.exp(-((y - .40) / .030) ** 2) * smoothstep(.55, .2, x)) * west
        den = smoothstep(.10, 1.15, n0 * .62 * west + lift * 1.35 - .55) * west
        under = smoothstep(-.35, .85, (n0 - n1) * 1.5 + .25)
        dark = np.broadcast_to(c('#76749a', '#5e5e88'), sky.shape)
        glow = lerp(np.broadcast_to(c('#d79a94', '#b57e8b'), sky.shape), np.broadcast_to(c('#f6bd97', '#dc9187'), sky.shape), smoothstep(.05, .75, x))
        sky = lerp(sky, lerp(dark, glow, under), den * .88)
        # --- snow
        l = s.lit['9'] * .15 + s.lit['5'] * .85
        l = l * (1 - .42 * d) + s.lit['2.5'] * .42 * d
        f = s.form
        sun = lerp(np.broadcast_to(c('#cf7f7c', '#b06a7c'), sky.shape), np.broadcast_to(c('#ffd0a8', '#eda894'), sky.shape), smoothstep(.22, 1.0, .62 * f + .34 * s.relief + .09 * s.tex + .16 * smoothstep(2.2, 2.95, s.elev)))
        h_ = smoothstep(1.9, 2.9, s.elev)
        shade_ = lerp(np.broadcast_to(c('#7b7fa8', '#6d719c'), sky.shape), np.broadcast_to(c('#56629a', '#48548a'), sky.shape), h_)
        shade_ = shade_ * (.90 + .30 * f[..., None] + .10 * s.relief[..., None])
        snow = lerp(shade_, sun, l)
        snow = lerp(snow, snow * np.array([.80, .70, .74], F32), s.rock * .35)
        # --- the forest below, going blue with distance
        wd = np.clip(.45 + s.wood * 9, 0, 1)
        dist = 1 - s.easel
        wood = lerp(np.broadcast_to(c('#22343f', '#1e2c3b'), sky.shape), np.broadcast_to(c('#53625f', '#434f58'), sky.shape), smoothstep(.2, .95, wd))
        wood = lerp(wood, np.broadcast_to(c('#4f5f82', '#434f78'), sky.shape), smoothstep(.30, .95, dist) * .62)
        land = lerp(wood, snow, s.snow)
        m = s.mist(u)
        mc = lerp(np.broadcast_to(c('#a59db2', '#8c89a8'), sky.shape), np.broadcast_to(c('#e2b9a8', '#c79fa3'), sky.shape), smoothstep(.55, 1.65, x + .25 * (.75 - y)))
        land = lerp(land, mc, m * .86)
        S = lerp(sky, land, s.hit)
        # --- firs
        fir = lerp(np.broadcast_to(c('#17232b', '#141d29'), sky.shape), np.broadcast_to(c('#2b3a3a', '#222d36'), sky.shape), smoothstep(-.2, 1.6, s.noise(.02, 2, seed=61)))
        S = lerp(S, fir, s.fir)
        return np.clip(S, 0, 1).astype(F32)

def paint(p, s, k=1.0):
    S = s.study(0); H = s.H; k = k * H / p.H; one = np.ones_like(p.x)
    land = s.hit * (1 - s.fir); sky = 1 - s.hit; snow = s.snow * (1 - s.fir) ; wood = land * (1 - s.snow)
    p.strokes(one, blur(S, .02 * H), flow=s.arcs, size=.085 * k, length=5, pickup=0, dry=.35, thickness=.35, load=.85, name='lay-in')
    p.mass(sky, S, flow=s.arcs, sizes=(.058 * k, .030 * k, .015 * k), length=8, pickup=.55, soft=.18, jitter=.035, hue=.03, overshoot=.5, tol=.04, ctol=.12, name='sky')
    p.strokes(sky, S, flow=s.arcs, size=.017 * k, length=7, density=.35, pickup=.3, jitter=.05, hue=.045, thickness=1.5, ctol=.10, name='sky, broken colour')
    level = .05 * s.noise(.2, 2, seed=71)
    p.mass(wood, S, flow=level, sizes=(.030 * k, .014 * k, .007 * k), length=6, pickup=.45, jitter=.05, hue=.045, overshoot=.05, tol=.045, ctol=.11, name='forest')
    up = np.pi / 2 + .25 * s.noise(.04, 2, seed=72)
    p.strokes(wood * smoothstep(.68, .76, s.y) , S, flow=up, size=.0065 * k, length=2.2, density=.5, pickup=.2, jitter=.10, hue=.05, ctol=.14, name='timber')
    p.dry(.6)
    sf = np.where(s.coh > .25, s.fall, .6)
    p.mass(snow, S, flow=sf, sizes=(.026 * k, .013 * k, .0065 * k), length=5, pickup=.2, load=1.2, jitter=.035, hue=.03, marble=.5, overshoot=0, clip=.55, tol=.04, ctol=.10, thickness=1.9, name='snow')
    p.strokes(snow, S, flow=sf, size=.0042 * k, length=5, pickup=.15, refine=.05, ctol=.08, jitter=.02, thickness=1.4, name='drawing')
    hard = (s.hit < .03).astype(F32); wk = blur(hard, .006 * H) + 1e-4
    sc = blur(S * hard[..., None], .006 * H) / wk[..., None]; sc = np.where(hard[..., None] > 0, S, sc)
    edge = smoothstep(.01, .2, blur(s.hit, .008 * H)) * (s.hit < .5)
    spill = smoothstep(0, .05, blur(s.hit, .035 * H)) * (s.hit < .5)
    p.strokes(spill, sc, flow=s.arcs, size=.014 * k, length=4, pickup=0, clip=1, overshoot=0, refine=.035, jitter=.02, hue=.015, ctol=.2, name='sky back over the land')
    p.strokes(edge, sc, flow=along(blur(s.hit, .012 * H)), size=.011 * k, length=5, density=1.4, pickup=0, clip=1, overshoot=0, jitter=.02, hue=.015, ctol=.2, name='skyline')
    m = s.mist(0) * land
    p.strokes(smoothstep(.3, .6, m), S, flow=.03 * s.noise(.3, 2, seed=73), size=.018 * k, length=9, density=.55, pickup=.5, soft=.3, opacity=.8, jitter=.03, ctol=.12, name='mist')
    p.dry(.7)
    p.mass(s.fir, S, flow=up, sizes=(.022 * k, .010 * k), length=3, pickup=.1, jitter=.06, hue=.04, overshoot=0, clip=.75, tol=.05, thickness=.8, name='firs')
    p.strokes(s.fir, S, flow=.9 * s.noise(.012, 2, seed=74), size=.0055 * k, length=3, density=.6, pickup=.1, jitter=.10, hue=.05, clip=.8, thickness=1.2, name='boughs')
    lum = S @ LW; hi = smoothstep(.62, .82, lum) * smoothstep(.6, .95, snow) * smoothstep(.5, .9, s.lit['5'])
    p.strokes(hi, S, flow=sf, size=.010 * k, length=3, density=.55, pickup=.05, load=1.35, thickness=2.7, jitter=.025, hue=.02, ctol=.10, overshoot=0, name='lights')
