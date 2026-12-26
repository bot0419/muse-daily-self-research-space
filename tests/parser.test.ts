import { expect, test } from "bun:test";
import { contractIssues, parseFiles } from "./library";
import { PrivilegedHandlers } from "../space/server/src/privileged";

const INDEX = "# 索引\n\n## 甲類\n\n- [甲一](a.md)\n\n## 乙類\n\n- [乙一](b.md)\n";

const A = [
  "---",
  "date: 2026-02-03",
  "tags: [記憶, agent]",
  "---",
  "",
  "# 筆記甲",
  "",
  "## 一句話",
  "",
  "重點只有一句。",
  "",
  "## 內容",
  "",
  "第一段正文，參見[乙](b.md)。",
  "",
  "## 待追問題",
  "",
  "- 第一個問題？",
  "- 第二個問題？",
  "",
  "## 參考來源",
  "",
  "- [來源甲](https://example.com/a)",
  "- https://example.com/b",
  "",
].join("\n");

const B = "# 筆記乙\n\nStarted: 2026-01-05\nTags: x、y\n\n## 內容\n\n乙的正文。\n";

test("downloads preserve the original bytes beyond the reader's display limit", async () => {
  const raw = "\uFEFF" + A.replaceAll("\n", "\r\n") + "字".repeat(100_001) + "\r\n";
  await parseFiles({ "_index.md": INDEX, "a.md": raw, "README.md": "" });
  const { base64 } = await PrivilegedHandlers.readNoteSource({ fileName: "a.md" });
  expect(base64).toBe(Buffer.from(raw).toString("base64"));
  expect(await PrivilegedHandlers.readNoteSource({ fileName: "README.md" })).toEqual({ base64: "" });
});

test("downloads accept only exact filenames of readable Markdown pages", async () => {
  await parseFiles({ "_index.md": INDEX, "a.md": A, "private.txt": "private" });
  for (const fileName of ["_index.md", "private.txt", "missing.md", "../library/a.md", "./a.md"]) {
    expect(await PrivilegedHandlers.readNoteSource({ fileName })).toEqual({ base64: null });
  }
});

test("parses headers, index data, sections and cross-references", async () => {
  const library = await parseFiles({ "_index.md": INDEX, "a.md": A, "b.md": B });
  expect(contractIssues(library)).toEqual([]);
  expect(library.categories).toEqual([
    { name: "甲類", noteCount: 1 },
    { name: "乙類", noteCount: 1 },
  ]);
  const [a, b] = library.notes;

  expect(a?.title).toBe("筆記甲");
  expect(a?.startedDate).toBe("2026-02-03");
  expect(a?.tags).toEqual(["記憶", "agent"]);
  expect(a?.category).toBe("甲類");
  expect(a?.indexOrder).toBe(0);
  expect(a?.openQuestions).toEqual(["第一個問題？", "第二個問題？"]);
  expect(a?.sources).toEqual([
    { label: "來源甲", url: "https://example.com/a" },
    { label: "https://example.com/b", url: "https://example.com/b" },
  ]);
  expect(a?.featured).toBe("重點只有一句。");
  expect(a?.featuredHeading).toBe("一句話");
  expect(a?.body).not.toContain("重點只有一句");
  expect(a?.body).toContain("第一段正文");
  expect(a?.outgoing).toEqual(["b.md"]);
  expect(a?.incoming).toEqual([]);

  expect(b?.startedDate).toBe("2026-01-05");
  expect(b?.tags).toEqual(["x", "y"]);
  expect(b?.category).toBe("乙類");
  expect(b?.indexOrder).toBe(1);
  expect(b?.body).toBe("## 內容\n\n乙的正文。");
  expect(b?.outgoing).toEqual([]);
  expect(b?.incoming).toEqual(["a.md"]);
});

const NOTICE = "（這份內容超過閱讀器的長度上限，後面的部分沒有顯示，全文請看原始檔案。）";

async function parseNote(text: string) {
  const library = await parseFiles({ "_index.md": "# 索引\n", "a.md": text });
  expect(contractIssues(library)).toEqual([]);
  return library.notes[0]!;
}

test("an over-long body is cut and says so; charCount keeps the full length", async () => {
  const body = `${"字".repeat(99).concat("\n").repeat(1000)}${"尾".repeat(1)}`;
  expect(body.length).toBe(100001);
  const note = await parseNote(`# t\n\n${body}\n`);
  expect(note.body.length).toBeLessThanOrEqual(100000);
  expect(note.body.endsWith(`\n\n${NOTICE}`)).toBe(true);
  expect(note.charCount).toBe(100001);
});

