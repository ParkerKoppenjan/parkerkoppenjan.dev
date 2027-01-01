"""Build public assets from the explicit allowlist; never walks research data or secrets.

Text goes into assets.mjs. Fonts, pictures and the film are uploaded beside it as binary modules, so the
Worker holds them as ready bytes and never spends its small CPU allowance decoding base64.
"""
import hashlib
import html
import json
import math
import random
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = "edge/public/"
PAGES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/status": ("status.html", "text/html; charset=utf-8"),
}
TEXT = {
    "arrow.svg": "image/svg+xml", "hand.svg": "image/svg+xml",
    "home.css": "text/css", "home.js": "text/javascript", "sample.css": "text/css", "sample.js": "text/javascript", "favicon.svg": "image/svg+xml",
    # The status page keeps its own copies: the console's activity.js and activity.css are an older variant.
    "tokens.css": "text/css", "status.css": "text/css", "activity.css": "text/css",
    "activity.js": "text/javascript", "status.js": "text/javascript", "seen.js": "text/javascript",
}
BINARY = {
    "caslon.woff2": "font/woff2", "plex-sans.woff2": "font/woff2", "plex-mono.woff2": "font/woff2",
    "space-grotesk.woff2": "font/woff2", "space-mono-400.woff2": "font/woff2", "space-mono-700.woff2": "font/woff2",
    "doto.woff2": "font/woff2",
    "three-sisters.avif": "image/avif", "three-sisters-1600.avif": "image/avif", "three-sisters.jpg": "image/jpeg",
    "three-sisters-tall.avif": "image/avif", "three-sisters-tall.jpg": "image/jpeg", "three-sisters-tall.mp4": "video/mp4",
    "three-sisters.mp4": "video/mp4", "creep.avif": "image/avif", "creep-tall.avif": "image/avif",
    "foot.avif": "image/avif", "foot-tall.avif": "image/avif", "linen.avif": "image/avif", "linen-creep.avif": "image/avif", "nails.webp": "image/webp", "coating.webp": "image/webp", "grain.webp": "image/webp", "bow.webp": "image/webp",
}
STAMPED = {"image/avif", "image/webp", "video/mp4"}  # the JPEGs and fonts keep plain names: link previews and preloads point at them
MARK = "<!-- selected-work -->"
MORE = '    <a class="more" href="#projects">Projects<svg viewBox="0 0 22 11" aria-hidden="true"><path d="M1.5 1.2C5 4 8.4 6.9 11.2 9.8C13.7 6.7 17 3.6 20.6 .9"/></svg></a>\n'
PLAIN = str.maketrans("‘’“”–", "''\"\"-")  # what the pen writes for typeset marks; the words themselves keep them
WEIGHT = {"title": 1.22, "note": 1.12}  # on the bare canvas, beside its size in the letters
NIB = 68  # thousandths of the letter size
FULL = 6  # projects shown with their sentence and picture; older ones become a line in a list
PICTURES = "edge/work/"
LIMIT = 16_000_000  # our own ceiling: Workers accepts 64 MiB, free plan included, but a small Worker starts faster


def frame(data):
    """Width and height of an AVIF, read from its own header, so the page can hold the picture's place while it loads."""
    at = data.find(b"ispe")
    if data[4:12] != b"ftypavif" or at < 0:
        raise ValueError("Project pictures must be AVIF; make them with edge/art/picture.py")
    return int.from_bytes(data[at + 8:at + 12], "big"), int.from_bytes(data[at + 12:at + 16], "big")


def address(path, data):
    """Where a picture or film is served. Browsers keep these for good, so the address carries a fingerprint of the
    contents: a changed file gets a new one and shows at once."""
    stem, kind = path.rsplit(".", 1)
    return f"/{stem}-{hashlib.sha256(data).hexdigest()[:8]}.{kind}"


