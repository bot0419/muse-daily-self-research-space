#!/usr/bin/env python3
"""Generate self-hosted font subsets for 研究筆記閱讀器.

Why: the Muse shell does not reliably load external font hosts
(fonts.googleapis.com / fonts.cdnfonts.com), so on Linux the body text fell
back through the blog's stack to a locally installed Microsoft JhengHei.
The fonts are therefore subset and shipped inside the space, registered
with the FontFace API (client/src/fonts.ts) using unicode-range chunks so
the browser only decodes the chunks a page actually uses.

Delivery: chunks are embedded as base64 data URLs in
client/src/fontData.ts, NOT shipped as separate asset files. The first
self-hosted version imported the .woff2 files as asset URLs
(./assets/<name>.woff2); that worked under the audit daemon route but
failed in production (2026-12-11, Linux web): the published document is
served as a single file and the sibling asset files are not reachable
from it, so document.fonts.load rejected with NetworkError for all three
families and text fell back to system fonts. A data URL needs no network
fetch and loads under every serving mode. The .woff2 files are still
written to assets/fonts/ as the inspectable source of the embedded bytes.

Sources (SIL Open Font License 1.1, license texts copied alongside):
  Iansui        https://github.com/google/fonts/raw/main/ofl/iansui/Iansui-Regular.ttf
  Noto Sans TC  https://github.com/google/fonts/raw/main/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf
  Cascadia Code https://github.com/google/fonts/raw/main/ofl/cascadiacode/CascadiaCode%5Bwght%5D.ttf

Charset: every character in library/*.md + client UI source and symbol
ranges (kana, bopomofo, Greek, math, arrows, fullwidth forms, ...).
Noto Sans TC 700 keeps only UI + symbol characters (a bold character
outside the subset renders in the same family's 400 face). Characters in
future notes outside this charset fall back through the theme.css stacks;
rerun this script to refresh coverage. Chunks are frequency-ordered
(most-used characters first).

Usage: subset-fonts.py [font-source-dir]   (default /tmp/fontsrc)
Source files may keep the URL-encoded name (%5Bwght%5D) or the decoded one
([wght]). License files are optional there: the copies already in
client/src/assets/fonts/ are used otherwise. Needs fontTools and brotli.
"""
import base64
import collections
import copy
import glob
import os
import shutil
import sys
import tempfile
import urllib.parse

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SRC = sys.argv[1] if len(sys.argv) > 1 else "/tmp/fontsrc"
SPACE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(SPACE, "client/src/assets/fonts")
os.makedirs(OUT, exist_ok=True)

_BASE = "https://github.com/google/fonts/raw/main/ofl/"
FONT_URLS = {
    "Iansui-Regular.ttf": _BASE + "iansui/Iansui-Regular.ttf",
    "NotoSansTC[wght].ttf": _BASE + "notosanstc/NotoSansTC%5Bwght%5D.ttf",
    "CascadiaCode[wght].ttf": _BASE + "cascadiacode/CascadiaCode%5Bwght%5D.ttf",
}
LICENSES = ["OFL-iansui.txt", "OFL-notosanstc.txt", "OFL-cascadiacode.txt"]


def find_source(name):
    """Path of `name` in SRC, decoded or URL-encoded; None when absent."""
    for candidate in (name, urllib.parse.quote(name)):
        path = os.path.join(SRC, candidate)
        if os.path.isfile(path):
            return path
    return None


# Resolve every input before the old chunks are deleted, so a failed run
# leaves the previous output intact.
fonts = {name: find_source(name) for name in FONT_URLS}
missing = [f"{name}  {url}" for name, url in FONT_URLS.items() if fonts[name] is None]
missing += [lic for lic in LICENSES
            if find_source(lic) is None and not os.path.isfile(os.path.join(OUT, lic))]
if missing:
    print(f"missing from {SRC}:", *missing, sep="\n  ", file=sys.stderr)
    sys.exit(1)