test("a cut inside a fence closes the fence", async () => {
  for (const fence of ["```", "~~~"]) {
    const note = await parseNote(`# t\n\n${fence}\n${"code line\n".repeat(11000)}${fence}\n`);
    expect(note.body.length).toBeLessThanOrEqual(100000);
    expect(note.body.endsWith(`code line\n${fence}\n\n${NOTICE}`)).toBe(true);
  }
});

test("an over-long single line is hard cut", async () => {
  const note = await parseNote(`# t\n\n${"a".repeat(100001)}\n`);
  expect(note.body.length).toBeLessThanOrEqual(100000);
  expect(note.body.endsWith(NOTICE)).toBe(true);
});

test("oversized headings, titles and lists stay within the contract", async () => {
  const heading = await parseNote(`# t\n\n## ${"長".repeat(400)}\n\n## ${"長".repeat(400)}\n`);
  expect(heading.toc.map((t) => t.anchor)).toEqual(["長".repeat(280), `${"長".repeat(280)}-2`]);
  expect((await parseNote(`# ${"題".repeat(1500)}\n`)).title).toBe("題".repeat(1000));
  const sources = Array.from({ length: 250 }, (_, i) => `- https://example.com/${i}`).join("\n");
  expect((await parseNote(`# t\n\n## 參考來源\n\n${sources}\n`)).sources).toHaveLength(200);
  const questions = Array.from({ length: 120 }, (_, i) => `- 問題 ${i}？`).join("\n");
  expect((await parseNote(`# t\n\n## 待追問題\n\n${questions}\n`)).openQuestions).toHaveLength(100);
  const long = `https://example.com/${"x".repeat(2100)}`;
  const note = await parseNote(`# t\n\n## 參考來源\n\n- ${long}\n- https://example.com/ok\n`);
  expect(note.sources.map((s) => s.url)).toEqual(["https://example.com/ok"]);
});

test("an ordinary note is not altered", async () => {
  const note = await parseNote("# t\n\n## 甲\n\n內文\n");
  expect(note.body).toBe("## 甲\n\n內文");
  expect(note.charCount).toBe(note.body.length);
});

test("only visible headings get unique anchors and truncation keeps complete characters", async () => {
  const title = "題".repeat(999);
  const note = await parseNote(
    `# ${title}𠮷尾\n\n## A\n## A-2\n## A\n## Footnote label\n\n\`\`\`\`\n\`\`\`\n## 隱藏\n\`\`\`\`\n\n${"長".repeat(100001)}\n## 截斷`,
  );
  expect(note.title).toBe(title);
  expect(note.toc.map((t) => t.anchor)).toEqual(["a", "a-2", "a-3", "footnote-label-2"]);
});

test("encoded library links resolve both directions without importing external links", async () => {
  const { notes } = await parseFiles({
    "_index.md": INDEX,
    "a.md": "# A\n\n[甲](sandbox://workspace/agent-notes/%E7%AD%86.md)\n[乙](https://example.org/b.md)",
    "b.md": "# B",
    "筆.md": "# 甲",
  });
  expect(notes[0]!.outgoing).toEqual(["筆.md"]);
  expect(notes[2]!.incoming).toEqual(["a.md"]);
});

test("source URLs keep balanced parentheses and labels keep brackets", async () => {
  const wiki = "https://en.wikipedia.org/wiki/Mercury_(planet)";
  const bare = "https://en.wikipedia.org/wiki/Venus_(planet)";
  const note = await parseNote(
    [
      "# t",
      "",
      "## 參考來源",
      "",
      `- [水星](${wiki})`,
      `- 金星（${bare}）`,
      "- [[2501.1] T](https://arxiv.org/abs/1)",
      "- <https://example.com/a>",
      "",
    ].join("\n"),
  );
  expect(note.sources).toEqual([
    { label: "水星", url: wiki },
    { label: "[2501.1] T", url: "https://arxiv.org/abs/1" },
    { label: bare, url: bare },
    { label: "https://example.com/a", url: "https://example.com/a" },
  ]);
});

test("a body line starting with Tags: stays when frontmatter has tags", async () => {
  const note = await parseNote("---\ntags: [x]\n---\n\n# t\n\n## 甲\n\nTags: 這是內文\n");
  expect(note.tags).toEqual(["x"]);
  expect(note.body).toContain("Tags: 這是內文");
});

test("an index entry without a file is not counted", async () => {
  const library = await parseFiles({
    "_index.md": "# 索引\n\n## 甲類\n\n- [一](a.md)\n- [沒了](gone.md)\n",
    "a.md": "# t\n",
  });
  expect(library.categories).toEqual([{ name: "甲類", noteCount: 1 }]);
});
