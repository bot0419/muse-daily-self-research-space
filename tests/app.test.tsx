import { afterEach, expect, test } from "bun:test";
import { setTestActions } from "@hatch/space-sdk/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Actions } from "../space/server/src/actions";
import { App } from "../space/client/src/App";
import { parseFiles } from "./library";

let root: Root | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
});

async function settle(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function renderApp(
  files: Record<string, string>,
  overrides: Record<string, (args: unknown) => Promise<unknown>> = {},
) {
  const library = await parseFiles(files);
  const ctx = { executePrivileged: async () => library as never };
  setTestActions({
    getLibrary: () => Actions.getLibrary.handler(ctx, {}),
    getNote: (args) => Actions.getNote.handler(ctx, args as { fileName: string }),
    searchNotes: (args) => Actions.searchNotes.handler(ctx, args as { query: string }),
    ...overrides,
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root!.render(<QueryClientProvider client={client}><App /></QueryClientProvider>));
  await settle(10);
  return host;
}

test("the home page lists index categories", async () => {
  const host = await renderApp({
    "_index.md": "# 索引\n\n## 甲類\n\n- [一](a.md)\n",
    "a.md": "---\ndate: 2026-01-01\ntags: [x]\n---\n\n# 筆記一\n\n內文\n",
  });
  expect(host.textContent).toContain("甲類");
  expect(host.textContent).toContain("筆記一");
});

const INDEXED = {
  "_index.md": "# 索引\n\n## 甲類\n\n- [一](a.md)\n",
  "a.md": "# 筆記一\n\n內文\n",
};

const searchInput = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[type="search"]')!;

async function search(host: HTMLElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(searchInput(host), text);
    searchInput(host).dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  });
  await settle(350);
  await settle(10);
}

async function click(host: HTMLElement, label: string) {
  const button = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes(label));
  if (!button) throw new Error(`no button: ${label}`);
  await act(async () => button.click());
  await settle(10);
}

const main = (host: HTMLElement) => host.querySelector("main")!.textContent;

test("a removed file shows a download error without closing the note", async () => {
  const host = await renderApp(INDEXED, { downloadNote: async () => ({ base64: null }) });
  await click(host, "甲類");
  await click(host, "筆記一");
  await click(host, "下載 Markdown");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("下載失敗");
  expect(host.querySelector("article")?.textContent).toContain("內文");
});

test("denied clipboard access selects the complete raw Markdown for manual copying", async () => {
  const raw = "---\ntags: [書]\n---\n\n# 筆記一\n\n## 一句話\n\n摘要\n\n正文\n";
  const host = await renderApp(INDEXED, { downloadNote: async () => ({ base64: Buffer.from(raw).toString("base64") }) });
  await click(host, "甲類");
  await click(host, "筆記一");
  const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="更多 Markdown 操作"]')!;
  await act(async () => toggle.click());
  await settle(10);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  try {
    await click(host, "複製原文");
    const field = host.querySelector<HTMLTextAreaElement>("dialog[open] textarea")!;
    expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(raw);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="關閉原文"]')!.click());
    expect(host.querySelector("dialog[open]")).toBeNull();
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

test("the featured section and article have independent targets for duplicate headings", async () => {
  const host = await renderApp({
    ...INDEXED,
    "a.md": "# 筆記一\n\n### 重複\n\n## 一句話\n\n## 一句話\n\n摘要\n\n### 重複\n\n## 一句話\n\n保留正文\n\n### 重複\n",
  });
  await click(host, "甲類");
  await click(host, "筆記一");
  const targets = Array.from(host.querySelectorAll("section[id], .note-body [id]"));
  expect(targets.map((el) => el.id)).toEqual(["一句話", "featured:重複", "重複-2", "一句話-2", "一句話-3", "重複-3"]);
  expect(host.querySelector("article")?.textContent).toContain("保留正文");
  const buttons = host.querySelectorAll<HTMLButtonElement>("details li button");
  await act(async () => buttons[5]!.click());
  expect(document.activeElement === targets[5]).toBe(true);
});

test("choosing a category leaves the search", async () => {
  const host = await renderApp(INDEXED);
  await search(host, "內文");
  expect(main(host)).toContain("搜尋「內文」");
  await click(host, "甲類");
  expect(searchInput(host).value).toBe("");
  expect(main(host)).not.toContain("搜尋「");
  expect(host.querySelector("main h1")?.textContent).toBe("甲類");
  expect(main(host)).toContain("筆記一");
});

test("a failed search says so instead of claiming no matches", async () => {
  const host = await renderApp(INDEXED, { searchNotes: async () => Promise.reject(new Error("boom")) });
  await search(host, "內文");
  expect(main(host)).toContain("搜尋失敗，請稍後再試一次。");
  expect(main(host)).not.toContain("沒有筆記提到");
  expect(searchInput(host).maxLength).toBe(100);
});

test("a note missing from the index is reachable through its own group", async () => {
  const host = await renderApp({ ...INDEXED, "lost.md": "# 漏網筆記\n\n內容\n" });
  expect(main(host)).toContain("（1 個分類）");
  await click(host, "未分類（索引缺漏）");
  expect(main(host)).toContain("漏網筆記");
  expect(main(host)).not.toContain("筆記一");
});

test("a complete index has no unindexed group", async () => {
  const host = await renderApp(INDEXED);
  expect(host.textContent).not.toContain("未分類（索引缺漏）");
});

test("going back from a search hit returns to the results", async () => {
  const host = await renderApp(INDEXED);
  await search(host, "內文");
  await click(host, "內文命中");
  expect(host.querySelector("article")?.textContent).toContain("內文");
  await click(host, "回到書庫");
  expect(main(host)).toContain("搜尋「內文」");
});
