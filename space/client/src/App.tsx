import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Download,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { UNINDEXED_CATEGORY, withUnindexed } from "./categories";
import { NoteMarkdown } from "./Markdown";

type LibraryData = ApiResponse<typeof api, "getLibrary">;
type NoteSummary = LibraryData["notes"][number];
type FullNote = NonNullable<ApiResponse<typeof api, "getNote">["note"]>;
type SearchResult = ApiResponse<typeof api, "searchNotes">["results"][number];

type SortMode = "index" | "title" | "date" | "length";
type View = { kind: "browse" } | { kind: "read"; fileName: string };

function formatNoteDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(date);
}

function formatParsedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatCount(n: number): string {
  return n.toLocaleString("zh-Hant-TW");
}

/** The signature date stamp: 2026.12.11 in mono inside a hairline frame. */
function DateStamp({ iso, tilt = false }: { iso: string; tilt?: boolean }) {
  return (
    <span className={`date-stamp${tilt ? " date-stamp-tilt" : ""}`} title={formatNoteDate(iso)}>
      {iso.replaceAll("-", ".")}
    </span>
  );
}

function SectionLabel({ numeral, children }: { numeral: string; children: string }) {
  return (
    <h2 className="section-label">
      <span className="numeral" aria-hidden="true">
        {numeral}
      </span>
      {children}
    </h2>
  );
}

