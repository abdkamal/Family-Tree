"use client";

import { useEffect, useState } from "react";
import { ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";

interface Row {
  id: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
  archivedAt: string | null;
}

export function ArchiveClient() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const res = await api.get<{ people: Row[] }>("/api/v1/archive");
      setRows(res.people);
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function restore(id: string) {
    try {
      await api.post(`/api/v1/people/${id}/restore`);
      toast.show("تمت الاستعادة", "success");
      load();
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  return (
    // main في التخطيط overflow-hidden؛ بدون حاوية تمرير لا تصل القائمة الطويلة لآخر عنصر
    <div className="h-full overflow-y-auto overscroll-contain">
    <div className="mx-auto max-w-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <h1 className="mb-4 text-xl font-bold">الأرشيف</h1>
      {loading ? (
        <p className="text-[var(--text-muted)]">جارٍ التحميل...</p>
      ) : rows.length === 0 ? (
        <p className="text-[var(--text-muted)]">لا يوجد أشخاص مؤرشفون.</p>
      ) : (
        <div className="divide-y rounded-2xl border bg-[var(--surface)]">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center gap-3 p-3">
              <div className="flex-1">
                <div className="font-medium">{r.fullName}</div>
                <div className="text-xs text-[var(--text-muted)]">
                  {r.gender === "MALE" ? "ذكر" : "أنثى"}
                </div>
              </div>
              <Button size="sm" variant="secondary" className="h-11 sm:h-9" onClick={() => restore(r.id)}>
                <ArchiveRestore className="h-4 w-4" />
                استعادة
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
    </div>
  );
}
