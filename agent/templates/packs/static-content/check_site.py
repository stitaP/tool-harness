#!/usr/bin/env python3
"""Site check for the India's Handicraft Toys static website (Python standard library only).

usage: python3 tests/check_site.py [PAGE.html ...] [--sources]
  no pages   check every page of the finished site (the list below)
  PAGE.html  check only these pages (a story checks the pages it builds)
  --sources  also check that sources.html links at least one outside source for every craft named on the checked pages

Per page: the file exists; exactly one <h1>; a non-empty <title>; a meta description; header, nav, main and footer;
every internal link, stylesheet, script and image resolves to a file in the project; no script or stylesheet is loaded
from another site (the site works offline, no CDNs). Exit code 0 = all good, 1 = problems (each printed).
"""
import os
import sys
from html.parser import HTMLParser
from urllib.parse import urlparse, unquote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALL_PAGES = ["index.html", "crafts.html", "wooden.html", "clay.html", "puppets.html", "industry.html", "sources.html", "about.html"]
CRAFTS = ["Channapatna", "Etikoppaka", "Kondapalli", "Varanasi", "Kinnal", "Nirmal", "Sawantwadi", "Krishnanagar", "Bankura",
          "Thanjavur", "Asharikandi", "Kathputli", "Tholu Bommalata"]


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.h1 = 0
        self.title = ""
        self.in_title = False
        self.meta_desc = False
        self.tags = set()
        self.refs = []          # (tag, attribute, value)
        self.links = []         # outside links: (href, text so far)
        self.text = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags.add(tag)
        if tag == "h1":
            self.h1 += 1
        if tag == "title":
            self.in_title = True
        if tag == "meta" and (a.get("name") or "").lower() == "description" and (a.get("content") or "").strip():
            self.meta_desc = True
        for attr in ("href", "src"):
            if a.get(attr):
                self.refs.append((tag, attr, a[attr].strip()))

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        self.text.append(data)


def check_page(name, problems):
    path = os.path.join(ROOT, name)
    if not os.path.isfile(path):
        problems.append(f"{name}: page does not exist")
        return None
    p = Page()
    with open(path, encoding="utf-8") as f:
        p.feed(f.read())
    if p.h1 != 1:
        problems.append(f"{name}: has {p.h1} <h1> elements (needs exactly 1)")
    if not p.title.strip():
        problems.append(f"{name}: no <title>")
    if not p.meta_desc:
        problems.append(f"{name}: no <meta name=\"description\" content=\"...\">")
    for t in ("header", "nav", "main", "footer"):
        if t not in p.tags:
            problems.append(f"{name}: no <{t}>")
    for tag, attr, val in p.refs:
        u = urlparse(val)
        if u.scheme in ("http", "https") or val.startswith("//"):
            if tag in ("script", "link") or (tag == "img" and attr == "src"):
                problems.append(f"{name}: <{tag} {attr}=\"{val}\"> loads from another site (the site must work offline)")
            continue
        if u.scheme in ("mailto", "tel", "data", "javascript") or val.startswith("#"):
            continue
        target = os.path.normpath(os.path.join(os.path.dirname(path), unquote(u.path)))
        if u.path and not os.path.exists(target):
            problems.append(f"{name}: <{tag} {attr}=\"{val}\"> points to a missing file")
    return p


def main(argv):
    want_sources = "--sources" in argv
    pages = [a for a in argv if not a.startswith("--")] or ALL_PAGES
    problems = []
    parsed = {n: check_page(n, problems) for n in pages}
    if want_sources:
        src = parsed.get("sources.html") or check_page("sources.html", problems)
        if src is not None:
            src_text = " ".join(src.text).lower()
            outside = [v for t, a, v in src.refs if t == "a" and urlparse(v).scheme in ("http", "https")]
            if not outside:
                problems.append("sources.html: no links to outside sources")
            named = set()
            for n, p in parsed.items():
                if p is not None and n != "sources.html":
                    body = " ".join(p.text).lower()
                    named.update(c for c in CRAFTS if c.lower() in body)
            for c in sorted(named):
                if c.lower() not in src_text:
                    problems.append(f"sources.html: no source listed for {c} (named on the checked pages)")
    for pr in problems:
        print("FAIL", pr)
    print(f"checked {len(pages)} page(s): {'OK' if not problems else str(len(problems)) + ' problem(s)'}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