function sortNotes(notes: NoteSummary[], sort: SortMode): NoteSummary[] {
  const list = [...notes];
  switch (sort) {
    case "title":
      return list.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
    case "date":
      return list.sort((a, b) => {
        if (a.startedDate && b.startedDate) return b.startedDate.localeCompare(a.startedDate);
        if (a.startedDate) return -1;
        if (b.startedDate) return 1;
        return a.indexOrder - b.indexOrder;
      });
    case "length":
      return list.sort((a, b) => b.charCount - a.charCount);
    default:
      return list.sort((a, b) => a.indexOrder - b.indexOrder);
  }
}

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>({ kind: "browse" });
  const [category, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useState<SortMode>("index");
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchText.trim();
      setQuery(next);
      if (next.length > 0) setView({ kind: "browse" });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const library = useQuery({ queryKey: ["library"], queryFn: () => api.getLibrary({}) });
  const search = useQuery({
    queryKey: ["search", query],
    queryFn: () => api.searchNotes({ query }),
    enabled: query.length > 0,
  });
  // 重新讀取只是讓查詢失效、重新抓取；伺服器每次重新讀檔解析，不寫入任何東西。
  const reread = () => {
    void queryClient.invalidateQueries({ queryKey: ["library"] });
    void queryClient.invalidateQueries({ queryKey: ["note"] });
    void queryClient.invalidateQueries({ queryKey: ["search"] });
  };
  const openNote = useCallback((fileName: string) => {
    setView({ kind: "read", fileName });
    window.scrollTo({ top: 0 });
  }, []);
  const goBrowse = (nextCategory: string | null) => {
    setCategory(nextCategory);
    setView({ kind: "browse" });
    window.scrollTo({ top: 0 });
  };

  // Choosing a category leaves any active search, or the results would hide it.
  const selectCategory = (nextCategory: string | null) => {
    setSearchText("");
    setQuery("");
    goBrowse(nextCategory);
  };

  const data = useMemo(
    () => library.data && { ...library.data, categories: withUnindexed(library.data.categories, library.data.notes) },
    [library.data],
  );
  const searching = query.length > 0;
  const refreshing = library.isRefetching;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div className="mx-auto grid w-full max-w-[1440px] lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-screen overflow-y-auto border-r border-[var(--border)] px-5 py-6 lg:block">
          <RailNav
            data={data}
            category={category}
            onSelectCategory={selectCategory}
            onOpenNote={openNote}
            searchText={searchText}
            onSearchText={setSearchText}
            refreshing={refreshing}
            onRefresh={reread}
          />
        </aside>

        <main className="min-w-0 px-5 py-6 sm:px-8 lg:px-8 lg:py-7">
          {view.kind === "read" ? (
            <Reader fileName={view.fileName} onOpenNote={openNote} onBack={() => goBrowse(category)} />
          ) : (
            <>
              <div className="lg:hidden">
                <SearchBox value={searchText} onChange={setSearchText} />
                {data?.meta && (
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <p className="font-mono-num min-w-0 text-[12.5px] leading-relaxed text-[var(--dim)]">
                      共 {data.meta.totalNotes} 篇 · {data.meta.totalCategories} 個分類 · 約{" "}
                      {Math.round(data.meta.totalChars / 10000)} 萬字
                    </p>
                    <button
                      type="button"
                      onClick={reread}
                      disabled={refreshing}
                      aria-label="重新讀取筆記庫"
                      className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--dim)] disabled:opacity-50"
                    >
                      <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
                      {refreshing ? "讀取中" : "重新讀取"}
                    </button>
                  </div>
                )}
                <details className="group mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                  <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    <span>
                      依分類瀏覽{data ? `（${data.meta?.totalCategories ?? 0} 個分類）` : ""}
                      {category !== null ? `：${category}` : ""}
                    </span>
                    <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" />
                  </summary>
                  <div className="border-t border-[var(--border)] px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <CategoryChip label="全部" active={category === null} onClick={() => selectCategory(null)} />
                      {data?.categories.map((c) => (
                        <CategoryChip key={c.name} label={`${c.name} ${c.noteCount}`} active={category === c.name} onClick={() => selectCategory(c.name)} />
                      ))}
                    </div>
                    {data && data.docs.length > 0 && (
                      <div className="mt-4 border-t border-[var(--border)] pt-3">
                        <p className="text-[13px] font-medium text-[var(--dim)]">筆記庫文件</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {data.docs.map((doc) => (
                            <CategoryChip key={doc.fileName} label={doc.title} active={false} onClick={() => openNote(doc.fileName)} />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              {library.isPending && <p className="py-24 text-center text-[var(--dim)]">正在載入筆記庫</p>}
              {library.error && (
                <p className="py-24 text-center text-[var(--dim)]">筆記庫載入失敗，請稍後再重新打開這一頁。</p>
              )}
              {data && !data.meta && (
                <div className="py-24 text-center">
                  <p className="text-[var(--dim)]">筆記庫目前是空的。按下重新讀取，程式會直接讀取筆記檔案。</p>
                  <button type="button" onClick={reread} disabled={refreshing} className="mt-5 rounded-lg bg-[var(--text)] px-5 py-2 font-medium text-[var(--bg)] disabled:opacity-50">
                    {refreshing ? "讀取中" : "重新讀取筆記庫"}
                  </button>
                </div>
              )}
              {data && data.meta && searching && (
                <SearchResults query={query} results={search.data?.results ?? []} loading={search.isPending} error={search.isError} onOpenNote={openNote} onClear={() => setSearchText("")} />
              )}
              {data && data.meta && !searching && category !== null && (
                <CategoryBrowse data={data} category={category} sort={sort} onSort={setSort} onOpenNote={openNote} />
              )}
              {data && data.meta && !searching && category === null && (
                <Home data={data} onOpenNote={openNote} onSelectCategory={selectCategory} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search size={16} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
      <label className="block">
        <span className="sr-only">搜尋筆記（標題、索引與全文）</span>
        <input
          type="search"
          maxLength={100}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="搜尋筆記"
          className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] py-2 pl-9 pr-9 text-base text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="清除搜尋" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]">
          <X size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function RailNav({ data, category, onSelectCategory, onOpenNote, searchText, onSearchText, refreshing, onRefresh }: {
  data: LibraryData | undefined;
  category: string | null;
  onSelectCategory: (category: string | null) => void;
  onOpenNote: (fileName: string) => void;
  searchText: string;
  onSearchText: (value: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const navItem = (active: boolean) =>
    `flex min-h-8 w-full items-baseline justify-between gap-3 rounded-lg px-2.5 py-[5px] text-left text-[14.5px] leading-snug ${
      active
        ? "bg-[var(--surface-2)] font-medium text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--border)]"
        : "text-[var(--text)] hover:bg-[var(--surface)]"
    }`;
  const count = "font-mono-num shrink-0 text-xs text-[var(--muted)]";
  return (
    <div className="flex min-h-full flex-col">
      <SearchBox value={searchText} onChange={onSearchText} />
      <nav aria-label="分類" className="mt-5">
        <p className="px-2.5 text-[13px] font-medium text-[var(--dim)]">分類目錄</p>
        <ul className="mt-2 space-y-0.5">
          <li>
            <button type="button" className={navItem(category === null)} onClick={() => onSelectCategory(null)}>
              <span>全部筆記</span>
              <span className={count}>{data?.meta?.totalNotes ?? ""}</span>
            </button>
          </li>
          {data?.categories.map((c) => (
            <li key={c.name}>
              <button type="button" className={navItem(category === c.name)} onClick={() => onSelectCategory(c.name)}>
                <span>{c.name}</span>
                <span className={count}>{c.noteCount}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {data && data.docs.length > 0 && (
        <nav aria-label="筆記庫文件" className="mt-6">
          <p className="px-2.5 text-[13px] font-medium text-[var(--dim)]">筆記庫文件</p>
          <ul className="mt-2 space-y-0.5">
            {data.docs.map((doc) => (
              <li key={doc.fileName}>
                <button type="button" className="block min-h-8 w-full rounded-lg px-2.5 py-[5px] text-left text-[14.5px] leading-snug text-[var(--text)] hover:bg-[var(--surface)]" onClick={() => onOpenNote(doc.fileName)}>
                  {doc.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="mt-auto pt-10">
        <div className="border-t border-[var(--border)] px-2.5 pt-4">
          {data?.meta ? (
            <p className="font-mono-num text-[13px] leading-relaxed text-[var(--dim)]">
              全文共 {formatCount(data.meta.totalChars)} 字
              <br />
              讀取時間：{formatParsedAt(data.meta.parsedAt)}
            </p>
          ) : (
            <p className="text-sm text-[var(--dim)]">尚未讀取</p>
          )}
          <button type="button" onClick={onRefresh} disabled={refreshing} className="mt-3 flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-medium text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-50">
            <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
            {refreshing ? "讀取中" : "重新讀取"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CategoryChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-lg border px-3 py-1.5 text-sm ${active ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"}`}>
      {label}
    </button>
  );
}

function Home({ data, onOpenNote, onSelectCategory }: {
  data: LibraryData;
  onOpenNote: (fileName: string) => void;
  onSelectCategory: (category: string | null) => void;
}) {
  const meta = data.meta;
  const [showAllDated, setShowAllDated] = useState(false);
  const dated = useMemo(
    () => data.notes.filter((n) => n.startedDate !== null).sort((a, b) => (b.startedDate ?? "").localeCompare(a.startedDate ?? "")),
    [data.notes],
  );
  const ranked = useMemo(() => [...data.categories].sort((a, b) => b.noteCount - a.noteCount), [data.categories]);
  const maxCount = ranked[0]?.noteCount ?? 1;
  const newest = data.newestDated;
  const visibleDated = showAllDated ? dated : dated.slice(0, 10);

  return (
    <div className="mx-auto max-w-[960px]">
      <div className="rise hidden flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-[var(--border)] pb-4 lg:flex">
        <p className="font-mono-num text-[13px] text-[var(--dim)]">
          共 {meta?.totalNotes ?? 0} 篇 · {meta?.totalCategories ?? 0} 個分類 · 全文 {formatCount(meta?.totalChars ?? 0)} 字
        </p>
        <p className="font-mono-num ml-auto hidden text-[13px] text-[var(--muted)] sm:block">
          讀取時間：{meta ? formatParsedAt(meta.parsedAt) : ""}
        </p>
      </div>

      {newest && (
        <section className="rise mt-6" style={{ animationDelay: "60ms" }}>
          <SectionLabel numeral="01">最新手稿</SectionLabel>
          <button type="button" onClick={() => onOpenNote(newest.fileName)} className="group mt-4 block w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-left shadow-[var(--shadow-page)] hover:border-[var(--border-strong)] sm:p-7">
            <div className="grid gap-5 sm:grid-cols-[128px_minmax(0,1fr)] sm:gap-8">
              <div className="flex flex-row items-start justify-between gap-3 sm:flex-col sm:justify-start sm:gap-4 sm:border-r sm:border-[var(--border)] sm:pr-6">
                {newest.startedDate && <DateStamp iso={newest.startedDate} tilt />}
                <div className="text-right sm:text-left">
                  {newest.category && <p className="text-[13px] leading-relaxed text-[var(--dim)]">{newest.category}</p>}
                  <p className="font-mono-num mt-1 text-xs leading-relaxed text-[var(--muted)]">
                    {formatCount(newest.charCount)} 字 · 約 {newest.readingMinutes} 分鐘
                  </p>
                </div>
              </div>
              <div className="min-w-0">
                <h2 className="font-display balance text-[28px] leading-[1.35] group-hover:text-[var(--accent)] sm:text-4xl sm:leading-[1.3]">{newest.title}</h2>
                {newest.indexLine && (
                  <p className="mt-4 text-[18.5px] leading-[1.8] text-[var(--dim)]">{newest.indexLine}</p>
                )}
                <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span className="flex items-center gap-1 font-medium text-[var(--accent)]">
                    閱讀全文
                    <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  {(newest.openQuestionCount > 0 || newest.sourceCount > 0) && (
                    <span className="font-mono-num text-[13px] text-[var(--muted)]">
                      {newest.openQuestionCount > 0 ? `待追問題 ${newest.openQuestionCount} 條` : ""}
                      {newest.openQuestionCount > 0 && newest.sourceCount > 0 ? " · " : ""}
                      {newest.sourceCount > 0 ? `來源連結 ${newest.sourceCount} 條` : ""}
                    </span>
                  )}
                </p>
              </div>
            </div>
          </button>
        </section>
      )}

      <section className="rise mt-10" style={{ animationDelay: "120ms" }}>
        <SectionLabel numeral="02">分類目錄</SectionLabel>
        <ul className="mt-2 grid gap-x-12 md:grid-cols-2">
          {ranked.map((c, index) => (
            <li key={c.name} className="border-b border-[var(--border)]">
              <button type="button" onClick={() => onSelectCategory(c.name)} className="group block w-full py-3 text-left" aria-label={`${c.name}，共 ${c.noteCount} 篇`}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[16px] font-medium leading-snug group-hover:text-[var(--accent)]">{c.name}</span>
                  <span className="font-mono-num shrink-0 text-[13px] text-[var(--muted)]">{c.noteCount} 篇</span>
                </span>
                <span className="mt-2 block h-1 overflow-hidden rounded-sm bg-[var(--surface-2)]" aria-hidden="true">
                  <span className={`block h-full rounded-sm ${index === 0 ? "bg-[var(--accent)]" : "bg-[var(--muted)] opacity-55"}`} style={{ width: `${Math.max(3, (c.noteCount / maxCount) * 100)}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {dated.length > 0 && (
        <section className="rise mt-10" style={{ animationDelay: "180ms" }}>
          <SectionLabel numeral="03">有日期的筆記</SectionLabel>
          <ul className="mt-2">
            {visibleDated.map((note) => (
              <li key={note.fileName} className="border-b border-[var(--border)]">
                <button type="button" onClick={() => onOpenNote(note.fileName)} className="group grid w-full grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 py-3.5 text-left sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                  {note.startedDate ? <DateStamp iso={note.startedDate} /> : <span />}
                  <span className="font-display text-[18.5px] leading-snug group-hover:text-[var(--accent)]">{note.title}</span>
                  {note.category && <span className="hidden max-w-[220px] truncate text-[13px] text-[var(--muted)] sm:block">{note.category}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            {dated.length > 10 && (
              <button type="button" onClick={() => setShowAllDated((v) => !v)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-medium hover:border-[var(--border-strong)]">
                {showAllDated ? "收起" : `查看全部 ${dated.length} 篇`}
              </button>
            )}
            <p className="text-[13px] text-[var(--muted)]">只有在筆記裡寫了日期的筆記會出現在這裡；沒有寫日期的筆記不會被補上日期。</p>
          </div>
        </section>
      )}
    </div>
  );
}

function CategoryBrowse({ data, category, sort, onSort, onOpenNote }: {
  data: LibraryData;
  category: string;
  sort: SortMode;
  onSort: (sort: SortMode) => void;
  onOpenNote: (fileName: string) => void;
}) {
  const notes = useMemo(() => sortNotes(data.notes.filter((n) => (category === UNINDEXED_CATEGORY ? n.category === null : n.category === category)), sort), [data.notes, category, sort]);
  return (
    <section className="mx-auto max-w-[960px]">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="font-display balance text-3xl leading-snug">{category}</h1>
          <p className="font-mono-num mt-2 text-[13px] text-[var(--dim)]">共 {notes.length} 篇 · 順序與標籤出自索引檔</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--dim)]">
          排序
          <select value={sort} onChange={(event) => onSort(event.target.value as SortMode)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--text)]">
            <option value="index">索引順序</option>
            <option value="title">標題</option>
            <option value="date">日期（有日期者優先）</option>
            <option value="length">篇幅（長到短）</option>
          </select>
        </label>
      </div>
      <ul>
        {notes.map((note, index) => (
          <NoteRow key={note.fileName} note={note} position={index + 1} showCategory={false} onOpenNote={onOpenNote} />
        ))}
      </ul>
    </section>
  );
}

function NoteRow({ note, position, showCategory, onOpenNote }: {
  note: NoteSummary;
  position?: number;
  showCategory: boolean;
  onOpenNote: (fileName: string) => void;
}) {
  return (
    <li className="border-b border-[var(--border)]">
      <button type="button" onClick={() => onOpenNote(note.fileName)} className="group grid w-full grid-cols-[40px_minmax(0,1fr)] gap-x-3 py-5 text-left sm:gap-x-5">
        <span className="font-mono-num pt-1 text-[13px] text-[var(--tan)]">{position !== undefined ? String(position).padStart(2, "0") : ""}</span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {note.startedDate && <DateStamp iso={note.startedDate} />}
            <span className="font-mono-num text-xs text-[var(--muted)]">
              {showCategory && note.category ? `${note.category} · ` : ""}
              全文 {formatCount(note.charCount)} 字 · 閱讀約 {note.readingMinutes} 分鐘
            </span>
          </span>
          <span className="font-display balance mt-2 block text-[22px] leading-snug group-hover:text-[var(--accent)]">{note.title}</span>
          {note.indexLine ? (
            <span className="mt-2 line-clamp-2 block text-[16.5px] leading-[1.75] text-[var(--dim)]">
              <span className="font-mono-num mr-2 text-xs text-[var(--tan)]">索引原文</span>
              {note.indexLine}
            </span>
          ) : (
            note.excerpt && <span className="mt-2 line-clamp-2 block text-[16.5px] leading-[1.75] text-[var(--dim)]">{note.excerpt}</span>
          )}
          {(note.openQuestionCount > 0 || note.sourceCount > 0 || note.hasFeatured) && (
            <span className="font-mono-num mt-2.5 block text-xs text-[var(--muted)]">
              {note.openQuestionCount > 0 ? `待追問題 ${note.openQuestionCount} 條` : ""}
              {note.openQuestionCount > 0 && note.sourceCount > 0 ? " · " : ""}
              {note.sourceCount > 0 ? `來源連結 ${note.sourceCount} 條` : ""}
              {(note.openQuestionCount > 0 || note.sourceCount > 0) && note.hasFeatured ? " · " : ""}
              {note.hasFeatured ? "含「一句話」段落" : ""}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const terms = useMemo(() => {
    const q = query.trim();
    if (!q) return [] as string[];
    const parts = q.split(/\s+/).filter(Boolean);
    return Array.from(new Set([q, ...parts])).sort((a, b) => b.length - a.length);
  }, [query]);
  if (terms.length === 0) return <>{text}</>;
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  const pieces = text.split(pattern);
  return (
    <>
      {pieces.map((piece, index) =>
        terms.some((term) => term.toLowerCase() === piece.toLowerCase()) ? <mark key={index}>{piece}</mark> : <span key={index}>{piece}</span>,
      )}
    </>
  );
}

function SearchResults({ query, results, loading, error, onOpenNote, onClear }: {
  query: string;
  results: SearchResult[];
  loading: boolean;
  error: boolean;
  onOpenNote: (fileName: string) => void;
  onClear: () => void;
}) {
  const matchedLabel = { title: "標題命中", index: "索引命中", body: "內文命中" } as const;
  return (
    <section className="mx-auto max-w-[960px]">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="font-display balance text-3xl leading-snug">搜尋「{query}」</h1>
          <p className="font-mono-num mt-2 text-[13px] text-[var(--dim)]">{error ? "搜尋失敗" : loading ? "搜尋中" : `共 ${results.length} 篇符合（上限 50 篇）`}</p>
        </div>
        <button type="button" onClick={onClear} className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-medium hover:border-[var(--border-strong)]">
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
          清除搜尋
        </button>
      </div>
      <ul>
        {results.map((result, index) => (
          <li key={result.fileName} className="border-b border-[var(--border)]">
            <button type="button" onClick={() => onOpenNote(result.fileName)} className="group grid w-full grid-cols-[40px_minmax(0,1fr)] gap-x-3 py-5 text-left sm:gap-x-5">
              <span className="font-mono-num pt-1 text-[13px] text-[var(--tan)]">{String(index + 1).padStart(2, "0")}</span>
              <span className="min-w-0">
                <span className="font-mono-num text-xs text-[var(--muted)]">
                  {result.category ? `${result.category} · ` : ""}
                  <span className="text-[var(--tan)]">{matchedLabel[result.matchedIn]}</span>
                </span>
                <span className="font-display balance mt-1.5 block text-[22px] leading-snug group-hover:text-[var(--accent)]">{result.title}</span>
                <span className="mt-2 line-clamp-3 block text-[16.5px] leading-[1.8] text-[var(--dim)]">
                  <HighlightedText text={result.snippet} query={query} />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="py-16 text-center text-[var(--dim)]">搜尋失敗，請稍後再試一次。</p>}
      {!error && !loading && results.length === 0 && <p className="py-16 text-center text-[var(--dim)]">沒有筆記提到「{query}」。</p>}
    </section>
  );
}

// Kept apart from Reader so that scrolling re-renders only the bar.
function ReadingProgress({ articleRef, resetKey }: {
  articleRef: RefObject<HTMLDivElement | null>;
  resetKey: string;
}) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const el = articleRef.current;
      if (!el) return;
      const total = el.offsetHeight - window.innerHeight;
      const read = Math.min(Math.max(-el.getBoundingClientRect().top, 0), Math.max(total, 1));
      setProgress(total > 0 ? read / total : 1);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [articleRef, resetKey]);

  return (
    <div className="fixed inset-x-0 top-0 z-40 h-[2px] bg-transparent" aria-hidden="true">
      <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.round(progress * 100)}%` }} />
    </div>
  );
}

function DownloadNote({ fileName }: { fileName: string }) {
  const download = useMutation({
    mutationFn: async () => {
      const { base64 } = await api.downloadNote({ fileName });
      if (base64 === null) throw new Error("Note file not found");
      const link = document.createElement("a");
      link.download = fileName;
      link.href = `data:text/markdown;charset=utf-8;base64,${base64}`;
      link.click();
    },
  });

  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        onClick={() => download.mutate()}
        disabled={download.isPending}
        className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-[var(--dim)] hover:text-[var(--accent)] disabled:opacity-50"
      >
        <Download size={15} strokeWidth={1.5} aria-hidden="true" />
        {download.isPending ? "準備下載中" : "下載 Markdown"}
      </button>
      {download.isError && <p role="alert" className="text-sm text-[var(--tan)]">下載失敗，請再試一次。</p>}
    </div>
  );
}

function Reader({ fileName, onOpenNote, onBack }: {
  fileName: string;
  onOpenNote: (fileName: string) => void;
  onBack: () => void;
}) {
  const query = useQuery({ queryKey: ["note", fileName], queryFn: () => api.getNote({ fileName }) });
  const note = query.data?.note ?? null;
  const articleRef = useRef<HTMLDivElement>(null);

  if (query.isPending) return <p className="py-24 text-center text-[var(--dim)]">正在打開筆記</p>;
  if (query.error || !note) {
    return (
      <div className="py-24 text-center">
        <p className="text-[var(--dim)]">這篇筆記打不開，可能尚未解析或檔案已改名。</p>
        <button type="button" onClick={onBack} className="mt-5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5 py-2 font-medium hover:border-[var(--border-strong)]">回到書庫</button>
      </div>
    );
  }

  const hasMargin = note.toc.length > 0 || note.openQuestions.length > 0 || note.sources.length > 0;

  return (
    <div className="mx-auto max-w-[1092px]">
      <ReadingProgress articleRef={articleRef} resetKey={note.fileName} />
      <div className="flex max-w-[760px] flex-wrap items-start justify-between gap-2">
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 rounded-lg py-2 pr-2 text-sm font-medium text-[var(--dim)] hover:text-[var(--accent)]" aria-label="回到書庫">
          <ArrowLeft size={15} strokeWidth={1.5} aria-hidden="true" />
          回到書庫
        </button>
        <DownloadNote key={note.fileName} fileName={note.fileName} />
      </div>

      <div className="mt-5 xl:grid xl:grid-cols-[minmax(0,760px)_264px] xl:gap-12">
        <div ref={articleRef} className="min-w-0 max-w-[760px]">
          <header>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {note.startedDate && <DateStamp iso={note.startedDate} tilt />}
              {note.category && <p className="text-sm font-medium text-[var(--dim)]">{note.category}</p>}
            </div>
            <h1 className="font-display balance mt-4 text-[34px] leading-[1.35] sm:text-[44px] sm:leading-[1.3]">{note.title}</h1>
            <p className="font-mono-num mt-4 text-[13px] leading-relaxed text-[var(--muted)]">
              {note.startedDate ? `筆記日期：${formatNoteDate(note.startedDate)} · ` : ""}
              全文 {formatCount(note.charCount)} 字 · 閱讀約 {note.readingMinutes} 分鐘
            </p>
            {note.tags.length > 0 && (
              <p className="font-mono-num mt-2 text-[13px] text-[var(--muted)]" aria-label="標籤">{note.tags.join(" · ")}</p>
            )}
            {note.indexLine && (
              <div className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
                <p className="font-mono-num text-xs text-[var(--tan)]">索引原文</p>
                <p className="mt-1.5 text-[17.5px] leading-[1.8] text-[var(--dim)]">{note.indexLine}</p>
              </div>
            )}
          </header>

          {note.toc.length > 0 && (
            <details className="group mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-3 xl:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">
                本頁章節
                <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className="text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <TocList note={note} />
            </details>
          )}

          {note.featured && (
            <section id={note.toc[0]?.anchor} tabIndex={-1} className="mt-8 border-y border-[var(--border-strong)] py-6" style={{ scrollMarginTop: 84 }}>
              <p className="font-mono-num text-xs text-[var(--tan)]">{note.featuredHeading ?? "一句話"}</p>
              <div className="mt-2 text-[21px] leading-[1.85]">
                <NoteMarkdown markdown={note.featured} toc={note.toc} section="featured" onOpenNote={onOpenNote} />
              </div>
            </section>
          )}

          <article className="mt-8">
            <NoteMarkdown markdown={note.body} toc={note.toc} section={note.featured ? "body" : "whole"} onOpenNote={onOpenNote} />
          </article>

          <div className="xl:hidden">
            <NotePanels note={note} onOpenNote={onOpenNote} />
          </div>

          {(note.prev || note.next) && (
            <nav aria-label="上一篇與下一篇" className="mt-16 grid gap-6 border-t border-[var(--border)] pt-6 sm:grid-cols-2">
              {note.prev ? (
                <button type="button" onClick={() => onOpenNote(note.prev!.fileName)} className="group text-left">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--muted)]">
                    <ArrowLeft size={14} strokeWidth={1.5} aria-hidden="true" />
                    上一篇
                  </span>
                  <span className="font-display balance mt-1.5 block text-[17px] leading-snug group-hover:text-[var(--accent)]">{note.prev.title}</span>
                </button>
              ) : (
                <span />
              )}
              {note.next && (
                <button type="button" onClick={() => onOpenNote(note.next!.fileName)} className="group text-left sm:text-right">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--muted)] sm:justify-end">
                    下一篇
                    <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <span className="font-display balance mt-1.5 block text-[17px] leading-snug group-hover:text-[var(--accent)]">{note.next.title}</span>
                </button>
              )}
            </nav>
          )}

          {note.provenance && (
            <p className="mt-12 border-t border-[var(--border)] pt-4 text-xs leading-relaxed text-[var(--muted)]">{note.provenance}</p>
          )}
        </div>

        {hasMargin && (
          <aside className="hidden xl:block">
            <div className="sticky top-6 max-h-[calc(100vh-48px)] overflow-y-auto pb-8 pr-1">
              {note.toc.length > 0 && (
                <div>
                  <p className="text-[13px] font-medium text-[var(--dim)]">本頁章節</p>
                  <TocList note={note} />
                </div>
              )}
              <NotePanels note={note} onOpenNote={onOpenNote} margin />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function TocList({ note }: { note: FullNote }) {
  const scrollTo = (anchor: string) => {
    const target = document.getElementById(anchor);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <ul className="mt-3 space-y-0.5">
      {note.toc.map((item, index) => (
        <li key={item.anchor} style={{ paddingLeft: `${(item.level - 2) * 14}px` }}>
          <button type="button" onClick={() => scrollTo(item.anchor)} className="flex w-full items-baseline gap-2 rounded-md px-1.5 py-1 text-left text-sm leading-snug text-[var(--dim)] hover:bg-[var(--surface)] hover:text-[var(--accent)]">
            {item.level === 2 && (
              <span className="font-mono-num shrink-0 text-[11px] text-[var(--tan)]">
                {String(note.toc.slice(0, index + 1).filter((t) => t.level === 2).length).padStart(2, "0")}
              </span>
            )}
            <span>{item.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NotePanels({ note, onOpenNote, margin = false }: {
  note: FullNote;
  onOpenNote: (fileName: string) => void;
  margin?: boolean;
}) {
  const sectionClass = margin ? "mt-8 border-t border-[var(--border)] pt-5" : "mt-14";
  return (
    <div>
      {note.openQuestions.length > 0 && (
        <section className={sectionClass}>
          {margin ? <h2 className="text-[13px] font-medium text-[var(--dim)]">待追問題（原文照錄）</h2> : <SectionLabel numeral="Q">待追問題（原文照錄）</SectionLabel>}
          <ol className="mt-4 space-y-3.5">
            {note.openQuestions.map((question, index) => (
              <li key={index} className="flex gap-2.5">
                <span className="font-mono-num shrink-0 pt-[3px] text-xs text-[var(--accent)]">{String(index + 1).padStart(2, "0")}</span>
                <div className="min-w-0 flex-1">
                  <NoteMarkdown markdown={question} onOpenNote={onOpenNote} compact />
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {note.sources.length > 0 && (
        <section className={sectionClass}>
          {margin ? <h2 className="text-[13px] font-medium text-[var(--dim)]">參考來源</h2> : <SectionLabel numeral="S">參考來源（出自筆記的參考章節）</SectionLabel>}
          <ul className="mt-3 space-y-1">
            {note.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer" className="group flex items-baseline gap-1.5 py-1 text-[15px] leading-relaxed text-[var(--accent)] underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-[var(--accent)]">
                  <span>{source.label}</span>
                  <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden="true" className="shrink-0 translate-y-[1px] text-[var(--muted)] group-hover:text-[var(--accent)]" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(note.outgoing.length > 0 || note.incoming.length > 0) && (
        <section className={sectionClass}>
          {margin ? <h2 className="text-[13px] font-medium text-[var(--dim)]">與其他筆記的參照</h2> : <SectionLabel numeral="R">與其他筆記的參照</SectionLabel>}
          {note.outgoing.length > 0 && (
            <div className="mt-3">
              <p className="text-[13px] text-[var(--muted)]">這篇提到的筆記</p>
              <ul className="mt-1.5 space-y-1">
                {note.outgoing.map((ref) => (
                  <li key={ref.fileName}>
                    <button type="button" onClick={() => onOpenNote(ref.fileName)} className="py-1 text-left text-[15px] leading-relaxed text-[var(--accent)] underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-[var(--accent)]">{ref.title}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {note.incoming.length > 0 && (
            <div className="mt-4">
              <p className="text-[13px] text-[var(--muted)]">提到這篇的筆記</p>
              <ul className="mt-1.5 space-y-1">
                {note.incoming.map((ref) => (
                  <li key={ref.fileName}>
                    <button type="button" onClick={() => onOpenNote(ref.fileName)} className="py-1 text-left text-[15px] leading-relaxed text-[var(--accent)] underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-[var(--accent)]">{ref.title}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
