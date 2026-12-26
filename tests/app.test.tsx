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

async function renderApp(files: Record<string, string>) {
  const library = await parseFiles(files);
  const ctx = { executePrivileged: async () => library as never };
  setTestActions({
    getLibrary: () => Actions.getLibrary.handler(ctx, {}),
    getNote: (args) => Actions.getNote.handler(ctx, args as { fileName: string }),
    searchNotes: (args) => Actions.searchNotes.handler(ctx, args as { query: string }),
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
