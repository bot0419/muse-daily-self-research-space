import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[2] / "skill/self-research/scripts/topic_map.py"
spec = importlib.util.spec_from_file_location("topic_map", SCRIPT)
topic_map = importlib.util.module_from_spec(spec)
spec.loader.exec_module(topic_map)

INDEX = "# Index\n\n## AI 記憶系統\n\n- [Memory note](a.md)\n- [Tide note](b.md)\n"
NOTE_A = """---
date: 2026-01-02
tags: [memory]
---

# Agent memory consolidation

## 待追問題

- How should an agent forget stale memories?
- Which benchmark measures recall fairly?
"""
NOTE_B = """# Tide pools

## 待追問題

- Why do tide pools warm unevenly at noon?
"""


class TopicMapTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.notes = root / "notes"
        self.notes.mkdir()
        self.goal = root / "goal"
        (self.notes / "_index.md").write_text(INDEX, encoding="utf-8")
        (self.notes / "a.md").write_text(NOTE_A, encoding="utf-8")
        (self.notes / "b.md").write_text(NOTE_B, encoding="utf-8")
        patcher = mock.patch.multiple(
            topic_map, NOTES_DIR=self.notes, GOAL_FILES=self.goal,
            INDEX=self.notes / "_index.md",
            ANSWERED_LOG=self.notes / "answered-questions.log",
            RETIRED_LOG=self.notes / "retired-questions.log")
        patcher.start()
        self.addCleanup(patcher.stop)

    def run_cmd(self, fn, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(fn(*args), 0)
        return out.getvalue()

    def open_questions(self):
        index = json.loads((self.notes / "topic-map.json").read_text(encoding="utf-8"))
        return sorted(q["question"] for q in index["open_questions"])

    def test_build_writes_all_outputs(self):
        out = self.run_cmd(topic_map.cmd_build)
        self.assertIn("notes: 2  sections: 1  open questions: 3", out)
        for name in ("topic-map.md", "covered-topics.md", "open-questions.md", "topic-map.json"):
            self.assertTrue((self.notes / name).is_file(), name)
        for name in ("研究主題地圖.md", "已涵蓋主題清單.md", "未解問題清單.md"):
            self.assertTrue((self.goal / name).is_file(), name)

    def test_retired_prefix_hides_a_question(self):
        (self.notes / "retired-questions.log").write_text(
            "2026-01-03 | a.md | stale | Which benchmark\n", encoding="utf-8")
        self.run_cmd(topic_map.cmd_build)
        self.assertEqual(self.open_questions(), [
            "How should an agent forget stale memories?",
            "Why do tide pools warm unevenly at noon?",
        ])

    def test_legacy_answered_line_moves_every_question_of_the_note(self):
        (self.notes / "answered-questions.log").write_text(
            "2026-01-03 | a.md | b.md | done\n", encoding="utf-8")
        self.run_cmd(topic_map.cmd_build)
        self.assertEqual(self.open_questions(), ["Why do tide pools warm unevenly at noon?"])
        text = (self.notes / "open-questions.md").read_text(encoding="utf-8")
        self.assertIn("## 已回答（2 項）", text)

    def test_check_flags_a_duplicate_title(self):
        self.run_cmd(topic_map.cmd_build)
        candidates = self.notes / "candidates.json"
        candidates.write_text(json.dumps([
            {"title": "Agent memory consolidation", "description": "", "source": "x"},
        ]), encoding="utf-8")
        out = self.run_cmd(topic_map.cmd_check, str(candidates))
        self.assertIn("高度重疊", out.split("[1] ", 1)[1])


if __name__ == "__main__":
    unittest.main()
