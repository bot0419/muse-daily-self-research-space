// Privileged host handlers for 研究筆記閱讀器.
//
// The reader's content is produced purely by code: `readNoteLibrary` reads
// the Markdown files in the space's own `library/` folder and parses them
// with the deterministic rules below. Nothing is summarized or reworded —
// every string in the result is either copied verbatim from a file (title,
// index line, body, source links, open questions, the featured 一句話
// section, the provenance banner) or computed by counting (characters,
// categories, reading minutes). Dates and tags are reported only when the
// note itself carries a `Started:` / `Tags:` line; they are never invented.
//
// Why the copies in `library/`: privileged handlers run in a host sandbox
// confined to the space's own directory tree, so they cannot read
// ~/workspace/agent-notes/ directly. The nightly research job copies the
// .md files byte-for-byte into `library/` right after it writes and
// verifies the new note (a plain file copy — it never reads or rewrites
// their content). There is no database: every action call runs this
// handler and parses the copies fresh, so a newly copied file appears on
// the next page load with no refresh step and no stored parse to go stale.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";

// NOTE: the argument of definePrivilegedContracts is copied verbatim into
// the generated contract module, so every schema must be written inline
// here — it cannot reference local constants.
export const Privileged = definePrivilegedContracts({
  readNoteLibrary: {
    request: z.object({}),
    response: z.object({
      parsedAt: z.string().max(64),
      totalNotes: z.number().int().nonnegative(),
      totalCategories: z.number().int().nonnegative(),
      totalChars: z.number().int().nonnegative(),
      categories: z
        .array(
          z.object({
            name: z.string().max(200),
            noteCount: z.number().int().nonnegative(),
          }),
        )
        .max(100),
      notes: z
        .array(
          z.object({
            fileName: z.string().max(300),
            kind: z.enum(["note", "doc"]),
            title: z.string().max(1000),
            category: z.string().max(200).nullable(),
            indexLine: z.string().max(4000).nullable(),
            indexOrder: z.number().int(),
            startedDate: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .nullable(),
            tags: z.array(z.string().max(200)).max(50),
            charCount: z.number().int().nonnegative(),
            readingMinutes: z.number().int().positive(),
            excerpt: z.string().max(1000),
            featured: z.string().max(30000).nullable(),
            featuredHeading: z.string().max(300).nullable(),
            provenance: z.string().max(2000).nullable(),
            toc: z
              .array(
                z.object({
                  level: z.number().int().min(2).max(4),
                  text: z.string().max(300),
                  anchor: z.string().max(300),
                }),
              )
              .max(300),
            sources: z
              .array(
                z.object({
                  label: z.string().max(1000),
                  url: z.string().max(2000),
                }),
              )
              .max(200),
            openQuestions: z.array(z.string().max(4000)).max(100),
            outgoing: z.array(z.string().max(300)).max(500),
            incoming: z.array(z.string().max(300)).max(500),
            body: z.string().max(100000),
          }),
        )
        .max(2000),
    }),
  },
});

type TocItem = { level: number; text: string; anchor: string };
type SourceLink = { label: string; url: string };
type LibraryResult = {
  parsedAt: string;
  totalNotes: number;
  totalCategories: number;
  totalChars: number;
  categories: { name: string; noteCount: number }[];
  notes: {
    fileName: string;
    kind: "note" | "doc";
    title: string;
    category: string | null;
    indexLine: string | null;
    indexOrder: number;
    startedDate: string | null;
    tags: string[];
    charCount: number;
    readingMinutes: number;
    excerpt: string;
    featured: string | null;
    featuredHeading: string | null;
    provenance: string | null;
    toc: TocItem[];
    sources: SourceLink[];
    openQuestions: string[];
    outgoing: string[];
    incoming: string[];
    body: string;
  }[];
};

export const PrivilegedHandlers = definePrivilegedHandlers(Privileged, {
  readNoteLibrary: async () => parseLibrary(),
});

// ---------------------------------------------------------------------------
// Deterministic Markdown parsing. No model is involved anywhere below.
// ---------------------------------------------------------------------------

