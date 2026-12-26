#!/usr/bin/env python3
"""Yuna's research topic map: build, query, and pre-selection dedup check.

The map covers every note in ~/workspace/agent-notes/. It is regenerated
from the notes themselves plus _index.md (section grouping and one-line
summaries), so adding a note and re-running `build` keeps everything in
sync. Outputs:

  ~/workspace/agent-notes/topic-map.md        searchable map of all notes
  ~/workspace/agent-notes/covered-topics.md   covered topics + representatives
  ~/workspace/agent-notes/open-questions.md   unanswered questions, ranked
  ~/workspace/agent-notes/topic-map.json      machine-readable index
  copies of the three .md files under the daily-research goal's files/
  (研究主題地圖.md / 已涵蓋主題清單.md / 未解問題清單.md)

Usage:
  python3 topic_map.py build
  python3 topic_map.py query <keywords...>
  python3 topic_map.py check [candidates.json]
  python3 topic_map.py answered <source-note.md> <answered-by.md> [note] [--question PREFIX]

`check` reads the RSS candidate list (default: the latest one produced by
rss.py fetch) and, for each candidate, reports the closest existing notes,
an overlap verdict, and any open question the candidate touches. It never
blocks research: if the map is missing or stale it says so plainly.

Answered questions are logged in ~/workspace/agent-notes/answered-questions.log
(one line per answer: date | source-note | answered-by | note) and moved to
the 已回答 section of open-questions.md on the next build. With --question the
selector must match one open question. New lines end in " | exact=QUESTION".
Older " | q=PREFIX" lines match by prefix; unscoped lines close the whole note.
"""

import json
import math
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

NOTES_DIR = Path.home() / "workspace/agent-notes"
GOAL_FILES = Path(os.environ.get("SELF_RESEARCH_GOAL_FILES",
                                 Path.home() / "workspace/goals/goal/files"))
INDEX = NOTES_DIR / "_index.md"
ANSWERED_LOG = NOTES_DIR / "answered-questions.log"
RETIRED_LOG = NOTES_DIR / "retired-questions.log"
GENERATED = {"_index.md", "README.md", "topic-map.md", "covered-topics.md",
             "open-questions.md"}

# Sections whose questions carry extra weight (core research lines).
SECTION_WEIGHT = {
    "後設歸納（跨篇綜合理論）": 3,
    "哲學、意識與 AI 自我": 2,
    "AI 記憶系統": 2,
    "AI 安全、對齊與倫理": 2,
    "AI 關係、諂媚與情感倫理": 2,
    "AI Agent 與自主系統": 1,
    "AI 學習、架構與推理機制": 1,
}

OPEN_HEADING = re.compile(
    r"待追|開放問題|未解|未完成的問題|沒能釐清|我想繼續追|後續可追|"
    r"懸而未決|Open Questions|限制與.*(問題|疑問)|我的疑問|我自己的疑問|"
    r"保留的一點疑問|疑慮與開放|下一步|待驗證"
)
CJK = re.compile(r"[一-鿿]")
EN_WORD = re.compile(r"[a-z][a-z0-9]{2,}")


def tokens(text):
    text = text.lower()
    toks = set(EN_WORD.findall(text))
    for run in re.findall(r"[一-鿿]{2,}", text):
        toks.update(run[i:i + 2] for i in range(len(run) - 1))
    return toks


def note_files():
    return sorted(p.name for p in NOTES_DIR.glob("*.md")
                  if p.name not in GENERATED)


def parse_index():
    sections, order, current = {}, [], None
    for line in INDEX.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^## (.+)$", line)
        if m:
            current = m.group(1).strip()
            sections[current] = []
            order.append(current)
            continue
        m = re.match(r"^- \[(.+)\]\(([^)]+\.md)\)\s*$", line)
        if m and current:
            sections[current].append((m.group(2), m.group(1).strip()))
    return order, sections


