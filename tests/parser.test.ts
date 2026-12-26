import { expect, test } from "bun:test";
import { contractIssues, parseFiles } from "./library";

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