def addressed(text):
    """Point a page or script at the painting, its film and its relief under their fingerprinted addresses."""
    for name, mime in BINARY.items():
        if mime in STAMPED and "/" + name in text:
            text = re.sub(rf"(?<=[\"'( ])/{re.escape(name)}(?=[\"') ])", address(name, (ROOT / PUBLIC / name).read_bytes()), text)
    return text


def selected_work(projects, pictures=None):
    """The section for real projects, or nothing at all: no heading, no placeholder. In the order of the file, newest
    first: the first six in full, the rest a line each."""
    pictures = pictures or ROOT / PICTURES
    if not isinstance(projects, list):
        raise ValueError("projects.json must hold a list")
    full, older = [], []
    nails = '<i class="nail"></i><i class="nail"></i>'
    for p in projects:
        if set(p) - {"title", "url", "summary", "kind", "year", "picture", "live", "alt"} or not all(str(p.get(k, "")).strip() for k in ("title", "summary")):
            raise ValueError("Each project needs title and summary; url, kind, year, picture or live, and alt are optional")
        if "url" in p and (not p["url"].startswith(("https://", "/")) or p["url"].startswith("//")):
            raise ValueError("Project links must be https or a path on this site")
        e = {k: html.escape(str(v)) for k, v in p.items()}
        title, picture = f'<a href="{e["url"]}" data-pen="{{}}">{e["title"]}</a>' if "url" in p else f'<span data-pen="{{}}">{e["title"]}</span>', ""
        if "live" in p:  # a working sample in place of a picture: our own page fragment, edge/work/<name>.html
            if not re.fullmatch(r"[a-z0-9-]+", str(p["live"])) or not str(p.get("alt", "")).strip() or "picture" in p:
                raise ValueError("A live sample is named in lower-case letters, digits and hyphens, needs alt text, and takes the place of a picture")
            sample = (pictures / f'{p["live"]}.html').read_text(encoding="utf-8")
            picture = (f'        <div class="picture live" role="group" aria-label="{e["alt"]}">'
                       f'<div class="paper"><div class="sheet">{sample}</div></div>{nails}</div>\n')
        if "picture" in p:
            if not re.fullmatch(r"[a-z0-9-]+", str(p["picture"])) or not str(p.get("alt", "")).strip():
                raise ValueError("A picture is named in lower-case letters, digits and hyphens, and needs alt text that says what it shows")
            data = (pictures / f'{p["picture"]}.avif').read_bytes()
            w, h = frame(data)
            tag, link = ("a", f' href="{e["url"]}" tabindex="-1"') if "url" in p else ("span", "")
            picture = (f'        <{tag} class="picture"{link}><span class="paper"><img src="{address(f'work/{p["picture"]}.avif', data)}" width="{w}" height="{h}" '
                       f'loading="lazy" decoding="async" alt="{e["alt"]}"></span>{nails}</{tag}>\n')
        note = ", ".join(e[k] for k in ("kind", "year") if e.get(k))
        note = f'<small data-pen="note">{note}</small>' if note else ""
        if len(full) < FULL:
            full.append(f'      <li>\n        <div class="note"><h2>{title.replace("{}", "title", 1)}</h2><p data-pen="note">{e["summary"]}</p>{note}</div>\n{picture}      </li>\n')
        else:
            older.append(f'      <li>{title.replace("{}", "note", 1)}{note}</li>\n')
    if not full:
        return ""
    return ('<section class="work" id="projects" aria-label="Projects">\n    <ol class="full">\n' + "".join(full) + "    </ol>\n"
            + ('    <ol class="older">\n' + "".join(older) + "    </ol>\n" if older else "") + "  </section>")


