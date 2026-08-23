"use client";

import { useEffect, useState } from "react";
import { Cake, CalendarDays, UserRound, X } from "lucide-react";
import { api } from "@/lib/client-api";

interface BirthdayItem {
  id: string;
  fullName: string;
  photoId: string | null;
  daysUntil: number;
  daysLabel: string;
  dateLabel: string;
  turningAge: number;
}

export function BirthdaysPanel({
  onClose,
  onNavigate,
}: {
  onClose: () => void;
  onNavigate: (id: string) => void;
}) {
  const [birthdays, setBirthdays] = useState<BirthdayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ birthdays: BirthdayItem[] }>("/api/v1/birthdays")
      .then((result) => setBirthdays(result.birthdays))
      .catch((err) => setError((err as Error).message || "تعذر تحميل أعياد الميلاد"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b p-3">
        <div className="flex items-center gap-2">
          <Cake className="h-5 w-5 text-brand-700" />
          <div>
            <h3 className="font-semibold">أعياد الميلاد القادمة</h3>
            <p className="text-xs text-[var(--text-muted)]">خلال الثلاثين يومًا القادمة</p>
          </div>
        </div>
        <button onClick={onClose} aria-label="إغلاق أعياد الميلاد" className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)]">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {loading && <p className="py-8 text-center text-sm text-[var(--text-muted)]">جارٍ التحميل...</p>}
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {!loading && !error && birthdays.length === 0 && (
          <div className="py-10 text-center">
            <CalendarDays className="mx-auto h-9 w-9 text-[var(--text-muted)]" />
            <p className="mt-3 text-sm">لا توجد أعياد ميلاد خلال الفترة القادمة</p>
          </div>
        )}
        {birthdays.map((birthday) => (
          <button
            key={birthday.id}
            onClick={() => { onNavigate(birthday.id); onClose(); }}
            className="flex w-full items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-right transition hover:border-brand-400 hover:bg-brand-50"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-brand-700">
              {birthday.photoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/v1/photos/${birthday.photoId}`} alt="" className="h-full w-full object-cover" />
              ) : <UserRound className="h-5 w-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{birthday.fullName}</span>
              <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{birthday.dateLabel} • سيبلغ {birthday.turningAge} سنة</span>
            </span>
            <span className="shrink-0 rounded-full bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-700">{birthday.daysLabel}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
