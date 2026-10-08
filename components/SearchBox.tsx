"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { api } from "@/lib/client-api";
import type { SearchResult } from "@/lib/search";

export function SearchBox({ onPick }: { onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length === 0) {
      setResults([]);
      return;
    }
    // نلغي الطلب السابق حتى لا تطغى استجابة قديمة على الأحدث
    const ctrl = new AbortController();
    timer.current = setTimeout(async () => {
      try {
        const res = await api.get<{ results: SearchResult[] }>(
          `/api/v1/search?q=${encodeURIComponent(q)}`,
          { signal: ctrl.signal },
        );
        if (ctrl.signal.aborted) return;
        setResults(res.results);
        setOpen(true);
      } catch {
        if (!ctrl.signal.aborted) setResults([]);
      }
    }, 250);
    return () => {
      ctrl.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);

  return (
    <div ref={boxRef} data-testid="tree-search" className="relative min-w-0 w-full">
      <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="ابحث عن شخص..."
        aria-label="ابحث عن شخص"
        type="search"
        enterKeyHint="search"
        className="h-11 w-full min-w-0 rounded-xl border bg-[var(--surface)] py-0 pr-9 pl-12 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 sm:h-9 sm:text-sm"
      />
      {q && (
        <button
          onClick={() => {
            setQ("");
            setResults([]);
          }}
          aria-label="مسح"
          className="absolute left-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text)] hover:bg-[var(--surface-2)] sm:h-9 sm:w-9"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      {open && results.length > 0 && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border bg-[var(--surface)] shadow-soft">
          {results.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                onPick(r.id);
                setOpen(false);
                // يُغلق لوحة المفاتيح على الجوال ليظهر الشخص المحدّد
                (document.activeElement as HTMLElement | null)?.blur?.();
              }}
              className="flex w-full flex-col items-start border-b px-3 py-2.5 text-right text-sm last:border-0 hover:bg-[var(--surface-2)]"
            >
              <span className="font-medium">{r.fullName}</span>
              <span className="text-xs text-[var(--text-muted)]">
                {r.birthYear ? `مواليد ${r.birthYear}` : "الميلاد غير معروف"}
                {r.fatherName ? ` — الأب: ${r.fatherName}` : ""}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
