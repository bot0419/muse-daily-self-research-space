// Actions for 研究筆記閱讀器.
//
// There is no database in this reader. Browsing, reading and search run the
// privileged `readNoteLibrary` handler, which reads the Markdown copies in
// this space's `library/` folder and parses them deterministically at
// request time (see server/src/privileged.ts); the actions then shape the
// parse result in memory. Nothing is stored in tables, and no model
// writes or rewrites any content at any point: every displayed string is
// verbatim file content or a count computed by the parser. Downloads read
// just the requested file, bypassing the parser and its display limits.
//
// Why the copies in `library/`: privileged handlers are confined to the
// space's own directory tree and cannot read ~/workspace/agent-notes/
// directly (probed 2026-12-11: absolute, relative and symlink paths all
// fail). Keeping the copies current is a plain byte copy done outside
// this artifact: the nightly research job copies the .md files into
// `library/` right after it writes and verifies the new note. Because
// parsing happens per request, a copied file shows up on the next page
// load with no refresh action and no stored state to go stale.

import {
  defineAction,
  z,
  type ActionsModule,
  type PrivilegedResponse,
} from "@hatch/space-sdk";
import { Privileged } from "@space/privileged";

const sourceSchema = z.object({ label: z.string(), url: z.string() });
const tocItemSchema = z.object({
  level: z.number(),
  text: z.string(),
  anchor: z.string(),
});
const refSchema = z.object({ fileName: z.string(), title: z.string() });

const noteSummarySchema = z.object({
  fileName: z.string(),
  kind: z.enum(["note", "doc"]),
  title: z.string(),
  category: z.string().nullable(),
  indexLine: z.string().nullable(),
  indexOrder: z.number(),
  startedDate: z.string().nullable(),
  tags: z.array(z.string()),
  charCount: z.number(),
  readingMinutes: z.number(),
  excerpt: z.string(),
  hasFeatured: z.boolean(),
  openQuestionCount: z.number(),
  sourceCount: z.number(),
});

const metaSchema = z.object({
  totalNotes: z.number(),
  totalCategories: z.number(),
  totalChars: z.number(),
  parsedAt: z.string(),
});

const getLibraryResponse = z.object({
  meta: metaSchema.nullable(),
  categories: z.array(z.object({ name: z.string(), noteCount: z.number() })),
  notes: z.array(noteSummarySchema),
  docs: z.array(noteSummarySchema),
  newestDated: noteSummarySchema.nullable(),
});

const getNoteResponse = z.object({
  note: z
    .object({
      fileName: z.string(),
      kind: z.enum(["note", "doc"]),
      title: z.string(),
      category: z.string().nullable(),
      indexLine: z.string().nullable(),
      startedDate: z.string().nullable(),
      tags: z.array(z.string()),
      charCount: z.number(),
      readingMinutes: z.number(),
      featured: z.string().nullable(),
      featuredHeading: z.string().nullable(),
      provenance: z.string().nullable(),
      toc: z.array(tocItemSchema),
      sources: z.array(sourceSchema),
      openQuestions: z.array(z.string()),
      outgoing: z.array(refSchema),
      incoming: z.array(refSchema),
      body: z.string(),
      prev: refSchema.nullable(),
      next: refSchema.nullable(),
    })
    .nullable(),
});

const searchResponse = z.object({
  results: z.array(
    z.object({
      fileName: z.string(),
      kind: z.enum(["note", "doc"]),
      title: z.string(),
      category: z.string().nullable(),
      matchedIn: z.enum(["title", "index", "body"]),
      snippet: z.string(),
    }),
  ),
});

type NoteSummary = z.infer<typeof noteSummarySchema>;

// The shape returned by the privileged parser, taken from its contract.
type LibraryParse = PrivilegedResponse<typeof Privileged.readNoteLibrary>;
type ParsedNote = LibraryParse["notes"][number];