freq = collections.Counter()
for path in glob.glob(os.path.join(SPACE, "library/*.md")):
    freq.update(open(path, encoding="utf-8", errors="ignore").read())

ui_chars = set()
for path in glob.glob(os.path.join(SPACE, "client/src/**/*.*"), recursive=True):
    if os.path.isfile(path) and "assets/fonts" not in path and "fontData" not in path:
        ui_chars.update(open(path, encoding="utf-8", errors="ignore").read())
ui_chars.update(open(os.path.join(SPACE, "client/index.html"), encoding="utf-8").read())

RANGES = [
    (0x0020, 0x007E), (0x00A0, 0x00FF), (0x0100, 0x017F),
    (0x0370, 0x03FF), (0x0400, 0x04FF),
    (0x2000, 0x206F), (0x2070, 0x209F), (0x20A0, 0x20BF),
    (0x2100, 0x214F), (0x2190, 0x21FF), (0x2200, 0x22FF),
    (0x2460, 0x24FF), (0x2500, 0x257F), (0x2580, 0x259F),
    (0x25A0, 0x25FF), (0x2600, 0x26FF),
    (0x3000, 0x303F), (0x3040, 0x30FF), (0x3100, 0x312F),
    (0x31A0, 0x31BF), (0x31C0, 0x31EF),
    (0xFF00, 0xFF65), (0xFFE0, 0xFFEF),
]
range_chars = {chr(cp) for lo, hi in RANGES for cp in range(lo, hi + 1)}

core = {c for c in freq if ord(c) >= 0x20} | {c for c in ui_chars if ord(c) >= 0x20} | range_chars
mono = {c for c in core if ord(c) < 0x2E80 or 0xFF00 <= ord(c) <= 0xFF65}
print(f"core {len(core)}, mono {len(mono)}")


def ordered(chars):
    """UI characters first, then library frequency, then the rest by codepoint."""
    def key(ch):
        tier = 2 if ch in ui_chars else (1 if freq.get(ch, 0) > 0 else 0)
        return (-tier, -freq.get(ch, 0), ord(ch))
    return sorted(chars, key=key)


def encode_cps(cps):
    """Delta-encode sorted codepoints in hex for compact embedding."""
    out, prev = [], 0
    for cp in sorted(cps):
        out.append(format(cp - prev, "x"))
        prev = cp
    return ",".join(out)


def make_chunks(dest, src, stem, chars, chunk_capacity, weight=None):
    font = TTFont(src)
    if weight is not None and "fvar" in font:
        instantiateVariableFont(font, {"wght": weight}, inplace=True)
    cmap = font.getBestCmap()
    present = [c for c in ordered(chars) if ord(c) in cmap]
    missing = len(chars) - len(present)

    # Pack by estimated glyph size (symbol/kana glyphs are much smaller
    # than CJK glyphs) into frequency-ordered chunks; unicode-range lets
    # the browser decode only the chunks a page actually uses.
    def glyph_weight(ch):
        return 1.0 if ord(ch) >= 0x3400 else 0.35

    chunks, current, load = [], [], 0.0
    for ch in present:
        w = glyph_weight(ch)
        if current and load + w > chunk_capacity:
            chunks.append(current)
            current, load = [], 0.0
        current.append(ch)
        load += w
    if current:
        chunks.append(current)
    if len(chunks) > 1 and sum(glyph_weight(c) for c in chunks[-1]) < chunk_capacity / 2:
        chunks[-2].extend(chunks.pop())

    results = []
    for i, chunk in enumerate(chunks):
        name = f"{stem}-{i}.woff2" if len(chunks) > 1 else f"{stem}.woff2"
        options = subset.Options(
            flavor="woff2",
            layout_features=["kern", "liga", "clig", "ccmp", "locl", "mark", "mkmk", "vert", "vrt2"],
            name_IDs=[1, 2, 4, 6, 16, 17],
            notdef_outline=True,
            recalc_bounds=True,
            recalc_timestamp=False,
        )
        sub = subset.Subsetter(options=options)
        sub.populate(unicodes=[ord(c) for c in chunk])
        chunk_font = copy.deepcopy(font)  # subsetter mutates the font
        sub.subset(chunk_font)
        # Options(flavor=...) alone does not compress on save; the flavor
        # must be set on the font itself, otherwise the .woff2 files hold
        # uncompressed TrueType bytes (as the first self-hosted version
        # shipped — browsers sniffed the real format, but the payload was
        # far larger than necessary).
        chunk_font.flavor = "woff2"
        chunk_font.save(os.path.join(dest, name))
        size = os.path.getsize(os.path.join(dest, name))
        print(f"{name}: {size} bytes, {len(chunk)} glyphs")
        results.append((name, encode_cps([ord(c) for c in chunk])))
    print(f"{stem}: {len(present)} glyphs in {len(chunks)} chunks, "
          f"{missing} charset chars absent from source")
    font.close()
    return results


