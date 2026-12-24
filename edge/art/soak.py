"""How far ink creeps at each point of this canvas, from the painting's own relief: white in the grooves, dark on ridges.

home.css lays this over the stain under the handwriting, in the picture's own box, before the stain's edge is hardened. So
wet ink runs out along the grooves between brush marks and stops at the paint that stands up. It never touches the letters.
    soak.py <relief.npz> <out.avif> wide|tall
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur

src, out, shape = sys.argv[1:]
z = np.load(src); h, weave, px = z['h'].astype('f4'), z['t'].astype('f4'), int(z['unit']) / 1000
x0, y0, x1, y1 = (int(v) for v in z['crop']); hi, wd = y1 - y0, x1 - x0
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
ground = blur(h, .6 * px) + .5 * px * weave * np.exp(-h / (1.6 * px))
felt = ground - blur(ground, 5 * px); felt = felt / (blur(felt ** 2, 45 * px) ** .5 + 1e-3)
creep = .10 + .90 * step(.9, -.9, felt)
box, size = ((round(.30 * wd), 0, wd, round(.70 * hi)), (1344, 756)) if shape == 'wide' else ((0, 0, wd, round(.75 * hi)), (720, 1200))
im = Image.fromarray((creep * 255).astype('u1')).crop((x0, y0, x1, y1)).crop(box).resize(size, Image.LANCZOS)
im.save(out, quality=42, speed=4); print(out.split('/')[-1], round(float(np.asarray(im).mean()) / 255, 2))
