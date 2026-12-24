"""48 painted moments -> a ten-second loop with no seam. Strokes never move, so blending neighbours only blends colour.

encode.py <frames> <out.mp4> [crf]

A compressor keeps redrawing fine brush texture a little differently, which reads as flicker and jumps where the loop
joins. So the first moment is compressed alone, and every frame is then that same compressed canvas plus the change
in its light: one texture from beginning to end, and a last frame that meets the first.
"""
import subprocess
import sys
from pathlib import Path
import numpy as np
from PIL import Image

src, out, crf = Path(sys.argv[1]), sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "23"
FRAMES = 240  # at 24 a second: how long the light takes to go and come back
moments = [np.asarray(Image.open(p).convert("RGB")).astype(np.int16) for p in sorted(src.glob("*.png"))]
h, w, _ = moments[0].shape
EXACT = ":flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp"
raw = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", "24"]


def encode(frames, path):
    x264 = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", *raw, "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv" + EXACT + ",format=yuv420p",
                             "-c:v", "libx264", "-preset", "slow", "-tune", "film", "-crf", crf, "-x264-params", "keyint=infinite:scenecut=0",
                             "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-movflags", "+faststart", "-an", path], stdin=subprocess.PIPE)
    for f in frames:
        x264.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
    x264.stdin.close()
    if x264.wait():
        sys.exit("ffmpeg failed")


def canvas(path):
    data = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, "-vf", "scale=in_color_matrix=bt709:in_range=tv" + EXACT, "-frames:v", "1",
                           "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(data, np.uint8).reshape(h, w, 3).astype(np.int16)


def light(base):
    for i in range(FRAMES):
        at = i * len(moments) / FRAMES; a = int(at); t = round((at - a) * 64)
        yield base + ((moments[a] * (64 - t) + moments[(a + 1) % len(moments)] * t + 32) >> 6) - moments[0]


encode([moments[0]], out)
encode(light(canvas(out)), out)
