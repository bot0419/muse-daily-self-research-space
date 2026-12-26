import { afterEach, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NoteMarkdown } from "../space/client/src/Markdown";
import { parseFiles } from "./library";

let root: Root | null = null;
let host: HTMLElement;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
});

async function render(node: ReactNode) {
  if (!root) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => root!.render(node));
  return host;
}

const headingIds = () =>
  Array.from(host.querySelectorAll("h2, h3, h4")).map((h) => h.getAttribute("id")).filter(Boolean);

test("heading ids are stable across re-renders", async () => {
  const markdown = "## 甲\n\n## 甲\n\n### 乙\n";
  const seen: (string | null)[][] = [];
  for (let i = 0; i < 3; i++) {
    // A new callback each time defeats memo.
    await render(<NoteMarkdown markdown={markdown} onOpenNote={() => undefined} />);
    seen.push(headingIds());
  }
  expect(seen).toEqual([["甲", "甲-2", "乙"], ["甲", "甲-2", "乙"], ["甲", "甲-2", "乙"]]);
});

test("heading ids match the parser's table of contents", async () => {
  const body = [
    "## 甲",
    "",
    "## 甲",
    "",
    "## D_KL 的意義",
    "",
    "## $x^2$ 平方",
    "",
    "### **粗體** 與 [連結](b.md)",
    "",
    "## 比較 <tag> 語法",
    "",
    `## ${"長".repeat(400)}`,
    "",
    "```",
    "## 不是標題",
    "```",
    "",
    "> ## 引文",
    "",
  ].join("\n");
  const library = await parseFiles({ "_index.md": "# 索引\n", "a.md": `# 標題\n\n${body}` });
  const note = library.notes[0]!;
  await render(<NoteMarkdown markdown={note.body} onOpenNote={() => undefined} />);
  expect(note.toc).toHaveLength(7);
  expect(headingIds()).toEqual(note.toc.map((t) => t.anchor));
  expect(host.querySelector("blockquote h2")?.getAttribute("id")).toBeNull();
});

test("sandbox note links open the note; unsafe links stay neutralized", async () => {
  const opened: string[] = [];
  await render(
    <NoteMarkdown
      markdown={[
        "[筆記](sandbox://workspace/agent-notes/a.md)",
        "[壞](javascript:alert(1))",
        "[外](sandbox://workspace/other/a.md)",
      ].join("\n\n")}
      onOpenNote={(name) => opened.push(name)}
    />,
  );
  const [note, script, other] = Array.from(host.querySelectorAll("a"));
  await act(async () => note!.click());
  expect(opened).toEqual(["a.md"]);
  expect(script!.getAttribute("href")).not.toContain("alert");
  expect(other!.getAttribute("href")).not.toContain("sandbox:");
});

test("the footnote section heading keeps its generated id", async () => {
  await render(<NoteMarkdown markdown={"## 甲\n\n內文[^1]\n\n[^1]: 註\n"} onOpenNote={() => undefined} />);
  expect(host.querySelector("h2.sr-only")?.getAttribute("id")).toBe("footnote-label");
});
