# parkerkoppenjan.dev

[My homepage](https://parkerkoppenjan.dev). The background is an oil painting of the Three Sisters in Oregon, made in code from elevation data.

[![The homepage](docs/homepage.jpg)](https://parkerkoppenjan.dev)

The view is from the northwest on a winter evening, painted in about 52,000 simulated brush strokes. Over ten minutes, the warm light fades through dusk into cool moonlight. This preview shows the change in ten seconds.

![Sunset fading to moonlight over the Three Sisters](docs/light.webp)

My name and contact details are drawn as pen strokes, in roughly the order you'd write them. The ink spreads into the grooves of the paint. There's real text underneath, so you can still select and copy it.

As you scroll down, the brush runs dry. My projects hang from the bare canvas on two steel nails. The light shifts across the glossy paper as you scroll.

![An interactive sample of Pixel Research Server pinned to the canvas below the painting](docs/projects.jpg)

The rest is plain HTML, CSS and JavaScript on a Cloudflare Worker. The [status page](https://parkerkoppenjan.dev/status) charts my home server.

## Running it

With Python 3 and Node 24:

```bash
python3 cloud/build.py
node cloud/preview.mjs    # http://127.0.0.1:18090/
```

You don't need to repaint anything to run the site. If you want to, the code is in `edge/art`: `render.sh` redoes the whole picture in about 40 minutes and needs ffmpeg and [Procedural Art](https://dogum.github.io/procedural-art/), which handles the terrain and the brush simulation.

## License and credits

Elevation data is from the U.S. Geological Survey, via [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). The handwriting is traced from Nothing You Could Do by Kimberly Geswein.

The code is under the [MIT license](LICENSE). The fonts and the traced handwriting keep their own, in [FONTS-LICENSE.txt](FONTS-LICENSE.txt).
