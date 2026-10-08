"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type Candidate = { id: string; fullName: string; birthDate: string | null; nationalId: string | null };
type FatherCandidate = { ref: string; label: string; age: "ok" | "fail" | "unknown"; place: "match" | "differ" | "unknown" };
type FatherSuggestion = { status: "suggested" | "ambiguous" | "none"; reason: string; preselect: boolean; ref: string | null; candidates: FatherCandidate[] };
type Row = {
  _row: number;
  status: string;
  candidates: Candidate[];
  values: Record<string, string>;
  requiresChoice: boolean;
  errors: string[];
  father: FatherSuggestion | null;
  matchedId: string | null;
};
type Preview = { rows: Row[]; unknown: string[]; missing: string[]; templateVersion: string; fileTemplateVersion: string | null };
type ApproveResult = { created: number; updated: number; skipped: number; linked: number; conflicts: number; errors: { row: number | null; message: string }[] };
type Batch = { id: string; filename: string; newPeople: number; updatedPeople: number; skipped: number; conflicts: number; createdAt: string; adminUser: { username: string } };
type Filter = "all" | "errors" | "father-suggested" | "father-ambiguous" | "father-none" | "matches";

const fieldMap: Record<string, string> = {
  "الاسم": "firstName", "الأب": "fatherName", "الجد": "grandfatherName", "اسم الأم": "motherName", "العائلة": "familyName",
  "الكنية": "kunya", "الجنس": "gender", "رقم الهوية": "nationalId", "تاريخ الميلاد": "birthDate", "الحالة": "lifeStatus", "الحالة الاجتماعية": "maritalStatus",
  "تاريخ الوفاة": "deathDate", "رقم الجوال": "phone", "رقم الواتساب": "whatsapp", "الدولة": "country",
  "المقاطعة": "districtRegion", "المحافظة": "governorate", "المدينة": "city", "الحي": "neighborhood", "ملاحظات": "notes",
};

const isBlocked = (r: Row) => r.errors.length > 0 || r.status.startsWith("تعارض");

