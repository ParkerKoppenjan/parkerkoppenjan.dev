"""The nails that hold the projects' pictures to the canvas.

    print.py <public folder> [room.hdr]

Writes the steel nails and their shadows (nails.webp), reflected light (coating.webp),
stationary paper grain (grain.webp) and the curve of the print (bow.webp). The steel
and satin reflect the same Poly Haven panorama (CC0), fetched if not supplied.
"""
import re, sys, tempfile, urllib.request
from multiprocessing import Pool
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOM = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/artist_workshop_1k.hdr'
PX, SS, SPAN = 160, 2, 3.6                                  # one nail's frame, samples across a pixel, frame in head radii
norm = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def panorama(path):
    """A Radiance .hdr file as linear light, 512 x 256."""
    raw = open(path, 'rb').read(); m = re.search(rb'\n\n-Y (\d+) \+X (\d+)\n', raw); h, w = int(m[1]), int(m[2]); i = m.end()
    out = np.zeros((h, 4, w), np.uint8)
    for y in range(h):
        i += 4
        for c in range(4):
            x = 0
            while x < w:
                k = raw[i]
                if k > 128: out[y, c, x:x + k - 128] = raw[i + 1]; x += k - 128; i += 2
                else: out[y, c, x:x + k] = np.frombuffer(raw, np.uint8, k, i + 1); x += k; i += k + 1
    e = out[:, 3].astype(int); lin = out[:, :3].transpose(0, 2, 1) * np.where(e > 0, 2.0 ** (e - 136), 0)[..., None]
    return lin.reshape(256, h // 256, 512, w // 512, 3).mean((1, 3))


def directions(yaw):
    lat, lon = np.meshgrid(np.pi / 2 - (np.arange(256) + .5) / 256 * np.pi, (np.arange(512) + .5) / 512 * 2 * np.pi + yaw, indexing='ij')
    return np.stack([np.cos(lat) * np.sin(lon), np.sin(lat), np.cos(lat) * np.cos(lon)], -1), np.cos(lat)      # y up, z out of the wall


def look(env, yaw, d):
    u = (np.arctan2(d[..., 0], d[..., 2]) - yaw) / (2 * np.pi) % 1 * 512 - .5; v = np.arccos(np.clip(d[..., 1], -1, 1)) / np.pi * 256 - .5
    return np.stack([ndi.map_coordinates(env[..., c], [v, u], order=1, mode='grid-wrap') for c in range(3)], -1)


def facing(env):
    """Turn the room until its light comes from the left of the wall."""
    lum = env.mean(-1); lum = np.minimum(lum, np.percentile(lum, 99.7)); best = None
    for yaw in np.radians(np.arange(0, 360, 10)):
        d, area = directions(yaw); w = lum * area * np.maximum(d[..., 2], 0); mean = (d * w[..., None]).sum((0, 1)) / w.sum()
        score = -mean[0] + .4 * mean[1]
        if best is None or score > best[0]: best = (score, yaw)
    return best[1]


def nail(job):
    env, yaw, seed = job; rng = np.random.default_rng(seed); n = PX * SS; px = SPAN / n
    x, y = np.meshgrid((np.arange(n) + .5) * px - 1.35, 1.35 - (np.arange(n) + .5) * px)
    soft = lambda s: (lambda g: g / g.std())(ndi.gaussian_filter(rng.normal(size=(n, n)), s / px))
    a = np.arctan2(y, x); rim = 1 + sum(rng.normal(0, .0035) * np.cos(k * a + rng.uniform(0, 7)) for k in range(2, 7))    # cut from wire: never quite round
    # A stamped edge has small flats and nicks. Carry those through to the reflection.
    rim += .004 * soft(.055)
    r = np.hypot(x, y) / rim
    edge = np.clip((r - .943) / .057, 0, 1); high = .136 - .054 * (1 - np.sqrt(np.maximum(1 - edge ** 2, 0)))               # a worn, rounded edge
    high = high + .009 * soft(.42) + .0015 * soft(.13) + x * rng.normal(0, .03) + y * rng.uniform(-.05, -.02)            # and a face not quite true
    gy, gx = np.gradient(high, px); N = norm(np.stack([-gx, gy, np.ones_like(x)], -1)); head = r < 1
    p = np.stack([x, y, high], -1)[head]; N = N[head]; col = np.zeros_like(N); rays = 256
    white = falling(env, yaw)
    rough = (.165 + .035 * np.clip(soft(.25), -1, 1.5))[head][:, None]
    sight = norm(np.array([0, 0, 9.]) - p * [1, 1, 0])
    for _ in range(rays):
        m = norm(N + rough * rng.normal(0, .55, N.shape)); c = (sight * m).sum(-1, keepdims=True); d = 2 * c * m - sight
        seen = look(env, yaw, d); wall = d[:, 2:] < .02
        col += np.where(wall, .55 * white, seen) * (np.array([.56, .55, .53]) + .44 * (1 - np.clip(c, 0, 1)) ** 5) / rays
    # The paper: light arriving from each part of the room, less what the head stands in the way of.
    dirs, area = directions(yaw); w = env.mean(-1) * area * np.maximum(dirs[..., 2], 0); w = (w / w.sum()).ravel()
    lit = np.zeros((n, n)); picks = rng.choice(len(w), 700, p=w)
    for d in dirs.reshape(-1, 3)[picks]:
        block = np.zeros((n, n), bool)
        for z in (.01, .045, .08, .12): block |= np.hypot(x + d[0] / d[2] * z, y + d[1] / d[2] * z) < .985
        lit += ~block / 700
    shade = 1 - ndi.gaussian_filter(lit, .018 / px)
    out = np.zeros((n, n, 4)); out[..., :3] = np.array([34, 28, 38]) / 255; out[..., 3] = np.clip(shade, 0, 1) * .80 * smooth(0, .5, np.minimum.reduce([x + 1.35, SPAN - 1.35 - x, 1.35 - y, y + SPAN - 1.35]))
    col = col / white.mean() * .68                                                                            # exposed so that the paper is white
    col = np.clip(col * (1 + col / 6) / (1 + col), 0, 1) ** (1 / 2.2) * 1.12
    out[head, :3] = np.clip(col, 0, 1); out[head, 3] = 1
    out[..., :3] *= out[..., 3:]; out = out.reshape(PX, SS, PX, SS, 4).mean((1, 3)); out[..., :3] /= np.maximum(out[..., 3:], 1e-4)
    return out


def falling(env, yaw):
    """The light falling on a white wall there."""
    d, area = directions(yaw); w = area * np.maximum(d[..., 2], 0)
    return (env * w[..., None]).sum((0, 1)) / w.sum()


def bow():
    """Neutral red keeps x fixed. Green lifts the centre, falling to zero displacement at both ends."""
    x = np.linspace(-1, 1, 256)
    channels = np.full((2, x.size, 3), 128, dtype=np.uint8)
    channels[:, :, 1] = np.rint(128 + 127 * np.maximum(0, 1 - (1.06 * x) ** 2))
    return Image.fromarray(channels)


def grain():
    """A small stationary tile of photographic grain, independent of the moving light."""
    levels = np.random.default_rng(37).normal(17, 8, (128, 128))
    return Image.fromarray(np.clip(levels, 0, 255).astype(np.uint8))


def coating(env, yaw):
    """Reflect the workshop in bowed satin paper. Extra height lets the eye move vertically."""
    y, x = np.mgrid[-.72:.72:576j, -.6:.6:480j]
    # The parabolic cross-section tilts the surface normals towards either edge.
    # Cast the eye ray back into the room, with a slight off-axis view.
    normal = norm(np.stack([.38 * x - .10 - .16 * y, -.10 + .16 * x, np.ones_like(x)], -1))
    eye = norm(np.stack([.13 - x, y - .10, np.full_like(x, 1.15)], -1))
    ray = 2 * (eye * normal).sum(-1, keepdims=True) * normal - eye
    # Satin scatters a broad wash of light with a narrower reflection on top.
    room = np.minimum(env, 12)
    diffuse = ndi.gaussian_filter(room, (10, 10, 0))
    specular = ndi.gaussian_filter(room, (3.4, 6, 0))
    light = look(.24 * diffuse + .76 * specular, yaw, ray)
    gloss = 8 + 236 * light / (light + 4.4)
    # A faint, sharper reflection in the clear coat. Keep the dark areas untouched.
    glint = look(ndi.gaussian_filter(room, (1.6, 2.4, 0)), yaw, ray)
    gloss += 62 * glint ** 2 / (glint ** 2 + 4.5 ** 2)
    return Image.fromarray(np.clip(np.rint(gloss), 0, 255).astype(np.uint8))


if __name__ == '__main__':
    path = sys.argv[2] if len(sys.argv) > 2 else urllib.request.urlretrieve(ROOM, tempfile.mkdtemp() + '/room.hdr')[0]
    env = panorama(path); yaw = facing(env) + np.radians(22)     # turned on a little, until the steel catches the window
    env = env / falling(env, yaw) * falling(env, yaw).mean()                                                                # white balance on the paper
    with Pool(2) as pool:
        pair = np.concatenate(pool.map(nail, [(env, yaw, 5), (env, yaw, 23)]), 1)
    Image.fromarray((np.clip(pair, 0, 1) * 255 + .5).astype(np.uint8)).save(sys.argv[1] + '/nails.webp', quality=92, method=6)
    coating(env, yaw).save(sys.argv[1] + '/coating.webp', quality=93, method=6)
    bow().save(sys.argv[1] + '/bow.webp', lossless=True)
    grain().save(sys.argv[1] + '/grain.webp', quality=80, method=6)
