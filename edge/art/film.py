"""Paint the still once, remember every stroke, then lay the same strokes under each moment of the light.

film.py <moments> <jobs> wide|tall writes still.png, its relief for soak.py, and frames/ (or the -tall names).
"""
import sys, os
from sisters import *
from multiprocessing import Pool
from PIL import Image
N, JOBS, SHAPE = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
TAG = '' if SHAPE == 'wide' else '-tall'
SIZE, UNIT, BOX = ((W, H), None, CROP) if SHAPE == 'wide' else ((TALL['W'], TALL['H']), TALL['U'], TALL['CROP'])
def canvas(tape=False):
    p = Painting(*SIZE, seed=4, ground='#8a5f45', tape=tape, log=False)
    if UNIT:                                                     # the engine scales paint and weave by canvas height
        p.px = 1.15 * UNIT / 1000; p.tooth = canvas_weave(p.H, p.W, 3.6 * p.px, np.random.default_rng(4))
    return p
def crop(p, name):
    p.save(name + '.full.png', gloss=GLOSS)
    im = Image.open(name + '.full.png').convert('RGB').crop(BOX)
    im.save(name + '.tmp.png'); os.replace(name + '.tmp.png', name + '.png'); os.remove(name + '.full.png')
def frame(i):
    q = canvas(); q.replay(TAPE, SC.study(i / N)); crop(q, f'frames{TAG}/{i:04d}'); return i
if __name__ == '__main__':
    os.makedirs('frames' + TAG, exist_ok=True)
    p = canvas('full'); SC = Scene(p, UNIT); paint(p, SC); crop(p, 'still' + TAG)
    np.savez_compressed(f'relief{TAG}.npz', h=p.h.astype(np.float16), t=p.tooth.astype(np.float16), unit=SC.H, crop=BOX)
    TAPE = list(p.tape); print('still', p.n_strokes, flush=True)
    if N:
        SC.p = type('P', (), dict(W=p.W, H=p.H, seed=p.seed))(); SC.p.noise = p.noise.__func__.__get__(SC.p)
        SC.noise = lambda scale, octaves, seed: SC.p.noise(scale * SC.H / SC.p.H, octaves, seed=seed)
        with Pool(JOBS, maxtasksperchild=4) as pool:
            for k, i in enumerate(pool.imap_unordered(frame, range(N)), 1): print(k, i, flush=True)
