"""Make a project's picture ready for the page: the right size, no hidden data, and quiet enough to sit under the painting.

    picture.py <any image> <name> [as-is]    writes edge/work/<name>.avif

Light pictures (scans, white screenshots) are warmed and dimmed a little, since full white glares on the dark ground. Dark
ones are left alone, and a chart drawn on the page's own colour, #111b23, will look drawn on the page. "as-is" skips the
toning. Only the pixels are kept: camera, place and author details in the original never reach the site.
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

source, name = sys.argv[1:3]
if not re.fullmatch(r"[a-z0-9-]+", name):
    raise SystemExit("Name it in lower-case letters, digits and hyphens")
im = ImageOps.exif_transpose(Image.open(source))
if im.mode in ("RGBA", "LA", "P"):
    im = im.convert("RGBA")
    im = Image.alpha_composite(Image.new("RGBA", im.size, "#111b23"), im)
im = im.convert("RGB")
im.thumbnail((1800, 2000), Image.LANCZOS)
a = np.asarray(im).astype("f4") / 255
if a.mean() > .4 and "as-is" not in sys.argv[3:]:
    sepia = a @ np.array([[.393, .349, .272], [.769, .686, .534], [.189, .168, .131]], "f4")
    a = np.clip(.8 * a + .2 * sepia, 0, 1) * .84
out = Path(__file__).resolve().parents[1] / "work" / f"{name}.avif"
out.parent.mkdir(exist_ok=True)
Image.fromarray((a * 255 + .5).astype("u1")).save(out, quality=80, subsampling="4:4:4", speed=4)
print(f"{out.name}: {im.width} x {im.height}, {out.stat().st_size // 1024} KB")
