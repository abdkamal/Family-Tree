"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type Candidate = { id: string; fullName: string; birthDate: string | null; nationalId: string | null };
type Row = { _row: number; status: string; candidates: Candidate[]; values: Record<string, string>; requiresChoice: boolean };
type Batch = { id: string; filename: string; newPeople: number; updatedPeople: number; skipped: number; conflicts: number; createdAt: string; adminUser: { username: string } };

const fieldMap: Record<string, string> = { "الاسم": "firstName", "الأب": "fatherName", "الجد": "grandfatherName", "العائلة": "familyName", "الكنية": "kunya", "الجنس": "gender", "رقم الهوية": "nationalId", "تاريخ الميلاد": "birthDate", "الحالة": "lifeStatus", "تاريخ الوفاة": "deathDate", "رقم الجوال": "phone", "رقم الواتساب": "whatsapp", "الدولة": "country", "المقاطعة": "districtRegion", "المحافظة": "governorate", "المدينة": "city", "الحي": "neighborhood", "ملاحظات": "notes" };

export function ImportClient() {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [info, setInfo] = useState("");
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [approved, setApproved] = useState<Record<number, Record<string, boolean>>>({});
  const [history, setHistory] = useState<Batch[]>([]);

  async function loadHistory() {
    try { setHistory((await api.get<{ batches: Batch[] }>("/api/v1/import/history")).batches); } catch { /* non-blocking */ }
  }
  useEffect(() => { void loadHistory(); }, []);

  async function preview() {
    if (!file) return;
    const form = new FormData(); form.set("file", file);
    try {
      const r = await fetch("/api/v1/import/preview", { method: "POST", body: form });
      const d = await r.json(); if (!r.ok) throw new Error(d.error || "فشل");
      setRows(d.rows);
      setChoice(Object.fromEntries(d.rows.filter((x: Row) => x.status === "مطابقة قوية بالهوية").map((x: Row) => [x._row, x.candidates[0]?.id ?? ""])));
      setApproved(Object.fromEntries(d.rows.map((x: Row) => [x._row, Object.fromEntries(Object.entries(x.values).filter(([, v]) => v !== "").map(([h]) => [fieldMap[h] ?? h, true]))])));
      setInfo(`الأعمدة غير المعروفة: ${d.unknown.join("، ") || "لا يوجد"} | الناقصة: ${d.missing.join("، ") || "لا يوجد"}`);
    } catch (e) { setInfo((e as Error).message); }
  }

  async function approve() {
    const payload = { filename: file?.name, rows: rows.filter((r) => !r.status.startsWith("تعارض")).map((r) => ({ row: r.values, existingId: choice[r._row], approvedFields: approved[r._row] ?? {}, skip: r.requiresChoice && !choice[r._row] })) };
    try {
      const d = await api.post<{ created: number; updated: number; conflicts: number; skipped: number }>("/api/v1/import/approve", payload);
      setInfo(`تم الاعتماد: جديد ${d.created}، تحديث ${d.updated}، متجاوز ${d.skipped}، تعارض ${d.conflicts}`);
      toast.show("اكتمل الاعتماد", "success"); await loadHistory();
    } catch (e) { toast.show((e as Error).message, "error"); }
  }

  return <div className="mx-auto max-w-6xl space-y-4 overflow-auto p-5">
    <h1 className="text-xl font-bold">استيراد البيانات</h1>
    <p className="text-sm text-[var(--text-muted)]">رفع ← تحقق ← مراجعة المطابقة والحقول ← اعتماد. لا تُكتب البيانات عند المعاينة.</p>
    <a className="inline-block text-brand-700 underline" href="/api/v1/import/template">تنزيل قالب Excel فارغ</a>
    <div className="flex gap-2"><input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><Button disabled={!file} onClick={() => void preview()}>تحقق ومعاينة</Button></div>
    {info && <p className="rounded bg-[var(--surface-2)] p-2">{info}</p>}
    {rows.length > 0 && <><Button onClick={() => void approve()}>اعتماد المراجعة</Button><table className="w-full text-sm"><thead><tr><th>صف</th><th>الاسم</th><th>الحالة</th><th>الشخص المستهدف</th><th>الحقول المعتمدة</th></tr></thead><tbody>{rows.slice(0, 100).map((r) => <tr key={r._row}><td>{r._row}</td><td>{r.values["الاسم"]}</td><td>{r.status}</td><td>{r.candidates.length ? <select aria-label={`مرشح الصف ${r._row}`} value={choice[r._row] ?? ""} onChange={(e) => setChoice((x) => ({ ...x, [r._row]: e.target.value }))}><option value="">{r.requiresChoice ? "اختر صراحة أو سيُتجاوز" : "إضافة كشخص جديد"}</option>{r.candidates.map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.birthDate ? ` — ${c.birthDate}` : ""}</option>)}</select> : "شخص جديد"}</td><td><details><summary>مراجعة الحقول</summary>{Object.entries(r.values).filter(([, v]) => v !== "").map(([h, v]) => { const field = fieldMap[h] ?? h; return <label key={h} className="ml-2 inline-flex gap-1"><input type="checkbox" checked={approved[r._row]?.[field] ?? false} onChange={(e) => setApproved((a) => ({ ...a, [r._row]: { ...a[r._row], [field]: e.target.checked } }))} />{h}: {v}</label>; })}</details></td></tr>)}</tbody></table></>}
    <section className="border-t pt-4"><h2 className="mb-2 font-semibold">سجل الاستيراد</h2>{history.length === 0 ? <p className="text-sm text-[var(--text-muted)]">لا توجد عمليات استيراد معتمدة بعد.</p> : <table className="w-full text-sm"><thead><tr><th>الملف</th><th>التاريخ</th><th>المدير</th><th>جديد</th><th>محدّث</th><th>متجاوز</th><th>تعارض</th></tr></thead><tbody>{history.map((b) => <tr key={b.id}><td>{b.filename}</td><td dir="ltr">{new Date(b.createdAt).toLocaleString("en-GB")}</td><td>{b.adminUser.username}</td><td>{b.newPeople}</td><td>{b.updatedPeople}</td><td>{b.skipped}</td><td>{b.conflicts}</td></tr>)}</tbody></table>}</section>
  </div>;
}
