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
        data = root / "data"
        data.mkdir()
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


if __name__ == "__main__":
    unittest.main()
