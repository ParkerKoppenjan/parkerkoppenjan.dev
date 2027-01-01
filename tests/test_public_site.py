"""The public homepage bundle: the project list, what is embedded and what is uploaded beside it."""
import importlib.util
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PROJECT = {"title": "Records <index>", "url": "https://example.com/a?b=1&c=2", "summary": "Fixture & more", "kind": "Data", "year": 2026}


@pytest.fixture
def site():
    spec = importlib.util.spec_from_file_location("public_build_under_test", ROOT / "cloud/build.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def with_projects(tmp_path, projects):
    (tmp_path / "index.html").write_text((ROOT / "edge/public/index.html").read_text())
    (tmp_path / "hand.json").write_text((ROOT / "edge/public/hand.json").read_text())
    (tmp_path / "projects.json").write_text(json.dumps(projects))
    return tmp_path


def test_no_projects_leaves_no_trace_of_the_section(site, tmp_path):
    page = site.page("index.html", with_projects(tmp_path, []))
    assert "selected-work" not in page and 'class="work' not in page and "with-work" not in page and "#projects" not in page
    assert page.index('class="corner"') < page.index("</section>")


def avif(width, height):
    return b"\0\0\0\x1cftypavif" + b"\0" * 20 + b"ispe" + b"\0" * 4 + width.to_bytes(4, "big") + height.to_bytes(4, "big")


def test_projects_appear_below_the_opening(site, tmp_path):
    page = re.sub(r"</?span[^>]*>", "", re.sub(r"<svg width.*?</svg>", "", site.page("index.html", with_projects(tmp_path, [PROJECT])), flags=re.S))
    assert '<main class="with-work">' in page and page.count('class="corner"') == 1
    assert page.index('class="more" href="#projects"') < page.index("</section>") < page.index('id="projects"')  # the cue leads to them
    assert page.index('class="opening"') < page.index("Records &lt;index&gt;") < page.index('href="/status"') < page.index("</main>")
    assert 'href="https://example.com/a?b=1&amp;c=2"' in page and "<small>Data, 2026</small>" in page and ">Server Status</a>" in page and "data-pen" not in page
    assert "<img src=\"/work/" not in page and 'class="older"' not in page


def test_a_picture_holds_its_place_and_says_what_it_shows(site, tmp_path):
    (tmp_path / "river.avif").write_bytes(avif(1300, 900))
    text = site.selected_work([PROJECT | {"picture": "river", "alt": 'Levels at "one" gauge'}], tmp_path)
    first = re.search(r'src="(/work/river-[0-9a-f]{8}\.avif)" width="1300" height="900"', text)[1]
    assert first == site.address("work/river.avif", (tmp_path / "river.avif").read_bytes()) != site.address("work/river.avif", b"changed")
    assert 'alt="Levels at &quot;one&quot; gauge"' in text
    assert '<span class="paper"><img ' in text and '</span><i class="nail"></i><i class="nail"></i></a>' in text
    assert text.index("<h2>") < text.index("<img")  # the title is read before its picture


def test_older_projects_become_lines(site):
    text = site.selected_work([PROJECT | {"title": f"Number {i}."} for i in range(20)])
    full, older = text.split('<ol class="older">')
    assert full.count("<h2>") == site.FULL == 6 and older.count("<li>") == 14 and "<h2>" not in older
    assert text.index("Number 0.") < text.index("Number 6.") < text.index("Number 19.")


def test_handwriting_keeps_the_words_and_draws_every_letter(site, tmp_path):
    source, page = (ROOT / "edge/public/index.html").read_text(), site.page("index.html", with_projects(tmp_path, []))
    plain = lambda t: " ".join(re.sub(r"<[^>]+>", "", re.sub(r"<svg.*?</svg>", "", t, flags=re.S)).split())
    assert plain(page) == plain(source) and " data-pen" not in page
    assert page.count('<span class="pen">') == page.count('" aria-hidden="true"><g>') == 34
    link = re.search(r'<a href="mailto:me@parkerkoppenjan.dev">(.*?)</a>', page)[1]
    assert plain(link) == "me@parkerkoppenjan.dev" and link.count("<path") > len("me@parkerkoppenjan.dev")
    assert "style=" not in page  # the page's own security policy refuses inline styles


def test_portrait_preloads_reuse_the_painting_and_ink_mask(site):
    assets, _ = site.text_assets()
    page = assets["/"][1]
    for name, consumer in (("three-sisters-tall.avif", page.split("<picture>")[1]), ("creep-tall.avif", assets["/home.js"][1])):
        url = site.address(name, (ROOT / site.PUBLIC / name).read_bytes())
        assert f'rel="preload" href="{url}" as="image" type="image/avif" media="(max-aspect-ratio: 1/1)"' in page
        assert url in consumer


def test_the_pen_only_writes_letters_it_has(site):
    hand = json.loads((ROOT / "edge/public/hand.json").read_text())
    with pytest.raises(ValueError, match="no letter"):
        site.handwrite("<p data-pen>caf\u00e9</p>", hand)
    assert "<span>it\u2019s</span>" in site.handwrite("<p data-pen>it\u2019s</p>", hand)  # typeset marks are drawn plain and copied as typed


def test_a_link_of_any_length_is_underlined(site):
    hand = json.loads((ROOT / "edge/public/hand.json").read_text())
    count = lambda t, tag: site.handwrite(f'<{tag} data-pen="title">{t}</{tag}>', hand).count("<g>")
    for words in ("I", "a", "Two words", "A much longer name for something"):
        assert count(words, "a") == count(words, "b") + len(words.split())


@pytest.mark.parametrize("change", [{"url": "javascript:alert(1)"}, {"url": "//evil.test"}, {"title": " "}, {"note": "x"},
                                    {"picture": "../secret", "alt": "x"}, {"picture": "river"}, {"live": "../secret", "alt": "x"},
                                    {"live": "research-server"}, {"live": "research-server", "picture": "river", "alt": "x"}])
def test_a_bad_project_stops_the_build(site, change):
    with pytest.raises(ValueError):
        site.selected_work([PROJECT | change])


def test_the_sample_holds_together(site, tmp_path):
    sample = (ROOT / "edge/work/research-server.html").read_text()
    ids, controls = re.findall(r' id="([^"]+)"', sample), re.findall(r'aria-controls="([^"]+)"', sample)
    assert len(ids) == len(set(ids)) and set(controls) <= set(ids) and len(controls) == 4 + 2 + 3
    links = re.findall(r"<a ([^>]+)>", sample)
    assert len(links) > 7 and set(links) == {'href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" target="_blank" rel="noopener noreferrer"'}
    assert "style=" not in sample and "<script" not in sample  # refused by the page's own security policy
    project = {"title": "Sample", "summary": "One sentence.", "live": "research-server", "alt": "A sample"}
    page = site.page("index.html", with_projects(tmp_path, [project]))
    assert 'href="/sample.css"' in page and 'src="/sample.js"' in page and 'aria-label="A sample"' in page
    assert f'<div class="paper"><div class="sheet">{sample}</div></div><i class="nail"></i><i class="nail"></i>' in page
    assert "sample.css" not in site.page("index.html", with_projects(tmp_path, []))  # nobody else loads it


def test_bundle_is_the_allowlist_and_stays_small(site):
    names = {n for n in site.binaries() if not n.startswith("work-")} | set(site.TEXT) | {name for name, _ in site.PAGES.values()} | {"projects.json", "hand.json"}
    assert names == {p.name for p in (ROOT / "edge/public").iterdir()}
    assert sum(p.stat().st_size for p in site.binaries().values()) < site.LIMIT - 100_000


def test_a_project_without_a_public_address_is_not_a_link(site, tmp_path):
    (tmp_path / "river.avif").write_bytes(avif(10, 10))
    text = site.selected_work([{"title": "Private", "summary": "One sentence.", "picture": "river", "alt": "Levels"}] * 7, tmp_path)
    assert "<a" not in text and "href" not in text and text.count('<h2><span data-pen="title">Private</span></h2>') == 6
    assert text.count('<span class="picture"><span class="paper"><img ') == 6


def test_text_fingerprints_follow_rendered_dependencies(site, tmp_path, monkeypatch):
    # Changing cursor bytes must invalidate its stylesheet and the homepage,
    # but leave the unrelated status page and scripts cached.
    import shutil
    public = tmp_path / site.PUBLIC
    public.mkdir(parents=True)
    for name in site.TEXT.keys() | {"index.html", "status.html", "projects.json", "hand.json"}:
        shutil.copyfile(ROOT / site.PUBLIC / name, public / name)
    monkeypatch.setattr(site, "PUBLIC", public)
    monkeypatch.setattr(site, "BINARY", {})  # isolate the text dependency graph
    before, old_urls = site.text_assets()
    with (public / "arrow.svg").open("a") as cursor:
        cursor.write("\n")
    after, new_urls = site.text_assets()
    assert {url for url in before if before[url] != after[url]} == {"/arrow.svg", "/home.css", "/"}
    assert {new_urls[url] for url in new_urls.keys() - old_urls.keys()} == {"/arrow.svg", "/home.css"}