def handwrite(text, hand):
    """Draw the words of every element marked data-pen as pen strokes, in writing order.

    The words stay in the page as ordinary text, unseen under the ink, so links, copying, find and screen readers
    work as before. home.js only replays the strokes; without it the ink is simply there.
    One pen wrote all of it, so its line is heavier for its size in the smaller words.
    """
    glyphs, rng = hand["glyphs"], random.Random(7)

    def stroke(points, wide=1.0):
        """One pull of the pen as short pieces, each as wide as the pressure on it: heavier going down than up,
        a little pool where the nib lands, thin where it leaves."""
        a, *rest = points
        if len(rest) < 2:
            return f'<g><path stroke-width="{NIB * wide:.0f}" d="M{a[0]} {a[1]}L{rest[0][0]} {rest[0][1]}"/></g>'
        ends = [((p[0] + q[0]) // 2, (p[1] + q[1]) // 2) for p, q in zip(rest, rest[1:])][:-1] + [rest[-1]]
        steps = [math.dist(p, q) for p, q in zip([a] + ends, ends)]
        total, done, at, drift, pieces = sum(steps) or 1, 0, a, rng.uniform(-.08, .08), []
        for control, end, step in zip(rest, ends, steps):
            down = (end[1] - at[1]) / (step or 1)
            press = 1 + drift + .20 * down + .22 * max(0, 1 - done / 60) - .45 * max(0, 1 - (total - done - step / 2) / 110)
            width = round(NIB * wide * press / 14) * 14
            if not pieces or pieces[-1][0] != width:
                pieces.append((width, [f"M{at[0]} {at[1]}q"]))
            # SVG relative quadratics store the same integer points with smaller
            # numbers. A minus sign already separates consecutive coordinates.
            pieces[-1][1].append(f"{control[0] - at[0]} {control[1] - at[1]} {end[0] - at[0]} {end[1] - at[1]} ")
            at, done = end, done + step
        paths = "".join(f'<path stroke-width="{w}" d="{"".join(d).strip()}"/>' for w, d in pieces)
        return "<g>" + paths.replace(" -", "-") + "</g>"

    def word(w, link, wide, more=False):
        x, strokes, letters, drift = 0, [], html.unescape(w).translate(PLAIN), rng.uniform(-2.2, 2.2)
        for i, c in enumerate(letters):
            if c not in glyphs:
                raise ValueError(f"The pen has no letter {c!r} (in {letters!r}): use the plain keyboard characters")
            advance, lines = glyphs[c]
            # No two letters alike: each leans, stretches and bends a little, and the line wanders under the word.
            lean, wide_, tall, lift = rng.uniform(-.07, .07), rng.uniform(.93, 1.07), rng.uniform(.93, 1.06), rng.uniform(-11, 11) + drift * i
            bend, sway, p1, p2 = rng.uniform(6, 15), rng.uniform(6, 15), rng.uniform(0, 6.3), rng.uniform(0, 6.3)
            for line in lines:
                strokes.append([(round(x + px * wide_ - lean * py + bend * math.sin(py / 95 + p1)),
                                 round(py * tall + lift + sway * math.sin(px / 105 + p2))) for px, py in line])
            x += round(advance * wide_) + hand["kern"].get(letters[i:i + 2], 0) + rng.randint(-10, 10)
        if link:
            n, to = max(1, round(x / 700)), x + (400 if more else 25)  # on under the space when another word follows
            strokes.append([(round(-10 + to * t / n), round(190 - 16 * t / n + rng.uniform(-9, 9))) for t in range(n + 1)])
        ink = "".join(stroke(s, wide) for s in strokes)
        return (f'<span class="pen"><span>{w}</span><svg width="{x / 1000:g}em" height="1em" viewBox="0 -800 {x} 1000" '
                f'aria-hidden="true">{ink}</svg></span>')

    return re.sub(r"(<(\w+)\b[^>]*?) data-pen(?:=\"(\w+)\")?>([^<]+)(?=</\2>)",
                  lambda m: m[1] + ">" + " ".join(word(w, m[2] == "a", 1 if m[2] == "h1" or "lead" in m[1] else WEIGHT.get(m[3], 1.32), i < m[4].count(" ")) for i, w in enumerate(m[4].split())), text)


def page(name, public=None):
    public = public or ROOT / PUBLIC
    text = (public / name).read_text(encoding="utf-8")
    if name == "index.html":
        if text.count(MARK) != 1:
            raise ValueError("index.html must hold one selected-work mark")
        work = selected_work(json.loads((public / "projects.json").read_text(encoding="utf-8")))
        if work:  # Server Status moves to the foot of the page, and a cue that there is more below takes its place
            corner = re.search(r' *<div class="corner">.*?</div>\n', text, re.S)[0]
            text = text.replace(corner, MORE).replace("<main>", '<main class="with-work">')
            work += "\n" + corner.replace("\n    ", "\n  ")[2:].rstrip("\n").replace('">Server', '" data-pen>Server')
        if 'class="screen"' in work:
            text = text.replace("</head>", '<link rel="stylesheet" href="/sample.css">\n<script src="/sample.js" defer></script>\n</head>')
        text = text.replace("  " + MARK + "\n", "  " + work + "\n" if work else "")
        text = handwrite(text, json.loads((public / "hand.json").read_text(encoding="utf-8")))
    return text


def binaries():
    """Module name -> file, as uploaded beside worker.mjs and assets.mjs."""
    projects = json.loads((ROOT / PUBLIC / "projects.json").read_text(encoding="utf-8"))
    pictures = {f'work-{p["picture"]}.avif': ROOT / PICTURES / f'{p["picture"]}.avif' for p in projects[:FULL] if "picture" in p}
    return {name: ROOT / PUBLIC / name for name in BINARY} | pictures


def text_assets():
    """Hash the bytes we serve, from cursor images through stylesheets to pages.

    Keep the plain URLs for old pages. Versioned URLs share their bodies, so the
    Worker need not keep a second copy or calculate hashes on each request.
    """
    assets, versions = {}, {}

    def embed(url, mime, source, cacheable):
        def reference(match):
            return match[1] + versions.get("/" + match[2].lstrip("/"), match[2])

        body = re.sub(r'((?:src|href)="|url\()(/?[\w.-]+)(?=["\)])', reference, addressed(source))
        tag = hashlib.sha256(body.encode()).hexdigest()[:16]
        assets[url] = [mime, body, tag]
        if cacheable:
            stem, ext = url.rsplit(".", 1)
            versions[url] = f"{stem}-{tag}.{ext}"

    for name in sorted(TEXT, key=lambda n: not n.endswith(".svg")):
        embed("/" + name, TEXT[name], (ROOT / PUBLIC / name).read_text(encoding="utf-8"), True)
    for url, (name, mime) in PAGES.items():
        embed(url, mime, page(name), False)
    return assets, {version: url for url, version in versions.items()}


def build():
    assets, versions = text_assets()
    lines = ["// Generated by cloud/build.py; explicit public files only."]
    entries, size = [], 0
    for i, (name, path) in enumerate(binaries().items()):
        data = path.read_bytes()
        mime = BINARY.get(name, "image/avif")
        url = address(name if name in BINARY else f"work/{path.name}", data) if mime in STAMPED else "/" + name
        size += len(data)
        lines.append(f"import b{i} from {json.dumps('./' + name)};")
        entries.append(f"{json.dumps(url)}:[{json.dumps(mime)},b{i},{json.dumps(hashlib.sha256(data).hexdigest()[:16])}]")
    text = json.dumps(assets, ensure_ascii=True)
    aliases = json.dumps(versions)
    size += len(text.encode()) + len(aliases)
    if size > LIMIT:
        raise ValueError(f"Public bundle is {size} bytes; the ceiling here is {LIMIT}")
    lines += [f"export const assets = {text};", f"export const versions = {aliases};",
              "export const files = {" + ",".join(entries) + "};", ""]
    target = ROOT / "cloud/assets.mjs"
    target.write_text("\n".join(lines), encoding="utf-8")
    return target


if __name__ == "__main__":
    print(build())