function toSummary(note: ParsedNote): NoteSummary {
  return {
    fileName: note.fileName,
    kind: note.kind,
    title: note.title,
    category: note.category,
    indexLine: note.indexLine,
    indexOrder: note.indexOrder,
    startedDate: note.startedDate,
    tags: note.tags,
    charCount: note.charCount,
    readingMinutes: note.readingMinutes,
    excerpt: note.excerpt,
    hasFeatured: note.featured !== null && note.featured !== "",
    openQuestionCount: note.openQuestions.length,
    sourceCount: note.sources.length,
  };
}

function byIndexOrder(a: ParsedNote, b: ParsedNote): number {
  return a.indexOrder - b.indexOrder || a.fileName.localeCompare(b.fileName);
}

export const Actions = {
  getLibrary: defineAction({
    description:
      "即時解析筆記副本並讀取研究筆記庫的整體資料：總篇數、分類與各分類篇數、每一篇筆記的標題與索引原文、日期（筆記本身有寫日期才有）、字數與待追問題數，以及最新一篇有日期的筆記。每次呼叫都重新讀檔解析，不讀任何資料表。",
    request: z.object({}),
    response: getLibraryResponse,
    privileged: [Privileged.readNoteLibrary],
    async handler(ctx): Promise<z.infer<typeof getLibraryResponse>> {
      const library = await ctx.executePrivileged(Privileged.readNoteLibrary, {});
      const summaries = [...library.notes].sort(byIndexOrder).map(toSummary);
      const notes = summaries.filter((s) => s.kind === "note");
      const docs = summaries.filter((s) => s.kind === "doc");
      let newestDated: NoteSummary | null = null;
      for (const note of notes) {
        if (!note.startedDate) continue;
        if (
          !newestDated ||
          !newestDated.startedDate ||
          note.startedDate > newestDated.startedDate ||
          (note.startedDate === newestDated.startedDate && note.indexOrder > newestDated.indexOrder)
        ) {
          newestDated = note;
        }
      }
      return {
        meta:
          library.totalNotes > 0
            ? {
                totalNotes: library.totalNotes,
                totalCategories: library.totalCategories,
                totalChars: library.totalChars,
                parsedAt: library.parsedAt,
              }
            : null,
        categories: library.categories.map((c) => ({ name: c.name, noteCount: c.noteCount })),
        notes,
        docs,
        newestDated,
      };
    },
  }),

  downloadNote: defineAction({
    description: "下載指定筆記或筆記庫文件的完整 Markdown 原始檔。",
    request: z.object({ fileName: z.string().min(1).max(300) }),
    response: z.object({ base64: z.string().nullable() }),
    privileged: [Privileged.readNoteSource],
    handler(ctx, args) {
      return ctx.executePrivileged(Privileged.readNoteSource, args);
    },
  }),

  getNote: defineAction({
    description:
      "即時解析筆記副本並讀取單一篇筆記的完整內容：原文 Markdown、章節目錄、參考來源連結、待追問題、與其他筆記的互相參照，以及同分類的上一篇與下一篇。",
    request: z.object({ fileName: z.string().min(1).max(300) }),
    response: getNoteResponse,
    privileged: [Privileged.readNoteLibrary],
    async handler(ctx, args): Promise<z.infer<typeof getNoteResponse>> {
      const library = await ctx.executePrivileged(Privileged.readNoteLibrary, {});
      const row = library.notes.find((n) => n.fileName === args.fileName);
      if (!row) return { note: null };

      const titleByName = new Map(library.notes.map((n) => [n.fileName, n.title]));
      const toRef = (fileName: string) => ({
        fileName,
        title: titleByName.get(fileName) ?? fileName,
      });

      // Previous / next inside the same group: same category for notes,
      // the document order for library documents.
      const siblings = library.notes
        .filter((n) =>
          row.kind === "doc"
            ? n.kind === "doc"
            : row.category !== null
              ? n.category === row.category
              : n.kind === "note",
        )
        .sort(byIndexOrder);
      const position = siblings.findIndex((s) => s.fileName === row.fileName);
      const prevRow = position > 0 ? siblings[position - 1] : undefined;
      const nextRow =
        position >= 0 && position < siblings.length - 1 ? siblings[position + 1] : undefined;

      return {
        note: {
          fileName: row.fileName,
          kind: row.kind,
          title: row.title,
          category: row.category,
          indexLine: row.indexLine,
          startedDate: row.startedDate,
          tags: row.tags,
          charCount: row.charCount,
          readingMinutes: row.readingMinutes,
          featured: row.featured,
          featuredHeading: row.featuredHeading,
          provenance: row.provenance,
          toc: row.toc,
          sources: row.sources,
          openQuestions: row.openQuestions,
          outgoing: row.outgoing.map(toRef),
          incoming: row.incoming.map(toRef),
          body: row.body,
          prev: prevRow ? { fileName: prevRow.fileName, title: prevRow.title } : null,
          next: nextRow ? { fileName: nextRow.fileName, title: nextRow.title } : null,
        },
      };
    },
  }),

  searchNotes: defineAction({
    description:
      "即時解析筆記副本並全文搜尋：比對每一篇的標題、索引原文與內文，回傳符合的筆記與命中處附近的原文片段。",
    request: z.object({ query: z.string().trim().min(1).max(100) }),
    response: searchResponse,
    privileged: [Privileged.readNoteLibrary],
    async handler(ctx, args): Promise<z.infer<typeof searchResponse>> {
      const library = await ctx.executePrivileged(Privileged.readNoteLibrary, {});
      const rows = [...library.notes].sort(byIndexOrder);
      const needle = args.query.toLowerCase();
      const results: z.infer<typeof searchResponse>["results"] = [];
      for (const row of rows) {
        if (row.title.toLowerCase().includes(needle)) {
          results.push({
            fileName: row.fileName,
            kind: row.kind,
            title: row.title,
            category: row.category,
            matchedIn: "title",
            snippet: stripMarkdownSyntax(row.indexLine ?? row.title),
          });
        } else if (row.indexLine && row.indexLine.toLowerCase().includes(needle)) {
          results.push({
            fileName: row.fileName,
            kind: row.kind,
            title: row.title,
            category: row.category,
            matchedIn: "index",
            snippet: snippetAround(row.indexLine, needle),
          });
        } else {
          const bodyIndex = row.body.toLowerCase().indexOf(needle);
          if (bodyIndex >= 0) {
            results.push({
              fileName: row.fileName,
              kind: row.kind,
              title: row.title,
              category: row.category,
              matchedIn: "body",
              snippet: snippetAround(row.body, needle),
            });
          }
        }
        if (results.length >= 50) break;
      }
      return { results };
    },
  }),
} satisfies ActionsModule;

function snippetAround(text: string, needleLower: string): string {
  // Clean first, locate second: searching the cleaned text guarantees the
  // returned window contains no Markdown syntax at its edges or inside.
  const clean = stripMarkdownSyntax(text);
  const index = clean.toLowerCase().indexOf(needleLower);
  if (index < 0) return clean.slice(0, 160);
  const start = Math.max(0, index - 60);
  const end = Math.min(clean.length, index + needleLower.length + 100);
  const flat = clean.slice(start, end).trim();
  return `${start > 0 ? "…" : ""}${flat}${end < clean.length ? "…" : ""}`;
}

// Deterministically strip Markdown syntax while keeping every word: link
// and image syntax keep their text, code ticks keep the code text, heading
// / blockquote / list markers and emphasis delimiters are removed. An
// underscore that is part of a word (v_R, execute_python) is not an
// emphasis delimiter and is kept. Mirrors plainText in privileged.ts.
export function stripMarkdownSyntax(md: string): string {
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
