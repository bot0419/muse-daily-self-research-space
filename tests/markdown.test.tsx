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
  const { notes } = await parseFiles({ "_index.md": "# 索引", "a.md": markdown });
  const seen: (string | null)[][] = [];
  for (let i = 0; i < 3; i++) {
    // A new callback each time defeats memo.
    await render(<NoteMarkdown markdown={markdown} toc={notes[0]!.toc} onOpenNote={() => undefined} />);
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
  await render(<NoteMarkdown markdown={note.body} toc={note.toc} onOpenNote={() => undefined} />);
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

test("note links decode one basename and never expose a filename as a scheme", async () => {
  const opened: string[] = [];
  const markdown = [
    "[甲](sandbox://workspace/agent-notes/筆記.md#章)",
    "[乙](./%E7%AD%86%E8%A8%98.md)",
    "[丙](sandbox://workspace/agent-notes/javascript:example.md)",
    "[丁](sandbox://workspace/agent-notes/x%2Fy.md)",
    "[戊](sandbox://workspace/agent-notes/%FF.md)",
  ].join("\n\n");
  await render(<NoteMarkdown markdown={markdown} onOpenNote={(name) => opened.push(name)} />);
  const links = Array.from(host.querySelectorAll("a"));
  expect(links[2]!.getAttribute("href")).toBe("./javascript%3Aexample.md");
  for (const link of links) {
    link.addEventListener("click", (event) => event.preventDefault());
    await act(async () => link.click());
  }
  expect(opened).toEqual(["筆記.md", "筆記.md", "javascript:example.md"]);
});

test("local fragments reach featured and deep headings outside the body TOC", async () => {
  const { notes } = await parseFiles({
    "_index.md": "# 索引",
    "a.md": "# A\n## 一句話\n### Summary\n## Body\n##### Details\n[摘要](#summary) [內容](#details)",
  });
  const note = notes[0]!;
  const open = () => undefined;
  await render(<>
    <NoteMarkdown markdown={note.featured!} toc={note.toc} section="featured" onOpenNote={open} />
    <NoteMarkdown markdown={note.body} toc={note.toc} section="body" onOpenNote={open} />
  </>);
  const links = host.querySelectorAll("a");
  expect(links[0]!.getAttribute("href")).toBe(`#${host.querySelector("h3")!.id}`);
  expect(links[1]!.getAttribute("href")).toBe(`#${host.querySelector("h5")!.id}`);
});

test("the footnote section heading keeps its generated id", async () => {
  await render(<NoteMarkdown markdown={"## 甲\n\n內文[^1]\n\n[^1]: 註\n"} onOpenNote={() => undefined} />);
  expect(host.querySelector("h2.sr-only")?.getAttribute("id")).toBe("footnote-label");
});