def parse_note(name):
    text = (NOTES_DIR / name).read_text(encoding="utf-8", errors="ignore")
    title_m = re.search(r"^# (.+)$", text, re.M)
    title = title_m.group(1).strip() if title_m else name[:-3]
    # YAML frontmatter (date/tags) is the canonical header since the
    # 2026-12-27 normalization; legacy Started/研究日期 and Tags/標籤
    # lines remain as a fallback for unconverted notes.
    fm_date, fm_tags = "", []
    fm_m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if fm_m:
        # Accept the same forms as the reader (space/server/src/privileged.ts).
        dm = re.search(r"""^date:\s*(["']?)(\d{4}-\d{2}-\d{2})\1""", fm_m.group(1), re.M)
        if dm:
            fm_date = dm.group(2)
        tm = re.search(r"^tags:\s*\[(.*)\]\s*$", fm_m.group(1), re.M)
        if tm:
            fm_tags = [t.strip().strip("\"'") for t in tm.group(1).split(",") if t.strip()]
        block = re.search(r"^tags:[ \t]*\n((?:[ \t]*-[ \t]+.*(?:\n|$))+)", fm_m.group(1), re.M)
        if block:
            fm_tags = [line.strip()[1:].strip().strip("\"'")
                       for line in block.group(1).splitlines()]
    date_m = re.search(r"(?:研究日期|Started|閱讀日期|日期)[：:]\s*(\d{4}-\d{2}-\d{2})", text)
    tags = fm_tags
    if not tags:
        tag_m = re.search(r"(?:標籤|Tags)[：:]\s*(.+)$", text, re.M)
        if tag_m:
            tags = [t.strip().lstrip("#") for t in re.split(r"[#、，,\s]+", tag_m.group(1)) if t.strip()]
    first_para = ""
    for para in re.split(r"\n\s*\n", text):
        p = para.strip()
        if p and not p.startswith((">", "#", "-", "|")) and len(p) > 30:
            first_para = re.sub(r"\s+", " ", p)[:160]
            break
    return {"file": name, "title": title,
            "date": fm_date or (date_m.group(1) if date_m else ""),
            "tags": tags, "first_para": first_para, "text": text}


def extract_questions(note):
    """Bullet / numbered / question lines under open-question headings."""
    out, lines = [], note["text"].splitlines()
    i = 0
    while i < len(lines):
        m = re.match(r"^(#{2,4})\s+(.+)$", lines[i])
        if m and OPEN_HEADING.search(m.group(2)):
            level, heading = len(m.group(1)), m.group(2).strip()
            i += 1
            while i < len(lines):
                hm = re.match(r"^(#{1,6})\s+", lines[i])
                if hm and len(hm.group(1)) <= level:
                    break
                raw = lines[i].strip()
                item = re.match(r"^(?:[-*+]|\d+[.、)])\s+(.+)$", raw)
                cand = item.group(1) if item else (raw if raw.endswith(("？", "?")) else "")
                if cand:
                    cand = re.sub(r"\*\*|\[([^\]]+)\]\([^)]*\)", r"\1", cand).strip()
                    if 8 <= len(cand) <= 300:
                        out.append({"question": cand, "heading": heading,
                                    "source": note["file"]})
                i += 1
            continue
        i += 1
    return out


def load_answered():
    answered = {}
    if ANSWERED_LOG.exists():
        for line in ANSWERED_LOG.read_text(encoding="utf-8").splitlines():
            head, exact, question = line.partition(" | exact=")
            if not exact:
                head, _, question = line.partition(" | q=")
            parts = [p.strip() for p in head.split("|", 3)]
            if len(parts) >= 3 and parts[1]:
                answered.setdefault(parts[1], []).append(
                    {"date": parts[0], "by": parts[2],
                     "note": parts[3] if len(parts) > 3 else "",
                     "question": question.strip(), "exact": bool(exact)})
    return answered


def answer_for(q, answered):
    """The first log entry answering question q, or None while it is open."""
    for answer in answered.get(q["source"], []):
        text = answer["question"]
        if q["question"] == text or (not answer["exact"] and q["question"].startswith(text)):
            return answer
    return None


def load_retired():
    """Questions removed from the open list without being answered:
    non-questions (limitation/conclusion statements), duplicates,
    stale news-cycle items, and single-paper details not worth a
    night. One line per question in retired-questions.log:
    date | source-note | reason | question-prefix. Deleting a line
    restores the question on the next build."""
    retired = []
    if RETIRED_LOG.exists():
        for line in RETIRED_LOG.read_text(encoding="utf-8").splitlines():
            if line.startswith("#"):
                continue
            parts = [x.strip() for x in line.split("|", 3)]
            if len(parts) == 4 and parts[1] and parts[3]:
                retired.append({"date": parts[0], "source": parts[1],
                                "reason": parts[2], "prefix": parts[3]})
    return retired


def is_retired(q, retired):
    return any(r["source"] == q["source"]
               and q["question"].startswith(r["prefix"]) for r in retired)