const LIBRARY_DIR = join(process.cwd(), "library");
const INDEX_FILE = "_index.md";
// Library-level documents written by tooling (topic_map.py) or kept as the
// workspace README; they are readable documents in their own group, not
// research notes, and never take part in note cross-reference relations.
const DOC_FILES = ["topic-map.md", "covered-topics.md", "open-questions.md", "README.md"];

// Must mirror the response contract above, which cannot reference constants.
// One oversized value would otherwise fail the whole response.
const LIMITS = {
  title: 1000,
  indexLine: 4000,
  category: 200,
  tags: 50,
  tag: 200,
  excerpt: 1000,
  featured: 30000,
  featuredHeading: 300,
  provenance: 2000,
  toc: 300,
  tocText: 300,
  sources: 200,
  sourceLabel: 1000,
  sourceUrl: 2000,
  openQuestions: 100,
  openQuestion: 4000,
  refs: 500,
  ref: 300,
  body: 100000,
  slug: 280, // leaves room for the duplicate suffix within the anchor limit
} as const;

const TRUNCATION_NOTICE =
  "（這份內容超過閱讀器的長度上限，後面的部分沒有顯示，全文請看原始檔案。）";

// Cut over-long Markdown at a line boundary, close a fence the cut left open,
// and say so in a paragraph of its own. The result fits within `limit`.
function clampMarkdown(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const room = limit - TRUNCATION_NOTICE.length - 2 - 4; // "\n\n" and "\n```"
  const newline = text.lastIndexOf("\n", room);
  const cut = text.slice(0, newline > 0 ? newline : room);
  let openFence = "";
  for (const line of cut.split("\n")) {
    const marker = line.match(/^\s*(```|~~~)/)?.[1];
    if (marker) openFence = openFence ? "" : marker;
  }
  return `${cut}${openFence ? `\n${openFence}` : ""}\n\n${TRUNCATION_NOTICE}`;
}

// charCount and readingMinutes are computed by the caller from the full body.
function clampNote(note: LibraryResult["notes"][number]): LibraryResult["notes"][number] {
  const refs = (list: string[]) => list.slice(0, LIMITS.refs).map((r) => r.slice(0, LIMITS.ref));
  return {
    ...note,
    title: note.title.slice(0, LIMITS.title),
    category: note.category?.slice(0, LIMITS.category) ?? null,
    indexLine: note.indexLine?.slice(0, LIMITS.indexLine) ?? null,
    tags: note.tags.slice(0, LIMITS.tags).map((t) => t.slice(0, LIMITS.tag)),
    excerpt: note.excerpt.slice(0, LIMITS.excerpt),
    featured: note.featured === null ? null : clampMarkdown(note.featured, LIMITS.featured),
    featuredHeading: note.featuredHeading?.slice(0, LIMITS.featuredHeading) ?? null,
    provenance: note.provenance?.slice(0, LIMITS.provenance) ?? null,
    toc: note.toc.slice(0, LIMITS.toc).map((item) => ({
      level: item.level,
      text: item.text.slice(0, LIMITS.tocText),
      anchor: item.anchor,
    })),
    sources: note.sources
      // A cut URL points somewhere else, so an over-long one is dropped.
      .filter((s) => s.url.length <= LIMITS.sourceUrl)
      .slice(0, LIMITS.sources)
      .map((s) => ({ label: s.label.slice(0, LIMITS.sourceLabel), url: s.url })),
    openQuestions: note.openQuestions
      .slice(0, LIMITS.openQuestions)
      .map((q) => q.slice(0, LIMITS.openQuestion)),
    outgoing: refs(note.outgoing),
    incoming: refs(note.incoming),
    body: clampMarkdown(note.body, LIMITS.body),
  };
}

const REF_HEADING = /^(參考資料|參考來源|參考文獻|參考|來源|引用來源)$/;
const QUESTION_HEADING = /待追|開放問題|未解|未解決|未完成的問題/;

function slugify(text: string, seen: Map<string, number>): string {
  const plain = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim()
    .toLowerCase();
  let base = plain.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  if (!base) base = "section";
  base = base.slice(0, LIMITS.slug);
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n === 0 ? base : `${base}-${n + 1}`;
}

function plainText(md: string): string {
  // Strip Markdown syntax while keeping every word: link and image syntax
  // keep their text, code ticks keep the code text, heading / blockquote /
  // list markers and emphasis delimiters are removed. An underscore that
  // is part of a word (v_R, execute_python) is not an emphasis delimiter
  // and is kept. Mirrors stripMarkdownSyntax in actions.ts.
  let t = md;
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  t = t.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  t = t.replace(/\[\^[^\]]+\]/g, "");
  t = t.replace(/<((?:https?|mailto):[^>\s]+)>/g, "$1");
  t = t.replace(/<\/?[A-Za-z][^>]*>/g, "");
  t = t
    .split("\n")
    .map((line) =>
      /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line)
        ? ""
        : line
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/^\s*(?:[-*+]|\d{1,3}[.)、])\s+/, "")
        .replace(/^\|/, "")
        .replace(/\|\s*$/, ""),
    )
    .join(" ");
  t = t.replace(/\|/g, " ");
  t = t.replace(/`{1,3}([^`]*)`{1,3}/g, "$1");
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1");
  t = t.replace(/\*([^*]+)\*/g, "$1");
  t = t.replace(/__([^_]+)__/g, "$1");
  t = t.replace(/(?<![A-Za-z0-9])_([^_]+)_(?![A-Za-z0-9])/g, "$1");
  t = t.replace(/~~([^~]+)~~/g, "$1");
  return t.replace(/\s+/g, " ").trim();
}

function stripEnumPrefix(heading: string): string {
  return heading.replace(/^[一二三四五六七八九十百\d]+[、.．:：]\s*/, "").trim();
}

interface Section {
  heading: string;
  lines: string[];
}

interface RawNote {
  fileName: string;
  title: string;
  startedDate: string | null;
  tags: string[];
  toc: TocItem[];
  sources: SourceLink[];
  openQuestions: string[];
  featured: string | null;
  featuredHeading: string | null;
  excerpt: string;
  outgoing: string[];
  provenance: string | null;
  body: string;
}

function parseNoteMarkdown(fileName: string, raw: string): RawNote {
  let allLines = raw.split("\n");

  // YAML frontmatter: the canonical note header since the 2026-12-27
  // normalization. A leading --- block carrying date/tags keys is
  // metadata, not body text; a --- block without those keys is a
  // horizontal rule and stays. Frontmatter wins over legacy
  // Started:/Tags: header lines, which remain as a fallback.
  let fmDate: string | null = null;
  const fmTags: string[] = [];
  if (allLines[0]?.trim() === "---") {
    const end = allLines.findIndex((l, i) => i > 0 && l.trim() === "---");
    if (end > 0) {
      const fm = allLines.slice(1, end);
      const hasKeys = fm.some((l) => /^(date|tags):/.test(l));
      if (hasKeys) {
        let inTagBlock = false;
        for (const l of fm) {
          const dm = l.match(/^date:\s*["']?(\d{4}-\d{2}-\d{2})["']?\s*$/);
          if (dm && !Number.isNaN(Date.parse(dm[1] ?? ""))) fmDate = dm[1] ?? null;
          const tm = l.match(/^tags:\s*\[(.*)\]\s*$/);
          if (tm) {
            for (const part of (tm[1] ?? "").split(",")) {
              const v = part.trim().replace(/^["']|["']$/g, "");
              if (v) fmTags.push(v);
            }
          }
          if (/^tags:\s*$/.test(l)) inTagBlock = true;
          else if (inTagBlock) {
            const item = l.match(/^\s*-\s+(.+?)\s*$/);
            if (item) fmTags.push((item[1] ?? "").replace(/^["']|["']$/g, ""));
            else inTagBlock = false;
          }
        }
        allLines = allLines.slice(end + 1);
      }
    }
  }

  // Provenance banner: the leading blockquote line recording the
  // AIr-Friends import. It is metadata, not body text.
  let provenance: string | null = null;
  const lines: string[] = [];
  let bannerChecked = false;
  for (const line of allLines) {
    if (!bannerChecked && line.trim() !== "") {
      bannerChecked = true;
      if (line.startsWith(">") && line.includes("Imported from AIr-Friends")) {
        provenance = line.replace(/^>\s?/, "").trim();
        continue;
      }
    }
    lines.push(line);
  }

  let title: string | null = null;
  let startedDate: string | null = fmDate;
  let seenH2 = false;
  const tags: string[] = [...fmTags];
  const toc: TocItem[] = [];
  const seenAnchors = new Map<string, number>();
  const sections: Section[] = [];
  let currentSection: Section | null = null;
  let inFence = false;

  // Lines that are presented structurally by the reader (page title,
  // date/tag chips, the featured box) are dropped from the rendered body so
  // nothing shows twice. Everything else stays byte-for-byte.
  const dropFromBody = new Set<number>();

  lines.forEach((line, idx) => {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) {
      if (currentSection) currentSection.lines.push(line);
      return;
    }
    const h1 = line.match(/^#\s+(.+?)\s*$/);
    if (h1 && title === null) {
      title = h1[1] ?? null;
      dropFromBody.add(idx);
      return;
    }
    // The note's own Started line, in any of the header forms the library
    // uses: plain, bold-labelled, or inside the source-intro blockquote.
    // Only the header area (before the first level-2 heading) counts, so a
    // quoted date inside the body is never mistaken for the note's date.
    const sd = !seenH2
      ? line.match(/^(?:>\s*)?(?:\*\*)?[Ss]tarted:(?:\*\*)?\s*(\d{4}-\d{2}-\d{2})/)
      : null;
    if (sd) {
      if (!startedDate) startedDate = sd[1] ?? null;
      // A blockquote line stays in the body (it belongs to the quote); the
      // plain and bold forms are shown structurally and dropped.
      if (!line.startsWith(">")) dropFromBody.add(idx);
      return;
    }
    // After the first "##" a "Tags:" line is only a header for a legacy note
    // without frontmatter tags; otherwise it is body text and stays.
    const tg = line.match(/^Tags:\s*(.+)$/);
    if (tg && (!seenH2 || fmTags.length === 0)) {
      if (tags.length === 0) {
        for (const part of (tg[1] ?? "").split(/[,、]/)) {
          const value = part.trim();
          if (value) tags.push(value);
        }
      }
      dropFromBody.add(idx);
      return;
    }
    const h = line.match(/^(#{2,4})\s+(.+?)\s*$/);
    if (h) {
      const level = (h[1] ?? "").length;
      const text = h[2] ?? "";
      toc.push({ level, text, anchor: slugify(text, seenAnchors) });
      if (level === 2) {
        seenH2 = true;
        currentSection = { heading: text, lines: [] };
        sections.push(currentSection);
        return;
      }
    }
    if (currentSection) currentSection.lines.push(line);
  });

  // The featured 一句話 section (when the note has one) is lifted out of the
  // body and shown as the note's featured quote; its text stays verbatim.
  let featured: string | null = null;
  let featuredHeading: string | null = null;
  const featSection = sections.find((s) => s.heading.includes("一句話"));
  if (featSection) {
    const text = featSection.lines.join("\n").trim();
    if (text) {
      featured = text;
      featuredHeading = featSection.heading;
    }
  }

  // Sources: every link inside the reference section, in file order.
  const sources: SourceLink[] = [];
  const refSection = sections.find((s) => REF_HEADING.test(stripEnumPrefix(s.heading)));
  if (refSection) {
    const text = refSection.lines.join("\n");
    const seenUrls = new Set<string>();
    const linkedUrls = new Set<string>();
    // One level of brackets in the label and of parentheses in the URL.
    const linkRe = /\[((?:[^\[\]]|\[[^\[\]]*\])+)\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(text)) !== null) {
      const url = m[2] ?? "";
      linkedUrls.add(url);
      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        sources.push({ label: (m[1] ?? "").trim(), url });
      }
    }
    const bareRe = /https?:\/\/(?:\([^\s()]*\)|[^\s()）\]」』>，。、；：])+/g;
    while ((m = bareRe.exec(text)) !== null) {
      const url = m[0].replace(/[.,;:]$/, "");
      if (!linkedUrls.has(url) && !seenUrls.has(url)) {
        seenUrls.add(url);
        sources.push({ label: url, url });
      }
    }
  }

  // Open questions: the list items of any 待追問題-type section, verbatim.
  const openQuestions: string[] = [];
  for (const section of sections) {
    if (!QUESTION_HEADING.test(stripEnumPrefix(section.heading))) continue;
    let item: string[] | null = null;
    const flush = () => {
      if (item) {
        const text = item.join("\n").trim();
        if (text) openQuestions.push(text);
        item = null;
      }
    };
    for (const line of section.lines) {
      const li = line.match(/^\s*(?:[-*+]|\d+[.、）)])\s+(.*)$/);
      if (li) {
        flush();
        item = [li[1] ?? ""];
      } else if (item && line.trim() !== "" && !/^#{1,6}\s/.test(line)) {
        item.push(line.trim());
      } else if (line.trim() === "") {
        flush();
      }
    }
    flush();
  }

  // Body: original lines minus banner, title, Started/Tags lines and the
  // featured section's lines, with runs of blank lines collapsed.
  const bodyLines: string[] = [];
  let inFeatured = false;
  let fence = false;
  lines.forEach((line, idx) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence) {
      const h2 = line.match(/^##\s+(.+?)\s*$/);
      if (h2) inFeatured = featSection !== undefined && h2[1] === featSection.heading;
    }
    if (dropFromBody.has(idx)) return;
    if (inFeatured) return;
    bodyLines.push(line);
  });
  const body = bodyLines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Excerpt: the first real paragraph in the body (a plain paragraph or a
  // list item), truncated by code; a leading blockquote is the fallback.
  const excerpt = makeExcerpt(body);

  // Outgoing cross-references to other note files, in file order.
  const outgoing: string[] = [];
  const seenOut = new Set<string>();
  const outRe = /\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/g;
  let om: RegExpExecArray | null;
  while ((om = outRe.exec(body)) !== null) {
    const target = (om[1] ?? "").split("/").pop() ?? "";
    if (target && target !== fileName && !seenOut.has(target)) {
      seenOut.add(target);
      outgoing.push(target);
    }
  }

  return {
    fileName,
    title: title ?? fileName.replace(/\.md$/, ""),
    startedDate,
    tags,
    toc,
    sources,
    openQuestions,
    featured,
    featuredHeading,
    excerpt,
    outgoing,
    provenance,
    body,
  };
}

function makeExcerpt(body: string): string {
  const lines = body.split("\n");
  let inFence = false;
  let firstQuote = "";
  let paragraph: string[] = [];
  const finish = (text: string): string =>
    text.length > 200 ? `${text.slice(0, 200)}…` : text;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const t = line.trim();
    if (t === "") {
      if (paragraph.length > 0) return finish(plainText(paragraph.join(" ")));
      continue;
    }
    if (/^#{1,6}\s/.test(t) || /^-{3,}$/.test(t) || /^\|/.test(t)) {
      if (paragraph.length > 0) return finish(plainText(paragraph.join(" ")));
      continue;
    }
    if (t.startsWith(">")) {
      if (!firstQuote) firstQuote = plainText(t.replace(/^>\s?/gm, ""));
      continue;
    }
    const li = t.match(/^(?:[-*+]|\d+[.、）)])\s+(.*)$/);
    if (li) {
      if (paragraph.length > 0) return finish(plainText(paragraph.join(" ")));
      return finish(plainText(li[1] ?? ""));
    }
    paragraph.push(t);
  }
  if (paragraph.length > 0) return finish(plainText(paragraph.join(" ")));
  return finish(firstQuote);
}

function parseIndex(text: string): { name: string; entries: { fileName: string; line: string }[] }[] {
  const categories: { name: string; entries: { fileName: string; line: string }[] }[] = [];
  let current: { name: string; entries: { fileName: string; line: string }[] } | null = null;
  for (const rawLine of text.split("\n")) {
    const h = rawLine.match(/^##\s+(.+?)\s*$/);
    if (h) {
      current = { name: (h[1] ?? "").slice(0, LIMITS.category), entries: [] };
      categories.push(current);
      continue;
    }
    const e = rawLine.match(/^- \[(.+)\]\(([^)\s]+\.md)\)\s*$/);
    if (e && current) current.entries.push({ fileName: e[2] ?? "", line: e[1] ?? "" });
  }
  return categories;
}

async function parseLibrary(): Promise<LibraryResult> {
  const files = (await readdir(LIBRARY_DIR)).filter((f) => f.endsWith(".md"));
  const indexText = await readFile(join(LIBRARY_DIR, INDEX_FILE), "utf8");
  const indexCategories = parseIndex(indexText);
  const indexMap = new Map<string, { category: string; line: string; order: number }>();
  let order = 0;
  for (const category of indexCategories) {
    for (const entry of category.entries) {
      indexMap.set(entry.fileName, { category: category.name, line: entry.line, order: order++ });
    }
  }

  const noteFiles = files.filter((f) => f !== INDEX_FILE && !DOC_FILES.includes(f)).sort();
  const parsed = new Map<string, RawNote>();
  for (const fileName of noteFiles) {
    const raw = await readFile(join(LIBRARY_DIR, fileName), "utf8");
    parsed.set(fileName, parseNoteMarkdown(fileName, raw));
  }
  // Cross-references only count between research notes, and only when the
  // target file exists.
  const fileSet = new Set(noteFiles);
  for (const note of parsed.values()) {
    note.outgoing = note.outgoing.filter((t) => fileSet.has(t));
  }
  const incomingMap = new Map<string, string[]>();
  for (const note of parsed.values()) {
    for (const target of note.outgoing) {
      const list = incomingMap.get(target) ?? [];
      list.push(note.fileName);
      incomingMap.set(target, list);
    }
  }

  const notes: LibraryResult["notes"][number][] = [];
  for (const fileName of noteFiles) {
    const note = parsed.get(fileName);
    if (!note) continue;
    const idx = indexMap.get(fileName);
    notes.push(clampNote({
      fileName,
      kind: "note",
      title: note.title,
      category: idx?.category ?? null,
      indexLine: idx?.line ?? null,
      indexOrder: idx?.order ?? 100000,
      startedDate: note.startedDate,
      tags: note.tags,
      charCount: note.body.length,
      readingMinutes: Math.max(1, Math.round(note.body.length / 500)),
      excerpt: note.excerpt,
      featured: note.featured,
      featuredHeading: note.featuredHeading,
      provenance: note.provenance,
      toc: note.toc,
      sources: note.sources,
      openQuestions: note.openQuestions,
      outgoing: note.outgoing,
      incoming: incomingMap.get(fileName) ?? [],
      body: note.body,
    }));
  }
  // Library documents, in a fixed reading order.
  let docOrder = 0;
  for (const fileName of DOC_FILES) {
    if (!files.includes(fileName)) continue;
    const raw = await readFile(join(LIBRARY_DIR, fileName), "utf8");
    const note = parseNoteMarkdown(fileName, raw);
    notes.push(clampNote({
      fileName,
      kind: "doc",
      title: note.title,
      category: null,
      indexLine: null,
      indexOrder: docOrder++,
      startedDate: note.startedDate,
      tags: note.tags,
      charCount: note.body.length,
      readingMinutes: Math.max(1, Math.round(note.body.length / 500)),
      excerpt: note.excerpt,
      featured: note.featured,
      featuredHeading: note.featuredHeading,
      provenance: note.provenance,
      toc: note.toc,
      sources: note.sources,
      openQuestions: note.openQuestions,
      outgoing: [],
      incoming: [],
      body: note.body,
    }));
  }

  const researchNotes = notes.filter((n) => n.kind === "note");
  return {
    parsedAt: new Date().toISOString(),
    totalNotes: researchNotes.length,
    totalCategories: indexCategories.length,
    totalChars: researchNotes.reduce((sum, n) => sum + n.charCount, 0),
    // Count notes that exist: an index entry may point at a missing file.
    categories: indexCategories.map((c) => ({
      name: c.name,
      noteCount: researchNotes.filter((n) => n.category === c.name).length,
    })),
    notes,
  };
}
