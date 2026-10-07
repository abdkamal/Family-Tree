"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { api } from "@/lib/client-api";
import { Input } from "@/components/ui/Field";
import type { SearchResult } from "@/lib/search";

interface Props {
  excludeId?: string;
  /** يعرض فقط الذكور أو الإناث (مثلًا الأب = ذكر). */
  gender?: "MALE" | "FEMALE";
  onPick: (person: SearchResult) => void;
}

export function PersonPicker({ excludeId, gender, onPick }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length === 0) {
      setResults([]);
      setLoading(false);
      return;
    }
    // نلغي الطلب السابق حتى لا تطغى استجابة قديمة على الأحدث
    const ctrl = new AbortController();
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get<{ results: SearchResult[] }>(
          `/api/v1/search?q=${encodeURIComponent(q)}`,
          { signal: ctrl.signal },
        );
        if (ctrl.signal.aborted) return;
        setResults(
          res.results.filter(
            (r) => r.id !== excludeId && (!gender || r.gender === gender),
          ),
        );
        setLoading(false);
      } catch {
        if (ctrl.signal.aborted) return;
        setResults([]);
        setLoading(false);
      }
    }, 250);
    return () => {
      ctrl.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q, excludeId, gender]);

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ابحث بالاسم..."
          aria-label="ابحث عن شخص بالاسم"
          className="pr-9"
          data-autofocus
        />
      </div>
      <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border">
        {loading && (
          <div className="px-3 py-3 text-sm text-[var(--text-muted)]">
            جارٍ البحث...
          </div>
        )}
        {!loading && q.trim() && results.length === 0 && (
          <div className="px-3 py-3 text-sm text-[var(--text-muted)]">
            لا نتائج
          </div>
        )}
        {results.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => onPick(r)}
            className="flex w-full flex-col items-start border-b px-3 py-2.5 text-right text-sm last:border-0 hover:bg-[var(--surface-2)]"
          >
            <span className="font-medium">{r.fullName}</span>
            <span className="text-xs text-[var(--text-muted)]">
              {r.gender === "MALE" ? "ذكر" : "أنثى"}
              {" — "}
              {r.birthYear ? `مواليد ${r.birthYear}` : "الميلاد غير معروف"}
              {r.fatherName ? ` — الأب: ${r.fatherName}` : ""}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
