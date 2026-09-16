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
};
type Preview = { rows: Row[]; unknown: string[]; missing: string[]; templateVersion: string; fileTemplateVersion: string | null };
type ApproveResult = { created: number; updated: number; skipped: number; linked: number; conflicts: number; errors: { row: number | null; message: string }[] };
type Batch = { id: string; filename: string; newPeople: number; updatedPeople: number; skipped: number; conflicts: number; createdAt: string; adminUser: { username: string } };
type Filter = "all" | "errors" | "father-suggested" | "father-ambiguous" | "father-none" | "matches";

const fieldMap: Record<string, string> = {
  "الاسم": "firstName", "الأب": "fatherName", "الجد": "grandfatherName", "اسم الأم": "motherName", "العائلة": "familyName",
  "الكنية": "kunya", "الجنس": "gender", "رقم الهوية": "nationalId", "تاريخ الميلاد": "birthDate", "الحالة": "lifeStatus",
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
      setChoice(Object.fromEntries(p.rows.filter((x) => x.status === "مطابقة قوية بالهوية").map((x) => [x._row, x.candidates[0]?.id ?? ""])));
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
    <div className="mx-auto max-w-7xl space-y-4 overflow-auto p-5">
      <h1 className="text-xl font-bold">استيراد البيانات</h1>
      <p className="text-sm text-[var(--text-muted)]">رفع ← تحقق ← مراجعة المطابقة والآباء والحقول ← اعتماد. لا تُكتب البيانات عند المعاينة.</p>
      <a className="inline-block text-brand-700 underline" href="/api/v1/import/template">تنزيل قالب Excel فارغ</a>

      <div className="flex flex-wrap items-center gap-2">
        <input type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setResult(null); }} />
        <Button disabled={!file || busy} loading={busy && !preview} onClick={() => void runPreview()}>تحقق ومعاينة</Button>
      </div>

      {message && <p className="rounded-lg bg-red-50 p-3 text-red-700">{message}</p>}

      {preview && (
        <div className="space-y-3">
          {preview.missing.length > 0 && (
            <p className="rounded-lg bg-red-50 p-3 text-red-700">أعمدة مطلوبة ناقصة: {preview.missing.join("، ")}</p>
          )}
          {preview.unknown.length > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-800">أعمدة غير معروفة ستُتجاهل: {preview.unknown.join("، ")}</p>
          )}
          {preview.fileTemplateVersion && preview.fileTemplateVersion !== preview.templateVersion && (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
              هذا القالب إصدار {preview.fileTemplateVersion}، والإصدار الحالي {preview.templateVersion} (أُضيف عمود «اسم الأم»). يمكن المتابعة.
            </p>
          )}

          {rows.length > 0 && (
            <>
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <Stat label="إجمالي الصفوف" value={summary.total} />
                <Stat label="أشخاص جدد" value={summary.fresh} />
                <Stat label="مطابقات مع النظام" value={summary.matches} />
                <Stat label="صفوف فيها أخطاء/تعارض" value={summary.errors + summary.conflicts} tone={summary.errors + summary.conflicts ? "bad" : undefined} />
                <Stat label="أب مقترح (محدد مسبقًا)" value={`${summary.fatherPreselected} / ${summary.fatherSuggested}`} />
                <Stat label="عدة آباء محتملين" value={summary.fatherAmbiguous} tone={summary.fatherAmbiguous ? "warn" : undefined} />
                <Stat label="بلا أب مطابق" value={summary.fatherNone} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm">عرض:
                  <select className="mr-2 rounded border bg-[var(--surface)] px-2 py-1" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                    <option value="all">كل الصفوف ({rows.length})</option>
                    <option value="errors">أخطاء وتعارضات</option>
                    <option value="father-suggested">أب مقترح</option>
                    <option value="father-ambiguous">عدة آباء محتملين</option>
                    <option value="father-none">بلا أب مطابق</option>
                    <option value="matches">مطابقات مع النظام</option>
                  </select>
                </label>
                <Button disabled={busy || summary.total === summary.errors + summary.conflicts} loading={busy} onClick={() => void approve()}>اعتماد المراجعة</Button>
              </div>

              <div className="max-h-[70vh] overflow-auto rounded-lg border">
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
                            <select aria-label={`مرشح الصف ${r._row}`} className="w-full rounded border bg-[var(--surface)] px-1" value={choice[r._row] ?? ""} onChange={(e) => setChoice((x) => ({ ...x, [r._row]: e.target.value }))}>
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
              <p className="text-xs text-[var(--text-muted)]">يعرض {visible.length} من {rows.length} صف</p>
            </>
          )}
        </div>
      )}

      {result && (
        <div className={`space-y-2 rounded-lg p-3 ${result.conflicts ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}>
          <p>تم الاعتماد: جديد {result.created}، تحديث {result.updated}، ربط بالأب {result.linked}، متجاوز {result.skipped}، مرفوض {result.conflicts}</p>
          {result.errors.length > 0 && (
            <ul className="max-h-64 list-inside list-disc overflow-auto text-sm">
              {result.errors.map((e, i) => <li key={i}>{e.row ? `صف ${e.row}: ` : ""}{e.message}</li>)}
            </ul>
          )}
        </div>
      )}

      <section className="border-t pt-4">
        <h2 className="mb-2 font-semibold">سجل الاستيراد</h2>
        {history.length === 0 ? <p className="text-sm text-[var(--text-muted)]">لا توجد عمليات استيراد معتمدة بعد.</p> : (
          <table className="w-full text-sm">
            <thead><tr><th>الملف</th><th>التاريخ</th><th>المدير</th><th>جديد</th><th>محدّث</th><th>متجاوز</th><th>مرفوض</th></tr></thead>
            <tbody>{history.map((b) => <tr key={b.id}><td>{b.filename}</td><td dir="ltr">{new Date(b.createdAt).toLocaleString("en-GB")}</td><td>{b.adminUser.username}</td><td>{b.newPeople}</td><td>{b.updatedPeople}</td><td>{b.skipped}</td><td>{b.conflicts}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "bad" | "warn" }) {
  const color = tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-600" : "";
  return (
    <div className="rounded-lg border p-2">
      <div className="text-xs text-[var(--text-muted)]">{label}</div>
      <div className={`text-lg font-semibold ${color}`}>{value}</div>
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
      <select aria-label={`أب الصف ${row._row}`} className="max-w-72 rounded border bg-[var(--surface)] px-1" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">بدون ربط</option>
        {f.candidates.map((c) => <option key={c.ref} value={c.ref}>{c.label}{mark(c) ? ` (${mark(c)})` : ""}</option>)}
      </select>
      <div className={`text-xs ${f.status === "ambiguous" ? "text-amber-600" : "text-[var(--text-muted)]"}`}>{f.reason}</div>
    </div>
  );
}
