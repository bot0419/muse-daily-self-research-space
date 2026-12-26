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

    def run_main(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(topic_map.sys, "argv", ["topic_map.py", *argv]), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = topic_map.main()
        return code, out.getvalue(), err.getvalue()

    def add_three_questions(self):
        (self.notes / "a.md").write_text(
            NOTE_A + "- Can consolidation run while the agent sleeps?\n", encoding="utf-8")

    def rendered(self):
        return (self.notes / "open-questions.md").read_text(encoding="utf-8")

    def test_answering_one_question_keeps_the_others_open(self):
        self.add_three_questions()
        code, out, _ = self.run_main(
            "answered", "a.md", "b.md", "--question", "Which benchmark", "a | b")
        self.assertEqual(code, 0)
        self.assertNotIn("WARNING closing", out)
        self.assertEqual(self.open_questions(), [
            "Can consolidation run while the agent sleeps?",
            "How should an agent forget stale memories?",
            "Why do tide pools warm unevenly at noon?",
        ])
        open_part, done_part = self.rendered().split("## 已回答（1 項）")
        self.assertIn("Can consolidation run", open_part)
        self.assertIn("How should an agent forget", open_part)
        self.assertNotIn("Which benchmark", open_part)
        self.assertIn("Which benchmark", done_part)
        self.assertIn("，a | b", done_part)

    def test_each_answered_question_shows_its_own_answering_note(self):
        self.add_three_questions()
        self.run_main("answered", "a.md", "b.md", "first", "--question", "Which benchmark")
        self.run_main("answered", "a.md", "c.md", "--question", "How should")
        done = self.rendered().split("## 已回答（2 項）")[1]
        entries = done.split("\n- ")[1:]
        by_question = {e.split("\n")[0]: e for e in entries}
        self.assertIn("Tide pools](", by_question["Which benchmark measures recall fairly?"])
        self.assertIn("已由 c.md 回答", by_question["How should an agent forget stale memories?"])

    def test_unmatched_prefix_logs_nothing(self):
        code, _, err = self.run_main("answered", "a.md", "b.md", "--question", "Nope")
        self.assertEqual(code, 1)
        self.assertIn("How should an agent forget", err)
        self.assertFalse((self.notes / "answered-questions.log").exists())

    def test_question_selector_must_identify_one_question(self):
        path = self.notes / "a.md"
        path.write_text(NOTE_A + "- Which benchmark measures latency?\n", encoding="utf-8")
        code, _, err = self.run_main("answered", "a.md", "b.md", "--question", "Which benchmark")
        self.assertEqual(code, 1)
        self.assertIn("found 2", err)
        self.assertFalse((self.notes / "answered-questions.log").exists())
        code, _, _ = self.run_main("answered", "a.md", "b.md", "--question", "Which benchmark measures r")
        self.assertEqual(code, 0)
        with path.open("a", encoding="utf-8") as fh:
            fh.write("- Which benchmark measures reliability?\n")
            fh.write("- Which benchmark measures recall fairly? Why?\n")
        self.run_cmd(topic_map.cmd_build)
        self.assertIn("Which benchmark measures reliability?", self.open_questions())
        self.assertIn("Which benchmark measures recall fairly? Why?", self.open_questions())
        self.assertNotIn("Which benchmark measures recall fairly?", self.open_questions())

    def test_existing_question_prefix_logs_still_work(self):
        (self.notes / "answered-questions.log").write_text(
            "2026-01-03 | a.md | b.md | done | q=Which benchmark\n", encoding="utf-8")
        self.run_cmd(topic_map.cmd_build)
        self.assertNotIn("Which benchmark measures recall fairly?", self.open_questions())
        self.assertIn("How should an agent forget stale memories?", self.open_questions())

    def test_missing_arguments_print_usage(self):
        for argv in (["a.md"], [], ["a.md", "b.md", "--question"], ["a.md", "--question", "x"]):
            with self.subTest(argv=argv):
                code, out, _ = self.run_main("answered", *argv)
                self.assertEqual(code, 1)
                self.assertIn("Usage:", out)
        self.assertFalse((self.notes / "answered-questions.log").exists())

    def test_the_old_form_warns_and_closes_every_question(self):
        code, out, _ = self.run_main("answered", "a.md", "b.md", "two\nlines")
        self.assertEqual(code, 0)
        self.assertIn("WARNING closing all 2 open questions of a.md", out)
        self.assertIn("--question", out)
        self.assertIn("Which benchmark measures recall fairly?", out)
        self.assertEqual(self.open_questions(), ["Why do tide pools warm unevenly at noon?"])
        log = (self.notes / "answered-questions.log").read_text(encoding="utf-8")
        self.assertTrue(log.endswith(" | a.md | b.md | two lines\n"), log)

    def test_dangling_index_entries_are_reported(self):
        (self.notes / "_index.md").write_text(INDEX + "- [Gone](gone.md)\n", encoding="utf-8")
        out = self.run_cmd(topic_map.cmd_build)
        self.assertIn("WARNING index entries without a note file: gone.md", out)

    def test_quoted_date_and_block_tags(self):
        (self.notes / "b.md").write_text(
            "---\ndate: \"2026-03-04\"\ntags:\n  - tide\n  - 'heat'\n---\n\n# Tide pools\n",
            encoding="utf-8")
        note = topic_map.parse_note("b.md")
        self.assertEqual((note["date"], note["tags"]), ("2026-03-04", ["tide", "heat"]))


if __name__ == "__main__":
    unittest.main()
