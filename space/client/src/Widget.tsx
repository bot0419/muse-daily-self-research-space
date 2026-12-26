// The widget: one glanceable thing — the newest dated research note in
// the library. It leads with the note's own date and title (verbatim from
// the file), then library counts computed by the parser; larger sizes add
// the note's index line and the run of other dated notes. Tapping the
// widget opens the Space, where the full text can be read.

import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { widgetId } from "./spaceTarget";
import { useWidgetSize, WidgetFrame } from "./widget-kit";

function shortDate(iso: string): string {
  const [, month, day] = iso.split("-");
  if (!month || !day) return iso;
  return `${Number(month)} 月 ${Number(day)} 日`;
}

// Note titles are long, essay-style titles. The widget shows the part
// before the first colon (or the whole title when there is none), capped
// so it wraps inside the box instead of running past it.
function shortTitle(title: string, max: number): string {
  const head = title.split(/[：:]/)[0]?.trim() || title;
  return head.length > max ? `${head.slice(0, max)}…` : head;
}

const clamp2: CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};

const clamp1: CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 1,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};

export function Widget() {
  const size = useWidgetSize();
  const query = useQuery({
    queryKey: ["library"],
    queryFn: () => api.getLibrary({}),
  });
  const data = query.data;
  const newest = data?.newestDated ?? null;
  const dated = (data?.notes ?? [])
    .filter((n) => n.startedDate !== null && n.fileName !== newest?.fileName)
    .sort((a, b) => (b.startedDate ?? "").localeCompare(a.startedDate ?? ""))
    .slice(0, 4);

  return (
    <WidgetFrame>
      <div
        data-widget={widgetId ?? "default"}
        className="widget-text"
        style={{ display: "flex", flexDirection: "column", gap: 6, height: "100%" }}
      >
        <span className="widget-eyebrow widget-dim">
          最新研究筆記{newest?.startedDate ? ` · ${shortDate(newest.startedDate)}` : ""}
        </span>
        {newest ? (
          <>
            <p className="widget-title font-display" style={clamp2}>
              {shortTitle(newest.title, size === "small" ? 18 : 30)}
            </p>
            {size !== "small" && newest.indexLine && (
              <p className="widget-body widget-dim" style={clamp2}>
                {newest.indexLine}
              </p>
            )}
            <p className="widget-note widget-dim">
              {newest.openQuestionCount > 0 ? `待追問題 ${newest.openQuestionCount} 條 · ` : ""}
              筆記庫共 {data?.meta?.totalNotes ?? 0} 篇
            </p>
            {size === "large" && dated.length > 0 && (
              <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="widget-eyebrow widget-dim">其他有日期的筆記</span>
                {dated.map((note) => (
                  <p key={note.fileName} className="widget-note font-display" style={clamp1}>
                    {note.startedDate ? `${shortDate(note.startedDate)}　` : ""}
                    {shortTitle(note.title, 24)}
                  </p>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="widget-body widget-dim">
            {query.isPending ? "正在載入…" : "筆記庫尚未解析"}
          </p>
        )}
      </div>
    </WidgetFrame>
  );
}
