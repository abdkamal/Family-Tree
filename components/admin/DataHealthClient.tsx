"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { HeartPulse, RefreshCw } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { HealthIssue } from "@/lib/data-health";

interface IssueView extends HealthIssue {
  count: number;
  people: { id: string; fullName: string }[];
}

interface Report {
  errors: number;
  warnings: number;
  info: number;
  checkedAt: string | null;
  issues: IssueView[];
}

interface Preview {
  fingerprint: string;
  count: number;
  people: { id: string; fullName: string }[];
  note: string | null;
  scope: { code: "UNREACHABLE_BRANCH" | "ROOT_INVALID"; personId?: string; all?: boolean };
}

const CODE_LABEL: Record<HealthIssue["code"], string> = {
  UNREACHABLE_BRANCH: "فرع غير ظاهر",
  SPOUSE_OUTSIDE: "خارج الرسم عمدًا",
  TREE_CYCLE: "دائرة في الشجرة",
  LINEAGE_CYCLE: "دائرة في النسب",
  ROLE_GENDER_MISMATCH: "تعارض الجنس والرابط",
  ROOT_INVALID: "جذر غير صالح",
  TREE_LINEAGE_MISMATCH: "أب شجري بلا نسب",
  DUPLICATE_CANDIDATE: "تطابق يحتاج مراجعة",
  MISSING_FORM_KEYS: "نواقص نموذج العائلة",
};

const SEVERITY_LABEL = { ERROR: "أخطاء", WARNING: "تنبيهات", INFO: "ملاحظات" };
const LIST_CAP = 50;

