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
  metadata?: { changes?: { field: string; from: string; to: string; sensitive?: boolean }[] } | null;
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
            <thead className="bg-[var(--surface-2)] text-[var(--text-muted)]"><tr><th className="p-3">التاريخ</th><th className="p-3">الحساب</th><th className="p-3">الحدث</th><th className="p-3">الشخص/السجل</th><th className="p-3">ما الذي تغيّر؟</th></tr></thead>
            <tbody className="divide-y divide-[var(--border)]">
              {logs.map((log) => {
                const changes = Array.isArray(log.metadata?.changes) ? log.metadata.changes : [];
                return <tr key={log.id}><td className="whitespace-nowrap p-3 num-ltr">{new Date(log.createdAt).toLocaleString("en-GB")}</td><td className="p-3 font-medium">{log.actor}</td><td className="p-3 font-medium">{log.action}</td><td className="p-3">{log.entityLabel ?? "—"}</td><td className="p-3">{changes.length ? <ul className="space-y-1">{changes.map((change, index) => <li key={`${change.field}-${index}`}><span className="font-medium">{change.field}:</span> {change.sensitive ? "تم تعديل القيمة" : <><span className="text-[var(--text-muted)]">{change.from}</span> ← <span>{change.to}</span></>}</li>)}</ul> : <>{log.summary}{!log.metadata && log.action === "تعديل شخص" && <span className="mr-1 text-xs text-[var(--text-muted)]">(سجل سابق بلا تفاصيل مقارنة)</span>}</>}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
