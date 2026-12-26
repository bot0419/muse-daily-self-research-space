import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, Copy, Download, ExternalLink, X } from "lucide-react";
import { api } from "./api";

async function readSource(fileName: string) {
  const { base64 } = await api.downloadNote({ fileName });
  if (base64 === null) throw new Error("Note file not found");
  return base64;
}

function openSource(fileName: string, text: string) {
  let tab: Window | null = null;
  try {
    tab = window.open("", "_blank");
    if (!tab) return false;
    tab.opener = null;
    const doc = tab.document;
    doc.title = fileName;
    doc.documentElement.lang = "zh-Hant";
    doc.documentElement.style.colorScheme = "light dark";
    const viewport = doc.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    doc.head.append(viewport);
    const pre = doc.createElement("pre");
    pre.style.cssText = "max-width: 88ch; margin: 1.5rem auto; padding: 0 1rem; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 1rem; line-height: 1.65";
    pre.textContent = text;
    doc.body.append(pre);
    return true;
  } catch {
    // A sandbox can allow popups but deny access to their documents.
    tab?.close();
    return false;
  }
}

// Load on disclosure so both actions run directly in the user's click.
function SourceOptions({ fileName, onSelect }: {
  fileName: string;
  onSelect: (action: "view" | "copy", text: string) => void;
}) {
  const source = useQuery({
    queryKey: ["markdown", fileName],
    queryFn: async () => {
      const binary = atob(await readSource(fileName));
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    },
    gcTime: 0,
    retry: false,
  });
  const item = "flex min-h-11 w-full items-center gap-2 rounded-lg px-3 hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)] aria-disabled:cursor-wait aria-disabled:opacity-60";
  return (
    <>
      <button type="button" className={item} aria-disabled={!source.isSuccess} onClick={() => source.isSuccess && onSelect("view", source.data)}>
        <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
        檢視原始 Markdown<span className="sr-only">（開新分頁）</span>
      </button>
      <button type="button" className={item} aria-disabled={!source.isSuccess} onClick={() => source.isSuccess && onSelect("copy", source.data)}>
        <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
        複製原文
      </button>
      {source.isPending && <p role="status" className="px-3 py-2 text-[var(--dim)]">正在讀取原文</p>}
      {source.isError && <p role="alert" className="px-3 py-2">讀取失敗，請重新展開選單。</p>}
    </>
  );
}

export function MarkdownActions({ fileName }: { fileName: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [fallback, setFallback] = useState<"view" | "copy" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const disclosure = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  const download = useMutation({
    mutationFn: async () => {
      const base64 = await readSource(fileName);
      const link = document.createElement("a");
      link.download = fileName;
      link.href = `data:text/markdown;charset=utf-8;base64,${base64}`;
      link.click();
    },
    onSuccess: () => setMessage("如果沒有開始下載，可從選單檢視或複製原文。"),
  });

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!disclosure.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  async function select(action: "view" | "copy", text: string) {
    setOpen(false);
    trigger.current?.focus();
    if (action === "view") {
      if (openSource(fileName, text)) return;
    } else {
      try {
        await navigator.clipboard.writeText(text);
        setMessage("已複製原文");
        return;
      } catch {
        // Clipboard writes may be denied by the embedding page.
      }
    }
    if (!field.current || !dialog.current) return;
    setFallback(action);
    field.current.value = text;
    dialog.current.showModal();
    field.current.focus();
    if (action === "copy") field.current.select();
  }

  return (
    <div className="relative ml-auto text-sm text-[var(--dim)]">
      <div className="flex rounded-lg bg-[var(--surface)] font-medium ring-1 ring-[var(--border)]">
        <button type="button" disabled={download.isPending} aria-busy={download.isPending} onClick={() => { setMessage(""); download.mutate(); }}
          className="flex min-h-10 items-center gap-2 rounded-l-lg px-3 hover:bg-[var(--surface-2)] disabled:opacity-50">
          <Download size={16} strokeWidth={1.5} aria-hidden="true" />
          下載 Markdown
        </button>
        <div ref={disclosure} className="relative border-l border-[var(--border)]"
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) {
              setOpen(false);
              trigger.current?.focus();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (!open) trigger.current?.click();
              const down = event.key === "ArrowDown";
              requestAnimationFrame(() => {
                const items = disclosure.current?.querySelectorAll<HTMLButtonElement>(":scope > div > button");
                if (!items?.length) return;
                const current = Array.prototype.indexOf.call(items, document.activeElement);
                const start = current === -1 && !down ? 0 : current;
                items[(start + (down ? 1 : -1) + items.length) % items.length]?.focus();
              });
            }
          }}>
          <button type="button" ref={trigger} aria-expanded={open} aria-controls={id} aria-label="更多 Markdown 操作"
            onClick={() => { setMessage(""); if (download.isError) download.reset(); setOpen(!open); }}
            className="grid size-10 place-items-center rounded-r-lg hover:bg-[var(--surface-2)] aria-expanded:bg-[var(--surface-2)]">
            <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className={open ? "rotate-180" : ""} />
          </button>
          <div id={id} hidden={!open} className="absolute right-0 top-full z-10 mt-2 w-max max-w-[calc(100vw-40px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 text-[var(--text)] shadow-[var(--shadow-page)] dark:shadow-none">
            {open && <SourceOptions fileName={fileName} onSelect={select} />}
          </div>
        </div>
      </div>
      <div className="absolute right-0 top-full mt-2 w-max max-w-[min(16rem,calc(100vw-40px))] rounded-lg bg-[var(--surface)] shadow-[var(--shadow-page)] dark:shadow-none">
        <p role="status" className="px-3 py-2 empty:p-0">{download.isPending ? "準備下載中" : message}</p>
        {download.isError && <p role="alert" className="px-3 py-2 text-[var(--tan)]">下載失敗，請再試一次。</p>}
      </div>
      <dialog ref={dialog} aria-label="原始 Markdown" onClose={() => { if (field.current) field.current.value = ""; setFallback(null); }}
        className="m-auto w-[min(52rem,92vw)] overscroll-contain rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)] backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-black/40">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="truncate font-mono text-sm">{fileName}</h1>
          <button type="button" aria-label="關閉原文" onClick={() => dialog.current?.close()} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-[var(--surface-2)]">
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        <p role="status" className="mb-3">{fallback === "copy" ? "無法寫入剪貼簿，請手動複製下方原文。" : "無法開啟新分頁，請在此檢視原文。"}</p>
        <textarea ref={field} readOnly aria-label="Markdown 原文" className="block h-[60vh] w-full resize-none rounded-lg bg-[var(--code-bg)] p-3 font-mono text-base leading-relaxed" />
      </dialog>
    </div>
  );
}