export function ImportClient() {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [approved, setApproved] = useState<Record<number, Record<string, boolean>>>({});
  const [fatherPick, setFatherPick] = useState<Record<number, string>>({});
  const [result, setResult] = useState<ApproveResult | null>(null);
  const [history, setHistory] = useState<Batch[]>([]);

  async function loadHistory() {
    try { setHistory((await api.get<{ batches: Batch[] }>("/api/v1/import/history")).batches); } catch { /* غير حاجز */ }
  }
  useEffect(() => { void loadHistory(); }, []);

  const rows = useMemo(() => preview?.rows ?? [], [preview]);

  async function runPreview() {
    if (!file) return;
    setBusy(true); setResult(null); setMessage("");
    try {
      const form = new FormData(); form.set("file", file);
      const r = await fetch("/api/v1/import/preview", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "تعذرت قراءة الملف");
      const p = d as Preview;
      setPreview(p);
      setChoice(Object.fromEntries(p.rows.filter((x) => x.status === "مطابقة قوية بالهوية").map((x) => [x._row, x.matchedId ?? ""])));
      setApproved(Object.fromEntries(p.rows.map((x) => [x._row, Object.fromEntries(Object.entries(x.values).filter(([, v]) => v !== "").map(([h]) => [fieldMap[h] ?? h, true]))])));
      setFatherPick(Object.fromEntries(p.rows.map((x) => [x._row, x.father?.status === "suggested" && x.father.preselect ? x.father.ref ?? "" : ""])));
      setFilter("all");
    } catch (e) {
      setPreview(null);
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const summary = useMemo(() => {
    const s = { total: rows.length, errors: 0, conflicts: 0, matches: 0, fresh: 0, fatherSuggested: 0, fatherPreselected: 0, fatherAmbiguous: 0, fatherNone: 0 };
    for (const r of rows) {
      if (r.errors.length) s.errors++;
      else if (r.status.startsWith("تعارض")) s.conflicts++;
      else if (r.status === "شخص جديد") s.fresh++;
      else s.matches++;
      if (r.father?.status === "suggested") { s.fatherSuggested++; if (r.father.preselect) s.fatherPreselected++; }
      if (r.father?.status === "ambiguous") s.fatherAmbiguous++;
      if (r.father?.status === "none") s.fatherNone++;
    }
    return s;
  }, [rows]);

  const visible = rows.filter((r) => {
    switch (filter) {
      case "errors": return isBlocked(r);
      case "father-suggested": return r.father?.status === "suggested";
      case "father-ambiguous": return r.father?.status === "ambiguous";
      case "father-none": return r.father?.status === "none";
      case "matches": return !isBlocked(r) && r.status !== "شخص جديد";
      default: return true;
    }
  });

  async function approve() {
    if (!preview) return;
    const linkedCount = rows.filter((r) => !isBlocked(r) && fatherPick[r._row]).length;
    if (!window.confirm(`سيتم حفظ ${rows.filter((r) => !isBlocked(r)).length} صفًا وربط ${linkedCount} شخصًا بآبائهم. متابعة؟`)) return;
    setBusy(true);
    try {
      const payload = {
        filename: file?.name,
        rows: rows.filter((r) => !isBlocked(r)).map((r) => ({
          rowNumber: r._row,
          row: r.values,
          existingId: choice[r._row] || undefined,
          approvedFields: approved[r._row] ?? {},
          skip: r.requiresChoice && !choice[r._row],
          fatherRef: fatherPick[r._row] || null,
        })),
      };
      const d = await api.post<ApproveResult>("/api/v1/import/approve", payload);
      setResult(d);
      setPreview(null);
      toast.show(d.conflicts ? "اكتمل الاعتماد مع صفوف مرفوضة" : "اكتمل الاعتماد", d.conflicts ? "error" : "success");
      await loadHistory();
    } catch (e) {
      toast.show((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    // الهاتف: الصفحة كلها تمرّر عموديًا؛ الحاسوب: الجدول وحده يمرّر داخل المساحة المتبقية
    <div className="mx-auto flex h-full max-w-7xl flex-col gap-2 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:overflow-hidden">
      {/* الرأس: عنوان + رفع الملف — سطر واحد مضغوط */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-bold">استيراد البيانات</h1>
        <a className="text-sm text-brand-700 underline" href="/api/v1/import/template">تنزيل القالب</a>
        <div className="flex items-center gap-2">
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="text-base sm:text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setResult(null); }} />
          <Button size="sm" disabled={!file || busy} loading={busy && !preview} onClick={() => void runPreview()}>تحقق ومعاينة</Button>
        </div>
      </div>

      {message && <p className="rounded bg-red-50 px-3 py-1.5 text-sm text-red-700">{message}</p>}

      {preview && (
        <div className="flex flex-col gap-2 md:min-h-0 md:flex-1">
          {preview.missing.length > 0 && (
            <p className="rounded bg-red-50 px-3 py-1.5 text-sm text-red-700">أعمدة مطلوبة ناقصة: {preview.missing.join("، ")}</p>
          )}
          {preview.unknown.length > 0 && (
            <p className="rounded bg-amber-50 px-3 py-1.5 text-sm text-amber-800">أعمدة غير معروفة: {preview.unknown.join("، ")}</p>
          )}
          {preview.fileTemplateVersion && preview.fileTemplateVersion !== preview.templateVersion && (
            <p className="rounded bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
              قالب {preview.fileTemplateVersion} ← {preview.templateVersion} (أُضيف عمود «اسم الأم»). يمكن المتابعة.
            </p>
          )}

          {rows.length > 0 && (
            <>
              {/* الإحصائيات في شريط أفقي مضغوط */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded border bg-[var(--surface)] px-3 py-1.5 text-xs">
                <span>الكل: <b>{summary.total}</b></span>
                <span>جدد: <b>{summary.fresh}</b></span>
                <span>مطابقات: <b>{summary.matches}</b></span>
                {(summary.errors + summary.conflicts) > 0 && <span className="text-red-600">أخطاء: <b>{summary.errors + summary.conflicts}</b></span>}
                <span>أب مقترح: <b>{summary.fatherPreselected}/{summary.fatherSuggested}</b></span>
                {summary.fatherAmbiguous > 0 && <span className="text-amber-600">ملتبس: <b>{summary.fatherAmbiguous}</b></span>}
                <span>بلا أب: <b>{summary.fatherNone}</b></span>
              </div>

              {/* الفلاتر + زر الاعتماد */}
              <div className="flex flex-wrap items-center gap-2">
                <select className="rounded border bg-[var(--surface)] px-2 py-1 text-base sm:text-sm" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                  <option value="all">كل الصفوف ({rows.length})</option>
                  <option value="errors">أخطاء وتعارضات</option>
                  <option value="father-suggested">أب مقترح</option>
                  <option value="father-ambiguous">عدة آباء محتملين</option>
                  <option value="father-none">بلا أب مطابق</option>
                  <option value="matches">مطابقات مع النظام</option>
                </select>
                <span className="text-xs text-[var(--text-muted)]">{visible.length} من {rows.length}</span>
                <Button size="sm" disabled={busy || summary.total === summary.errors + summary.conflicts} loading={busy} onClick={() => void approve()}>اعتماد المراجعة</Button>
              </div>

              {/* الجدول يأخذ كل المساحة المتبقية */}
              <div className="max-h-[65dvh] overflow-auto overscroll-contain rounded-lg border md:max-h-none md:min-h-0 md:flex-1">
                <table className="w-full min-w-[1000px] table-fixed border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-[var(--surface)] shadow-sm">
                    <tr className="text-right">
                      <th className="w-[50px] border-b p-2">صف</th>
                      <th className="w-[22%] border-b p-2">الاسم</th>
                      <th className="w-[14%] border-b p-2">الحالة</th>
                      <th className="w-[22%] border-b p-2">ربط الأب</th>
                      <th className="w-[20%] border-b p-2">الشخص المستهدف</th>
                      <th className="w-[14%] border-b p-2">الحقول المعتمدة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r) => (
                      <tr key={r._row} className="border-b border-[var(--border)] align-top hover:bg-[var(--surface-hover)]">
                        <td className="p-2 text-center tabular-nums">{r._row}</td>
                        <td className="truncate p-2">
                          <span className="font-medium">{[r.values["الاسم"], r.values["الأب"], r.values["الجد"], r.values["العائلة"]].filter(Boolean).join(" ")}</span>
                          {r.values["اسم الأم"] && <div className="truncate text-xs text-[var(--text-muted)]">الأم: {r.values["اسم الأم"]}</div>}
                          {r.values["تاريخ الميلاد"] && <div className="text-xs text-[var(--text-muted)]" dir="ltr">{r.values["تاريخ الميلاد"]}</div>}
                        </td>
                        <td className="p-2">
                          <span className={r.errors.length || r.status.startsWith("تعارض") ? "text-red-600" : "text-green-600"}>{r.status}</span>
                          {r.errors.length > 0 && (
                            <ul className="mt-1 list-inside list-disc text-xs text-red-600">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                          )}
                        </td>
                        <td className="p-2"><FatherCell row={r} value={fatherPick[r._row] ?? ""} onChange={(v) => setFatherPick((x) => ({ ...x, [r._row]: v }))} /></td>
                        <td className="p-2">
                          {isBlocked(r) ? "—" : r.candidates.length ? (
                            <select aria-label={`مرشح الصف ${r._row}`} className="w-full rounded border bg-[var(--surface)] px-1 text-base sm:text-sm" value={choice[r._row] ?? ""} onChange={(e) => setChoice((x) => ({ ...x, [r._row]: e.target.value }))}>
                              <option value="">{r.requiresChoice ? "اختر صراحة أو سيُتجاوز" : "إضافة كشخص جديد"}</option>
                              {r.candidates.map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.birthDate ? ` — ${c.birthDate}` : ""}</option>)}
                            </select>
                          ) : "شخص جديد"}
                        </td>
                        <td className="p-2">
                          <details>
                            <summary className="cursor-pointer text-xs">◄ مراجعة الحقول</summary>
                            <div className="mt-1 max-h-40 space-y-0.5 overflow-auto">
                              {Object.entries(r.values).filter(([, v]) => v !== "").map(([h, v]) => {
                                const field = fieldMap[h] ?? h;
                                return (
                                  <label key={h} className="flex items-start gap-1 text-xs">
                                    <input type="checkbox" className="mt-0.5" checked={approved[r._row]?.[field] ?? false} onChange={(e) => setApproved((a) => ({ ...a, [r._row]: { ...a[r._row], [field]: e.target.checked } }))} />
                                    <span className="break-all">{h}: {v}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {result && (
        <div className={`shrink-0 space-y-2 rounded-lg p-3 ${result.conflicts ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}>
          <p className="text-sm">تم الاعتماد: جديد {result.created}، تحديث {result.updated}، ربط بالأب {result.linked}، متجاوز {result.skipped}، مرفوض {result.conflicts}</p>
          {result.errors.length > 0 && (
            <ul className="max-h-40 list-inside list-disc overflow-auto text-xs">
              {result.errors.map((e, i) => <li key={i}>{e.row ? `صف ${e.row}: ` : ""}{e.message}</li>)}
            </ul>
          )}
        </div>
      )}

      {!preview && (
        <section className="shrink-0 border-t pt-3">
          <h2 className="mb-1 text-sm font-semibold">سجل الاستيراد</h2>
          {history.length === 0 ? <p className="text-xs text-[var(--text-muted)]">لا توجد عمليات استيراد معتمدة بعد.</p> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-xs">
              <thead><tr><th>الملف</th><th>التاريخ</th><th>المدير</th><th>جديد</th><th>محدّث</th><th>متجاوز</th><th>مرفوض</th></tr></thead>
              <tbody>{history.map((b) => <tr key={b.id}><td>{b.filename}</td><td dir="ltr">{new Date(b.createdAt).toLocaleString("en-GB")}</td><td>{b.adminUser.username}</td><td>{b.newPeople}</td><td>{b.updatedPeople}</td><td>{b.skipped}</td><td>{b.conflicts}</td></tr>)}</tbody>
            </table></div>
          )}
        </section>
      )}
    </div>
  );
}

function FatherCell({ row, value, onChange }: { row: Row; value: string; onChange: (v: string) => void }) {
  const f = row.father;
  if (isBlocked(row) || !f) return <span className="text-[var(--text-muted)]">—</span>;
  if (f.status === "none") return <span className="text-xs text-[var(--text-muted)]">{f.reason}</span>;
  const mark = (c: FatherCandidate) => [c.age === "ok" ? "عمر ✓" : "", c.place === "match" ? "مكان ✓" : c.place === "differ" ? "مكان ✗" : ""].filter(Boolean).join("، ");
  return (
    <div className="space-y-1">
      <select aria-label={`أب الصف ${row._row}`} className="max-w-72 rounded border bg-[var(--surface)] px-1 text-base sm:text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">بدون ربط</option>
        {f.candidates.map((c) => <option key={c.ref} value={c.ref}>{c.label}{mark(c) ? ` (${mark(c)})` : ""}</option>)}
      </select>
      <div className={`text-xs ${f.status === "ambiguous" ? "text-amber-600" : "text-[var(--text-muted)]"}`}>{f.reason}</div>
    </div>
  );
}