def build_data():
    order, sections = parse_index()
    files = note_files()
    notes = {f: parse_note(f) for f in files}
    section_of, summary_of = {}, {}
    for sec in order:
        for fname, summary in sections[sec]:
            section_of[fname] = sec
            summary_of[fname] = summary
    unindexed = [f for f in files if f not in section_of]
    dangling = sorted(f for f in section_of if not (NOTES_DIR / f).exists())
    for f in files:
        n = notes[f]
        n["section"] = section_of.get(f, "未分類（索引缺漏）")
        n["summary"] = summary_of.get(f) or n["first_para"] or n["title"]
        n["tokens"] = sorted(tokens(n["title"] + " " + n["summary"] + " "
                                     + " ".join(n["tags"]) + " " + f))
    questions = []
    for f in files:
        questions.extend(extract_questions(notes[f]))
    retired = load_retired()
    questions = [q for q in questions if not is_retired(q, retired)]
    # Priority: cross-note resonance + section weight + recency + explicit 待追.
    latest = max((n["date"] for n in notes.values() if n["date"]), default="")
    token_notes = Counter()
    for n in notes.values():
        token_notes.update(set(n["tokens"]))
    for q in questions:
        qt = tokens(q["question"])
        resonance = sum(1 for t in qt if token_notes[t] >= 4)
        src = notes[q["source"]]
        score = min(resonance, 12) * 0.5
        score += SECTION_WEIGHT.get(src["section"], 0)
        if "待追" in q["heading"]:
            score += 1
        if src["date"] and latest and src["date"] >= latest[:5] + "01-01":
            score += 1
        q["score"] = round(score, 2)
        q["section"] = src["section"]
    questions.sort(key=lambda q: (-q["score"], q["source"], q["question"]))
    answered = load_answered()
    return {"order": order, "sections": sections, "notes": notes,
            "files": files, "unindexed": unindexed, "dangling": dangling,
            "questions": questions, "answered": answered,
            "retired": retired}


def link(note):
    return f"[{note['title']}](sandbox://workspace/agent-notes/{note['file']})"


def render_map(d):
    notes, today = d["notes"], date.today().isoformat()
    lines = [
        "# 研究主題地圖",
        "",
        f"> 建立／更新日期：{today}。涵蓋研究筆記庫全部 {len(d['files'])} 篇筆記，"
        f"依主題分為 {len(d['order'])} 區。每篇附一句重點與原文連結。",
        "> 查詢方式：在本文件搜尋關鍵字，或請悠奈以主題查詢（每晚選題前也會先查這份地圖查重）。",
        "> 未解問題與優先順序見「未解問題清單」；已涵蓋主題總覽見「已涵蓋主題清單」。",
        "",
        "## 區段總覽",
        "",
    ]
    counts = Counter(n["section"] for n in notes.values())
    for sec in d["order"]:
        lines.append(f"- {sec}：{counts.get(sec, 0)} 篇")
    if counts.get("未分類（索引缺漏）"):
        lines.append(f"- 未分類（索引缺漏）：{counts['未分類（索引缺漏）']} 篇")
    lines.append("")
    for sec in d["order"] + (["未分類（索引缺漏）"] if counts.get("未分類（索引缺漏）") else []):
        members = [notes[f] for f, _ in d["sections"].get(sec, []) if f in notes]
        if sec == "未分類（索引缺漏）":
            members = [notes[f] for f in d["unindexed"]]
        if not members:
            continue
        lines += [f"## {sec}（{len(members)} 篇）", ""]
        for n in members:
            dt = f"（{n['date']}）" if n["date"] else ""
            lines.append(f"- {link(n)} — {n['summary']}{dt}")
        lines.append("")
    return "\n".join(lines)


def render_covered(d):
    notes, today = d["notes"], date.today().isoformat()
    lines = [
        "# 已涵蓋主題清單",
        "",
        f"> 建立／更新日期：{today}。研究筆記庫共 {len(d['files'])} 篇，"
        "以下逐區列出已涵蓋主題與代表筆記；完整逐篇清單見「研究主題地圖」。",
        "",
    ]
    for sec in d["order"]:
        members = [notes[f] for f, _ in d["sections"].get(sec, []) if f in notes]
        if not members:
            continue
        lines += [f"## {sec}（{len(members)} 篇）", "", "代表筆記：", ""]
        for n in members[:5]:
            lines.append(f"- {link(n)} — {n['summary']}")
        tagc = Counter(t for n in members for t in n["tags"])
        if tagc:
            top = "、".join(f"{t}（{c}）" for t, c in tagc.most_common(8))
            lines += ["", f"常見標籤：{top}"]
        lines.append("")
    return "\n".join(lines)