faces = [
    # (family, weight, source, stem, charset, chunk capacity, instance weight)
    ("Iansui", 400, fonts["Iansui-Regular.ttf"], "iansui-400", core, 400, None),
    ("Noto Sans TC", 400, fonts["NotoSansTC[wght].ttf"], "noto-sans-tc-400", core, 700, 400),
    ("Noto Sans TC", 700, fonts["NotoSansTC[wght].ttf"], "noto-sans-tc-700", ui_chars | range_chars, 700, 700),
    ("Cascadia Code", 400, fonts["CascadiaCode[wght].ttf"], "cascadia-code-400", mono, 100000, 400),
]

# Compression can fail late (e.g. missing Brotli). Stage every face before
# replacing any file used by a previously working build.
with tempfile.TemporaryDirectory(dir=OUT) as stage:
    entries = []
    for family, weight, src, stem, charset, capacity, inst_weight in faces:
        for name, encoded in make_chunks(stage, src, stem, charset, capacity, inst_weight):
            with open(os.path.join(stage, name), "rb") as fh:
                data_url = "data:font/woff2;base64," + base64.b64encode(fh.read()).decode("ascii")
            entries.append(
                f'  {{ family: "{family}", weight: {weight}, cps: "{encoded}", url: "{data_url}" }},'
            )

    for lic in LICENSES:
        path = find_source(lic)
        if path:
            shutil.copy(path, os.path.join(stage, lic))

    generated = """// Generated by tools/subset-fonts.py — do not edit by hand.
// Self-hosted font subsets (Iansui, Noto Sans TC, Cascadia Code; SIL OFL
// 1.1, licenses in assets/fonts/), embedded as base64 data URLs: the
// published document is served as a single file and sibling asset files
// are not reachable from it in production (document.fonts.load rejected
// with NetworkError, 2026-12-11), so the font bytes travel inside the
// bundle. Each entry is one unicode-range chunk: `cps` is the chunk's
// sorted codepoints, delta-encoded in hex. Registration lives in
// fonts.ts; the same chunks exist as .woff2 files in assets/fonts/.
export interface FontChunk {
  family: string;
  weight: number;
  cps: string;
  url: string;
}

export const FONT_CHUNKS: FontChunk[] = [
""" + "\n".join(entries) + """
];
"""
    assets = set(os.listdir(stage))
    module = os.path.join(stage, "fontData.ts")
    with open(module, "w", encoding="utf-8") as fh:
        fh.write(generated)
    for name in assets:
        os.replace(os.path.join(stage, name), os.path.join(OUT, name))
    os.replace(module, os.path.join(SPACE, "client/src/fontData.ts"))
    for old in glob.glob(os.path.join(OUT, "*.woff2")):
        if os.path.basename(old) not in assets:
            os.remove(old)
print(f"fontData.ts: {len(generated)} bytes, {len(entries)} chunks")