function NameList({ people }: { people: { id: string; fullName: string }[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? people : people.slice(0, LIST_CAP);
  return (
    <ul className="max-h-64 space-y-1 overflow-y-auto">
      {shown.map((person) => (
        <li key={person.id} className="text-sm">{person.fullName}</li>
      ))}
      {!expanded && people.length > LIST_CAP && (
        <li>
          <button type="button" className="min-h-11 text-sm text-brand-700 underline" onClick={() => setExpanded(true)}>
            عرض المزيد ({people.length - LIST_CAP})
          </button>
        </li>
      )}
    </ul>
  );
}

function PersonLinks({ issue }: { issue: IssueView }) {
  const [expanded, setExpanded] = useState(false);
  const direct = issue.code === "UNREACHABLE_BRANCH" || issue.code === "SPOUSE_OUTSIDE";
  const shown = expanded ? issue.people : issue.people.slice(0, LIST_CAP);
  return (
    <ul className="mt-2 space-y-1">
      {shown.map((person) => (
        <li key={person.id}>
          <Link
            href={direct ? `/?drawer=${person.id}` : `/?person=${person.id}`}
            className="inline-flex min-h-11 items-center text-sm text-brand-800 underline-offset-2 hover:underline dark:text-brand-200"
          >
            {person.fullName}
          </Link>
        </li>
      ))}
      {!expanded && issue.people.length > LIST_CAP && (
        <li>
          <button type="button" className="min-h-11 text-sm text-brand-700 underline" onClick={() => setExpanded(true)}>
            عرض المزيد ({issue.people.length - LIST_CAP})
          </button>
        </li>
      )}
    </ul>
  );
}

export function DataHealthClient() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const scan = useCallback(async (manual = false) => {
    setLoading(true);
    setError(null);
    if (manual) setDone(null);
    try {
      setReport(await api.post<Report>("/api/v1/data-health"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّر الفحص");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  async function openPreview(scope: Preview["scope"]) {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<Omit<Preview, "scope">>("/api/v1/data-health/preview", scope);
      setPreview({ ...result, scope });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّرت المعاينة");
    } finally {
      setBusy(false);
    }
  }

  async function confirmRepair() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ backupName: string | null; applied: number }>(
        "/api/v1/data-health/repair",
        { ...preview.scope, fingerprint: preview.fingerprint },
      );
      setPreview(null);
      setDone(
        result.applied === 0
          ? "لا شيء لتغييره. البيانات سليمة بالنسبة لهذا الإصلاح."
          : `تم الإصلاح. نسخة الأمان: ${result.backupName}`,
      );
      await scan(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّر الإصلاح");
    } finally {
      setBusy(false);
    }
  }

  const groups = new Map<string, IssueView[]>();
  for (const issue of report?.issues ?? []) {
    const list = groups.get(issue.code) ?? [];
    list.push(issue);
    groups.set(issue.code, list);
  }

  return (
    <div className="h-full overflow-y-auto bg-[var(--surface-2)] p-3 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                <HeartPulse className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold">صحة البيانات</h1>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  فحص للقراءة. الإصلاح الوحيد هو إظهار فرع مخفي كجذر مستقل.
                </p>
              </div>
            </div>
            <Button className="min-h-11" variant="secondary" onClick={() => void scan(true)} disabled={loading || busy}>
              <RefreshCw className="h-4 w-4" />
              إعادة الفحص
            </Button>
          </div>
          {report?.checkedAt && (
            <p className="mt-3 text-xs text-[var(--text-muted)]">
              آخر فحص: {new Date(report.checkedAt).toLocaleString("ar")}
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {done && (
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>
        )}

        <div className="grid grid-cols-3 gap-2">
          {(["ERROR", "WARNING", "INFO"] as const).map((severity) => (
            <div key={severity} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-center">
              <div className="text-2xl font-bold">
                {severity === "ERROR" ? report?.errors ?? "—" : severity === "WARNING" ? report?.warnings ?? "—" : report?.info ?? "—"}
              </div>
              <div className="text-xs text-[var(--text-muted)]">{SEVERITY_LABEL[severity]}</div>
            </div>
          ))}
        </div>

        {loading && <p className="text-sm text-[var(--text-muted)]">جارٍ الفحص...</p>}

        {!loading && report && (report.issues.some((issue) => issue.code === "UNREACHABLE_BRANCH")) && (
          <Button className="min-h-11 w-full sm:w-auto" disabled={busy} onClick={() => void openPreview({ code: "UNREACHABLE_BRANCH", all: true })}>
            إصلاح الكل الآمن
          </Button>
        )}

        {[...groups.entries()].map(([code, issues]) => (
          <section key={code} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-semibold">{CODE_LABEL[code as HealthIssue["code"]] ?? code}</h2>
            <div className="mt-3 space-y-3">
              {issues.map((issue, index) => (
                <div key={`${code}-${index}`} className="rounded-xl border border-[var(--border)] p-3">
                  <p className="text-sm">{issue.message}</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{issue.action}</p>
                  {issue.code === "MISSING_FORM_KEYS" ? (
                    <p className="mt-2 text-sm font-medium">{issue.count} شخص</p>
                  ) : (
                    <PersonLinks issue={issue} />
                  )}
                  {issue.repairable && (
                    <Button
                      className="mt-3 min-h-11"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void openPreview(
                          issue.code === "ROOT_INVALID"
                            ? { code: "ROOT_INVALID" }
                            : { code: "UNREACHABLE_BRANCH", personId: issue.personIds[0] },
                        )
                      }
                    >
                      إظهار كفرع مستقل
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <Modal open={!!preview} onClose={() => !busy && setPreview(null)} title="معاينة الإصلاح">
        {preview && (
          <div className="space-y-3">
            <p className="text-sm">
              سيظهر {preview.count} شخصًا في الشجرة. لا يُنشأ أب ولا يُدمج سجل، وبعد التأكيد تُحفظ نسخة أمان.
            </p>
            {preview.note && <p className="text-sm text-[var(--text-muted)]">{preview.note}</p>}
            <NameList people={preview.people} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button className="min-h-11" variant="secondary" disabled={busy} onClick={() => setPreview(null)}>
                إلغاء
              </Button>
              <Button className="min-h-11" disabled={busy || preview.count === 0} onClick={() => void confirmRepair()}>
                تأكيد الإصلاح
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
