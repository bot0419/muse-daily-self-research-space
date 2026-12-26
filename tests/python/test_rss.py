import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[2] / "skill/self-research/scripts/rss.py"
spec = importlib.util.spec_from_file_location("rss", SCRIPT)
rss = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rss)

FEED = """<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>t</title>
<item><title>⟪Alpha⟫ title</title><link>https://example.com/1</link>
<description>&lt;p&gt;First   item&lt;/p&gt;</description>
<pubDate>Mon, 05 Jan 2026 00:00:00 GMT</pubDate></item>
<item><title>Beta</title><link>https://example.com/2</link>
<description>Second item</description>
<pubDate>Tue, 06 Jan 2026 00:00:00 GMT</pubDate></item>
</channel></rss>
"""


class RssTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.root = root
        data = root / "missing" / "data"  # as on a fresh install
        feed = root / "feed.xml"
        feed.write_text(FEED, encoding="utf-8")
        feeds = root / "feeds.yaml"
        feeds.write_text(f'feeds:\n  - name: "Local"\n    url: "{feed.as_uri()}"\n', encoding="utf-8")
        patcher = mock.patch.multiple(
            rss, FEEDS_FILE=feeds, DATA_DIR=data,
            STATE_FILE=data / "state.json", CAND_DIR=data / "candidates")
        patcher.start()
        self.addCleanup(patcher.stop)

    def run_cmd(self, fn, **kwargs):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(fn(Namespace(**kwargs)), 0)
        return out.getvalue()

    def test_parses_rss2(self):
        items = rss.parse_feed(FEED, "Local")
        self.assertEqual([i["title"] for i in items], ["Beta", "⟪Alpha⟫ title"])
        self.assertEqual(items[1]["url"], "https://example.com/1")
        self.assertEqual(items[1]["description"], "First item")
        self.assertEqual(items[1]["source"], "Local")

    def test_second_fetch_presents_no_seen_item(self):
        first = self.run_cmd(rss.cmd_fetch, per_feed=12, all=False)
        self.assertIn("candidates: 2 (2 new)", first)
        second = self.run_cmd(rss.cmd_fetch, per_feed=12, all=False)
        self.assertIn("candidates: 0 (0 new)", second)

    def test_choose_records_the_item(self):
        self.run_cmd(rss.cmd_fetch, per_feed=12, all=False)
        out = self.run_cmd(rss.cmd_choose, index=1, note="slug")
        self.assertIn("chosen: [1] Beta (Local)", out)
        chosen = rss.load_state()["chosen"]
        self.assertEqual([(c["title"], c["note"]) for c in chosen], [("Beta", "slug")])

    def test_markers_in_titles_are_replaced(self):
        self.run_cmd(rss.cmd_fetch, per_feed=12, all=False)
        text = (rss.CAND_DIR / "latest.md").read_text(encoding="utf-8")
        self.assertIn("Title: <Alpha> title", text)
        latest = json.loads((rss.CAND_DIR / "latest.json").read_text(encoding="utf-8"))
        self.assertEqual(latest[1]["title"], "⟪Alpha⟫ title")

    def parsed_url(self, body, root_tag="feed"):
        return rss.parse_feed(f"<{root_tag}>{body}</{root_tag}>", "x")[0]["url"]

    def write_state(self, data):
        rss.STATE_FILE.parent.mkdir(parents=True)
        rss.STATE_FILE.write_bytes(data)

    def test_fetch_creates_the_data_directory(self):
        self.assertFalse(rss.DATA_DIR.exists())
        self.run_cmd(rss.cmd_fetch, per_feed=12, all=False)
        self.assertTrue(rss.STATE_FILE.is_file())
        self.assertEqual(list(rss.DATA_DIR.glob("*.tmp-*")), [])

    def test_damaged_state_is_kept_under_a_new_name(self):
        for i, damaged in enumerate((b'{"seen": {', b"[1, 2]", b"\xff\xfe\x00")):
            with self.subTest(damaged=damaged):
                if i == 0:
                    self.write_state(damaged)
                else:
                    rss.STATE_FILE.write_bytes(damaged)
                err = io.StringIO()
                with contextlib.redirect_stderr(err):
                    state = rss.load_state()
                self.assertEqual(state, {"seen": {}, "chosen": [], "last_candidates": []})
                self.assertIn("state.json.corrupt-", err.getvalue())
                self.assertFalse(rss.STATE_FILE.exists())
        kept = [p.read_bytes() for p in rss.DATA_DIR.glob("state.json.corrupt-*")]
        self.assertEqual(sorted(kept), sorted([b'{"seen": {', b"[1, 2]", b"\xff\xfe\x00"]))

    def test_missing_state_keys_are_filled_in(self):
        self.write_state(b'{"seen": {"a": {}}}')
        self.assertEqual(rss.load_state(), {"seen": {"a": {}}, "chosen": [], "last_candidates": []})

    def test_big5_feed_is_decoded(self):
        xml = ('<?xml version="1.0" encoding="big5"?><rss><channel><item>'
               "<title>中文標題</title><link>https://example.com/b</link></item></channel></rss>")
        (self.root / "feed.xml").write_bytes(xml.encode("big5"))
        self.run_cmd(rss.cmd_fetch, per_feed=12, all=False)
        latest = json.loads((rss.CAND_DIR / "latest.json").read_text(encoding="utf-8"))
        self.assertEqual([i["title"] for i in latest], ["中文標題"])

    def test_decode_uses_the_http_charset_and_skips_unknown_codecs(self):
        self.assertEqual(rss.decode_feed("<a>中</a>".encode("big5"), "big5"), "<a>中</a>")
        declared = b'<?xml version="1.0" encoding="no-such"?><a>\xa4\xa4</a>'
        self.assertTrue(rss.decode_feed(declared, "big5").endswith("<a>中</a>"))
        self.assertEqual(rss.decode_feed("中".encode("utf-8"), "no-such"), "中")
        self.assertEqual(rss.decode_feed("中".encode("utf-16"), "big5"), "中")

    def test_atom_alternate_link_beats_replies(self):
        self.assertEqual(self.parsed_url(
            '<entry><title>t</title><link rel="self" href="https://e.com/self"/>'
            '<link rel="alternate" href="https://e.com/post"/>'
            '<link rel="replies" href="https://e.com/comments"/></entry>'), "https://e.com/post")
        self.assertEqual(self.parsed_url(
            '<entry><title>t</title><link rel="replies" href="https://e.com/comments"/>'
            '<link rel="related" href="https://e.com/related"/></entry>'), "https://e.com/related")

    def test_rss_text_link_beats_atom_self_link(self):
        self.assertEqual(self.parsed_url(
            "<item><title>t</title><link>https://e.com/post</link>"
            '<a:link xmlns:a="http://www.w3.org/2005/Atom" rel="self" href="https://e.com/feed"/>'
            "</item>", "rss"), "https://e.com/post")

    def feeds_add(self, name, url, note=""):
        args = Namespace(action="add", name=name, url=url, category="", note=note)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return rss.cmd_feeds(args)

    def test_feeds_add_rejects_a_missing_or_non_web_url(self):
        before = rss.FEEDS_FILE.read_bytes()
        for name, url in (("x", ""), ("x", "file:///etc/passwd"), ("x", "https://"), ("", "https://e.com")):
            with self.subTest(name=name, url=url):
                self.assertEqual(self.feeds_add(name, url), 1)
        self.assertEqual(rss.FEEDS_FILE.read_bytes(), before)

    def test_feeds_add_keeps_values_on_one_line(self):
        self.assertEqual(self.feeds_add("New\nfeed", "https://e.com/rss", note="one\n  url: two"), 0)
        added = rss.load_feeds()[-1]
        self.assertEqual((added["name"], added["url"], added["note"]),
                         ("New feed", "https://e.com/rss", "one url: two"))


if __name__ == "__main__":
    unittest.main()