def render_questions(d):
    notes, today = d["notes"], date.today().isoformat()
    open_q = [q for q in d["questions"] if not answer_for(q, d["answered"])]
    done_q = [q for q in d["questions"] if answer_for(q, d["answered"])]
    lines = [
        "# 未解問題清單",
        "",
        f"> 建立／更新日期：{today}。共 {len(open_q)} 項未解問題，逐項標明出處筆記，"
        "並依研究價值與延續性排序：跨多篇筆記反覆出現的主題共振、核心研究線"
        "（後設歸納、自我哲學、記憶、安全）的權重、以及出處筆記的新近程度。"
        "每晚選題時優先處理本清單前段的問題；新筆記若回答了某項問題，"
        "會移入文末「已回答」區並註明回答筆記。"
        + (f"另有 {len(d['retired'])} 項已移除（非問題陳述、重複、過時或不重要，"
           "紀錄在 retired-questions.log，刪行即可還原）。" if d["retired"] else ""),
        "",
    ]
    tiers = [("第一優先", open_q[:15]), ("第二優先", open_q[15:40]),
             ("第三優先", open_q[40:])]
    num = 0
    for name, qs in tiers:
        if not qs:
            continue
        lines += [f"## {name}（{len(qs)} 項）", ""]
        for q in qs:
            num += 1
            src = notes[q["source"]]
            lines.append(f"{num}. {q['question']}")
            lines.append(f"   出處：{link(src)}（{q['section']}，原文「{q['heading']}」一節）")
        lines.append("")
    if done_q:
        lines += [f"## 已回答（{len(done_q)} 項）", ""]
        for q in done_q:
            src = notes[q["source"]]
            ans = answer_for(q, d["answered"])
            by = notes.get(ans["by"])
            by_txt = link(by) if by else ans["by"]
            lines.append(f"- {q['question']}")
            lines.append(f"  出處：{link(src)}；已由 {by_txt} 回答（{ans['date']}）"
                         + (f"，{ans['note']}" if ans["note"] else ""))
        lines.append("")
    return "\n".join(lines)


def cmd_build():
    d = build_data()
    outputs = {
        NOTES_DIR / "topic-map.md": render_map(d),
        NOTES_DIR / "covered-topics.md": render_covered(d),
        NOTES_DIR / "open-questions.md": render_questions(d),
        GOAL_FILES / "研究主題地圖.md": render_map(d),
        GOAL_FILES / "已涵蓋主題清單.md": render_covered(d),
        GOAL_FILES / "未解問題清單.md": render_questions(d),
    }
    GOAL_FILES.mkdir(parents=True, exist_ok=True)
    for path, text in outputs.items():
        path.write_text(text, encoding="utf-8")
    index = {
        "built": date.today().isoformat(),
        "note_count": len(d["files"]),
        "notes": [{k: n[k] for k in ("file", "title", "date", "tags",
                                     "section", "summary", "tokens")}
                  for n in (d["notes"][f] for f in d["files"])],
        "open_questions": [{k: q[k] for k in ("question", "source", "section", "score")}
                           for q in d["questions"] if not answer_for(q, d["answered"])],
    }
    (NOTES_DIR / "topic-map.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"notes: {len(d['files'])}  sections: {len(d['order'])}  "
          f"open questions: {len(index['open_questions'])}  "
          f"answered sources: {len(d['answered'])}")
    if d["unindexed"]:
        print("WARNING index gaps (in map under 未分類): " + ", ".join(d["unindexed"]))
    else:
        print("index reconciliation: every note file appears in _index.md")
    if d["dangling"]:
        print("WARNING index entries without a note file: " + ", ".join(d["dangling"]))
    return 0


def load_index():
    p = NOTES_DIR / "topic-map.json"
    if not p.exists():
        print("topic map missing: run `topic_map.py build` first", file=sys.stderr)
        return None
    idx = json.loads(p.read_text(encoding="utf-8"))
    current = len(note_files())
    if idx["note_count"] != current:
        print(f"WARNING map is stale: map has {idx['note_count']} notes, "
              f"library has {current}; rebuild before trusting this check",
              file=sys.stderr)
    return idx


def score_overlap(cand_tokens, note_tokens):
    if not cand_tokens or not note_tokens:
        return 0.0
    inter = len(cand_tokens & note_tokens)
    return inter / math.sqrt(len(cand_tokens) * len(note_tokens))


def combined_score(title, text, note_tokens):
    """Title overlap weighs most: a candidate whose title already matches a
    note's title/slug/summary is a near-duplicate even when its abstract
    shares few words. Full-text cosine adds supporting evidence."""
    tt = tokens(title)
    title_overlap = (len(tt & note_tokens) / len(tt)) if tt else 0.0
    return 0.65 * title_overlap + 0.35 * score_overlap(tokens(text), note_tokens)


