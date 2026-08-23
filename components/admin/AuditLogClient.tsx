"use client";

import { useCallback, useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type AuditLog = {
  id: string;
  action: string;
  entityType: string;
  entityLabel: string | null;
  summary: string;
  actor: string;
  createdAt: string;
};

export function AuditLogClient() {
  const toast = useToast();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.get<{ logs: AuditLog[] }>("/api/v1/audit");
      setLogs(result.logs);
    } catch (error) {
      toast.show((error as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className="rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><History className="h-5 w-5 text-brand-700" />سجل التدقيق</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">آخر 200 عملية مؤثرة، دون عرض كلمات المرور أو الحقول الحساسة.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void load()} loading={loading}>
          <RefreshCw className="h-4 w-4" /> تحديث
        </Button>
      </div>
      {loading ? (
        <p className="py-8 text-center text-sm text-[var(--text-muted)]">جارٍ التحميل...</p>
      ) : logs.length === 0 ? (
        <p className="rounded-xl bg-[var(--surface-2)] p-4 text-sm text-[var(--text-muted)]">لا توجد عمليات موثقة بعد. ستظهر العمليات الجديدة هنا.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="min-w-full text-right text-sm">
            <thead className="bg-[var(--surface-2)] text-[var(--text-muted)]"><tr><th className="p-3">التاريخ</th><th className="p-3">الحساب</th><th className="p-3">العملية</th><th className="p-3">التفاصيل</th></tr></thead>
            <tbody className="divide-y divide-[var(--border)]">
              {logs.map((log) => <tr key={log.id}><td className="whitespace-nowrap p-3 num-ltr">{new Date(log.createdAt).toLocaleString("en-GB")}</td><td className="p-3 font-medium">{log.actor}</td><td className="p-3">{log.action}</td><td className="p-3">{log.summary}{log.entityLabel ? ` — ${log.entityLabel}` : ""}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
