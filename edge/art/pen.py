"""Turn a pen-drawn typeface into the pen's path: every letter as the few strokes that would write it.

    python edge/art/pen.py <font.ttf> edge/public/hand.json

The font is "Nothing You Could Do" by Kimberly Geswein (SIL Open Font License 1.1). Each glyph is thinned to the line down
the middle of its ink, the line is cut into strokes at crossings, and the strokes are put in writing order.
hand.json holds, for each character, its advance and its strokes in thousandths of an em, y down from the baseline.
"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter1d, distance_transform_edt, label

PX = 320                                   # pixels to the em while tracing
NB = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]

def thin(a):
    """Zhang-Suen thinning."""
    a = np.pad(a, 2).astype(np.uint8); moved = True
    while moved:
        moved = False
        for step in (0, 1):
            n = [np.roll(a, (-dy, -dx), (0, 1)) for dy, dx in NB]; s = sum(n)
            t = sum((n[i] == 0) & (n[(i + 1) % 8] == 1) for i in range(8))
            c = (n[0] * n[2] * n[4] == 0) & (n[2] * n[4] * n[6] == 0) if step == 0 else (n[0] * n[2] * n[6] == 0) & (n[0] * n[4] * n[6] == 0)
            kill = (a == 1) & (s >= 2) & (s <= 6) & (t == 1) & c
            if kill.any(): a[kill] = 0; moved = True
    return a[2:-2, 2:-2]

def chains(sk):
    """Pixel paths between ends and crossings, and closed loops."""
    pts = set(zip(*np.nonzero(sk)))
    def near(p):
        out = [(p[0] + dy, p[1] + dx) for dy, dx in NB if (p[0] + dy, p[1] + dx) in pts]
        # a diagonal step is skipped when a square one leads to the same place
        return [q for q in out if not (q[0] != p[0] and q[1] != p[1] and ((q[0], p[1]) in pts or (p[0], q[1]) in pts))]
    nbs = {p: near(p) for p in pts}; nodes = {p for p in pts if len(nbs[p]) != 2}; used, out = set(), []
    def walk(p, q):
        path = [p, q]; used.add((p, q)); used.add((q, p))
        while q not in nodes:
            nxt = [r for r in nbs[q] if (q, r) not in used]
            if not nxt: break
            p, q = q, nxt[0]; path.append(q); used.add((p, q)); used.add((q, p))
        return path
    for p in sorted(nodes):
        if not nbs[p]: out.append([p, p])
        for q in nbs[p]:
            if (p, q) not in used: out.append(walk(p, q))
    for p in sorted(pts - nodes):
        for q in nbs[p]:
            if (p, q) not in used: out.append(walk(p, q))
    return out

def heading(c, at_end, k):
    a = np.array(c[-1] if at_end else c[0], float); b = np.array(c[max(-len(c), -k)] if at_end else c[min(len(c) - 1, k)], float)
    v = a - b; return v / (np.hypot(*v) + 1e-6)

def join(cs, w):
    """Drop burrs, then let the pen carry straight on through each crossing."""
    ends = lambda cs: [e for c in cs for e in (c[0], c[-1])]
    def close(a, b): return abs(a[0] - b[0]) + abs(a[1] - b[1]) <= 2
    while True:
        E = ends(cs); free = lambda e: sum(close(e, f) for f in E) == 1
        burr = [c for c in cs if len(c) < 1.1 * w and free(c[0]) != free(c[-1])]
        if not burr or len(cs) == 1: break
        cs.remove(min(burr, key=len))
    while True:
        best = None
        for i, a in enumerate(cs):
            for j, b in enumerate(cs):
                if i >= j: continue
                for ea in (0, 1):
                    for eb in (0, 1):
                        if close(a[-1 if ea else 0], b[-1 if eb else 0]):
                            k = int(1.2 * w); s = float(heading(a, ea, k) @ heading(b, eb, k))
                            if s < -.55 and (best is None or s < best[0]): best = (s, i, j, ea, eb)
        if best is None: return cs
        _, i, j, ea, eb = best; a = cs[i] if ea else cs[i][::-1]; b = cs[j][::-1] if eb else cs[j]
        cs = [c for k, c in enumerate(cs) if k not in (i, j)] + [a + b]

def glyph(font, ch):
    adv = font.getlength(ch); pad = PX // 2
    im = Image.new('L', (int(adv) + 2 * pad, 3 * PX)); ImageDraw.Draw(im).text((pad, 2 * PX), ch, font=font, fill=255, anchor='ls')
    if not im.getbbox(): return adv, [], []
    l, t, right, low = im.getbbox(); l -= 3; t -= 3; ink = np.asarray(im.crop((l, t, right + 3, low + 3))) > 127
    dist = distance_transform_edt(ink); sk = thin(ink); widths = dist[sk > 0]; w = 2 * float(np.median(widths)); strokes = []
    parts, count = label(ink, np.ones((3, 3)))
    for lab in range(1, count + 1):
        part = parts == lab; own = sk * part; ys, xs = np.nonzero(part)
        if max(np.ptp(ys), np.ptp(xs)) < 2.2 * w:            # a dot, or a comma's tail
            c = [(ys.min() + w / 2, xs[ys.argmin()]), (max(ys.max() - w / 2, ys.min() + w / 2 + 1), xs[ys.argmax()])]
            strokes.append((1, np.array(c, float))); continue
        for c in join(chains(own), w):
            P = np.array(c, float); closed = np.hypot(*(P[0] - P[-1])) < 3 and len(P) > 3 * w
            if closed: k = int(P[:, 0].argmin()); P = np.vstack([P[k:], P[1:k + 1]])
            elif P[0] @ (1, .8) > P[-1] @ (1, .8): P = P[::-1]
            P = gaussian_filter1d(P, .28 * w, axis=0, mode='nearest')
            d = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; n = max(2, int(d[-1] / (.062 * PX)) + 1)
            strokes.append((0, np.c_[np.interp(np.linspace(0, d[-1], n), d, P[:, 0]), np.interp(np.linspace(0, d[-1], n), d, P[:, 1])]))
    strokes.sort(key=lambda s: (s[0], s[1][:, 1].min()))
    k = 1000 / PX
    return adv, [[[round((x + l - pad) * k), round((y + t - 2 * PX) * k)] for y, x in P] for _, P in strokes], list(widths)

# How a hand writes each letter, in terms of the traced lines: every inner list is one pull of the pen, a minus sign runs
# a line backwards. "loop" starts a round letter at its top and goes left; "split" cuts a line where another one meets it.
ORDER = {'K': [[1], [-3, 2]], 'R': [[1], [3, 2]], 'b': [[2], [1]], 'f': [[3, 2], [1]], 'k': [[1], [2, 3]], 'm': [[1], [2, 3], [4, 5]],
         'r': [[-1]], 'w': [[1, 2, 3]], 'y': [[2], [1]], 'a': 'loop', 'g': 'loop', 'q': 'loop'}

def written(ch, lines):
    top = lambda s: min(range(len(s)), key=lambda i: s[i][1])
    meet = lambda s, p: min(range(len(s)), key=lambda i: (s[i][0] - p[0]) ** 2 + (s[i][1] - p[1]) ** 2)
    left = lambda s: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(s, s[1:] + s[:1])) < 0      # turns to the left, as a hand does
    how = ORDER.get(ch)
    if how == 'loop':
        s = lines[0] if lines[0][-1][1] > lines[0][0][1] or ch != 'g' else lines[0][::-1]
        t = top(s); return [s[:t + 1][::-1], s[t:]]
    if ch == 'p': s = lines[0]; t = round(.46 * len(s)); return [s[t:], s[:t + 1][::-1]]
    if ch == 't': bar, line, stem = lines; m = meet(line, stem[-1]); return [stem + line[m:], bar + line[:m + 1][::-1]]
    if ch == 'F': foot, arm = lines; m = meet(foot, arm[0]); return [arm[::-1] + foot[:m + 1][::-1], foot[m:]]
    if ch in 'oO0' and not left(lines[0]): return [lines[0][::-1]]
    if ch == 'e':
        s = lines[0]; m = min(range(3, len(s) - 3), key=lambda i: (s[i][0] - s[0][0]) ** 2 + (s[i][1] - s[0][1]) ** 2)
        return lines if left(s[:m + 1]) else [s[:m + 1][::-1] + s[m + 1:]]
    if not how: return lines
    return [sum((lines[abs(i) - 1][::-1] if i < 0 else lines[abs(i) - 1] for i in pull), []) for pull in how]

def dense(strokes):
    return np.vstack([np.c_[np.interp(np.linspace(0, len(s) - 1, 8 * len(s)), range(len(s)), np.array(s)[:, 0]), np.interp(np.linspace(0, len(s) - 1, 8 * len(s)), range(len(s)), np.array(s)[:, 1])] for s in strokes])

def trace(ch): return glyph(ImageFont.truetype(sys.argv[1], PX), ch)

if __name__ == '__main__':
    from multiprocessing import Pool
    out, ws = {}, []; chars = [chr(c) for c in range(32, 127)]
    with Pool(8) as pool: traced = pool.map(trace, chars, chunksize=4)
    for ch, (adv, st, w) in zip(chars, traced):
        out[ch] = [round(adv * 1000 / PX), st]; ws += w
    # The font's k is a small capital, which misreads in an address: give it the tall stem of the h.
    stem = max(out['h'][1], key=lambda s: max(p[1] for p in s) - min(p[1] for p in s))
    out['k'] = [520, [stem, [[395, -372], [345, -358], [290, -325], [235, -285], [178, -236]], [[178, -236], [225, -205], [280, -145], [335, -85], [398, -30]]]]
    x, y = out['.'][1][0][0]; out['.'] = [out['.'][0] + 40, [[[x + 10, y - 4], [x + 30, y + 14], [x + 12, y + 16], [x + 26, y - 2]]]]     # a full stop must be seen in an address
    for ch in out: out[ch][1] = written(ch, out[ch][1]) if out[ch][1] else []
    # It has no kerning either: set each pair so the nearest ink of the two letters is about one small gap apart.
    letters = [c for c in chars if c.isalpha() and out[c][1]]; ink = {c: dense(out[c][1]) for c in letters}; kern = {}
    for a in letters:
        for b in letters:
            A, B = ink[a], ink[b]; near = np.abs(A[:, None, 1] - B[None, :, 1]) < 70
            gap = (B[None, :, 0] + out[a][0] - A[:, None, 0])[near].min() if near.any() else 95
            k = int(np.clip(95 - gap, -130, 40))
            if abs(k) >= 10: kern[a + b] = k
    json.dump({'kern': kern, 'nib': round(2000 / PX * float(np.median(ws))), 'glyphs': out}, open(sys.argv[2], 'w'), separators=(',', ':'))
    print('kerned pairs', len(kern), 'nib', round(2000 / PX * float(np.median(ws))), 'strokes', sum(len(g[1]) for g in out.values()))