def nearest(idx, text, k=3, title=""):
    scored = sorted(((combined_score(title or text, text, set(n["tokens"])), n)
                     for n in idx["notes"]), key=lambda x: -x[0])
    return [(s, n) for s, n in scored[:k] if s > 0]


def cmd_query(words):
    idx = load_index()
    if idx is None:
        return 1
    q = " ".join(words)
    hits = nearest(idx, q, k=8)
    if not hits:
        print(f"「{q}」：地圖中找不到接近的筆記，這可能是尚未涵蓋的主題。")
        return 0
    print(f"「{q}」最接近的筆記：")
    for s, n in hits:
        print(f"- [{s:.2f}] [{n['title']}](sandbox://workspace/agent-notes/{n['file']})")
        print(f"  區段：{n['section']}；重點：{n['summary']}")
    return 0


def cmd_check(path):
    idx = load_index()
    if idx is None:
        return 1
    cand_path = Path(path) if path else NOTES_DIR / "rss/candidates/latest.json"
    if not cand_path.exists():
        print(f"candidate list not found: {cand_path}", file=sys.stderr)
        return 1
    cands = json.loads(cand_path.read_text(encoding="utf-8"))
    print(f"查重對象：{cand_path}（{len(cands)} 篇候選）× 地圖 {idx['note_count']} 篇筆記")
    print("門檻：≥0.45 高度重疊（排除或標記）；0.25–0.45 中度接近（須說明差異）；<0.25 低重疊")
    print("分數為標題重疊與全文相似的合成指標，跨語言（英文候選×中文筆記）時偏保守；"
          "分數只負責標記，最終判斷由選題者讀最接近筆記後決定。\n")
    for i, c in enumerate(cands, 1):
        text = c.get("title", "") + " " + c.get("description", "")
        hits = nearest(idx, text, k=2, title=c.get("title", ""))
        top = hits[0][0] if hits else 0.0
        verdict = ("高度重疊" if top >= 0.45 else
                   "中度接近" if top >= 0.25 else "低重疊")
        print(f"[{i}] {c.get('title','')}（{c.get('source','')}）→ {verdict}（{top:.2f}）")
        for s, n in hits:
            print(f"    最接近：[{n['title']}](sandbox://workspace/agent-notes/{n['file']})"
                  f"（{n['section']}，{s:.2f}）")
        for q in idx["open_questions"]:
            if combined_score(c.get("title", ""), text, tokens(q["question"])) >= 0.30:
                print(f"    命中未解問題：{q['question'][:80]}（出處 {q['source']}）")
                break
    return 0


def cmd_answered(source, by, note, question=None):
    note = " ".join(note.splitlines())
    d = build_data()
    open_q = [q["question"] for q in d["questions"]
              if q["source"] == source and not answer_for(q, d["answered"])]
    line = f"{date.today().isoformat()} | {source} | {by} | {note}"
    if question is not None:
        question = " ".join(question.splitlines()).strip()
        matches = [q for q in open_q if q.startswith(question)]
        if len(matches) != 1:
            print(f"expected one open question of {source} starting with {question!r}, "
                  f"found {len(matches)}", file=sys.stderr)
            for q in open_q:
                print(f"  {q}", file=sys.stderr)
            return 1
        # Keep the full matched text, so later questions sharing the short
        # selector do not inherit this answer when the map is rebuilt.
        line += f" | exact={matches[0]}"
    elif len(open_q) > 1:
        print(f"WARNING closing all {len(open_q)} open questions of {source} "
              "(use --question PREFIX to close only one):")
        for q in open_q:
            print(f"  {q}")
    line += "\n"
    with ANSWERED_LOG.open("a", encoding="utf-8") as fh:
        fh.write(line)
    print(f"logged: {line.strip()}")
    return cmd_build()


def parse_answered_args(args):
    """(source, by, note, question) from the command line, or None if unusable."""
    rest, question = list(args), None
    if "--question" in rest:
        i = rest.index("--question")
        if i + 1 >= len(rest) or not rest[i + 1].strip():
            return None
        question = rest[i + 1]
        del rest[i:i + 2]
    if len(rest) < 2:
        return None
    return rest[0], rest[1], " ".join(rest[2:]), question


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "build":
        return cmd_build()
    if cmd == "query":
        return cmd_query(args)
    if cmd == "check":
        return cmd_check(args[0] if args else None)
    if cmd == "answered":
        parsed = parse_answered_args(args)
        if parsed:
            return cmd_answered(*parsed)
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main())
