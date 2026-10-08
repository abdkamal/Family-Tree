"use client";
import { useCallback, useEffect, useState } from "react";
import { Database, Download, Upload, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { api } from "@/lib/client-api";

type BackupFile = {name: string; bytes: number; createdAt: string; safetyCopy: boolean};
type Preview = {createdAt: string; appVersion: string; people: number; users: number; relationships: number; photos: number; hash: string};
const headers = {"x-familytree-backup": "1"};
function date(value: string) { return new Intl.DateTimeFormat("ar-EG", {dateStyle: "medium", timeStyle: "short"}).format(new Date(value)); }
async function responseError(response: Response) { const body = await response.json().catch(() => null); return new Error(body?.error || "تعذرت العملية. حاول مجددًا."); }

export function DatabaseBackupClient() {
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<"export" | "preview" | "import" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => setFiles(await api.get<BackupFile[]>("/api/v1/database/backups")), []);
  useEffect(() => { load().catch((e: Error) => setError(e.message)); }, [load]);
  const close = useCallback(() => { if (busy !== "import") {setPreview(null); setConfirmed(false);} }, [busy]);

  async function exportFile() {
    setBusy("export"); setError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/database/export", {method: "POST", headers});
      if (!response.ok) throw await responseError(response);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] || "family-tree.ftbackup";
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("تم تصدير النسخة وحفظ نسخة إضافية في قائمة النسخ أدناه.");
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  async function previewFile() {
    if (!file) return;
    setBusy("preview"); setError(""); setNotice("");
    try {
      if (file.size > 100 * 1024 * 1024) throw new Error("الحد الأقصى للملف 100 ميغابايت.");
      const body = new FormData(); body.set("file", file);
      const response = await fetch("/api/v1/database/preview", {method: "POST", headers, body});
      if (!response.ok) throw await responseError(response);
      setPreview(await response.json()); setConfirmed(false);
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  async function importFile() {
    if (!file || !preview || !confirmed) return;
    setBusy("import"); setError("");
    try {
      const body = new FormData(); body.set("file", file); body.set("hash", preview.hash); body.set("confirmation", "REPLACE_DATABASE");
      const response = await fetch("/api/v1/database/import", {method: "POST", headers, body});
      if (!response.ok) throw await responseError(response);
      window.location.replace("/login");
    } catch (e) { setError((e as Error).message); setPreview(null); await load().catch(() => undefined); }
    finally { setBusy(null); }
  }
  return (
    <section className="space-y-5 rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
      <div><h2 className="flex items-center gap-2 font-semibold"><Database className="h-5 w-5" />قاعدة البيانات</h2><p className="mt-2 text-sm text-[var(--text-muted)]">نسخة كاملة تشمل الأشخاص والعلاقات والحسابات والإعدادات والسجلات والصور. يمكن نقلها بين نسخ النظام المتوافقة.</p></div>
      {error && <p role="alert" className="rounded-xl border border-red-400/50 bg-red-500/10 p-3 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-brand-500/40 bg-brand-500/10 p-3 text-sm">{notice}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-3 rounded-xl border p-4"><h3 className="font-semibold">تصدير قاعدة البيانات</h3><p className="text-sm text-[var(--text-muted)]">تنزيل ملف واحد بامتداد .ftbackup للاحتفاظ به أو استيراده على حاسوب آخر. يحتوي معلومات خاصة بالحسابات والعائلة.</p><Button onClick={exportFile} loading={busy === "export"} disabled={busy !== null}><Download className="h-4 w-4" />تصدير النسخة</Button></div>
        <div className="space-y-3 rounded-xl border p-4"><h3 className="font-semibold">استيراد قاعدة البيانات</h3><p className="text-sm text-[var(--text-muted)]">اختر ملف .ftbackup صادرًا من النظام لمعاينة محتواه قبل استبدال البيانات الحالية. الحد الأقصى 100 ميغابايت.</p><input aria-label="ملف النسخة الاحتياطية" type="file" disabled={busy !== null} onChange={(e) => {const picked = e.target.files?.[0] ?? null; if (picked && !picked.name.toLowerCase().endsWith(".ftbackup")) {setFile(null); setPreview(null); setError("الملف المختار ليس نسخة .ftbackup"); e.target.value = ""; return;} setFile(picked); setPreview(null); setError("");}} className="block w-full min-w-0 rounded-lg border bg-[var(--surface-2)] p-2 text-base text-[var(--text)] sm:text-sm" /><Button variant="secondary" onClick={previewFile} loading={busy === "preview"} disabled={!file || busy !== null}><Upload className="h-4 w-4" />معاينة النسخة</Button></div>
      </div>
      <p className="flex items-start gap-2 text-sm text-[var(--text-muted)]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />تُحفظ نسخة أمان تلقائيًا قبل الاستيراد. إذا تعذّر حفظها أو فشل استبدال السجلات، تبقى قاعدة البيانات السابقة محفوظة.</p>
      <div><h3 className="mb-3 font-semibold">النسخ المحفوظة</h3>{files.length === 0 ? <p className="text-sm text-[var(--text-muted)]">لا توجد نسخ بعد.</p> : <ul className="max-h-72 divide-y overflow-y-auto rounded-xl border">{files.map((item) => <li key={item.name} className="flex flex-wrap items-center justify-between gap-2 p-3"><div className="text-sm"><p>{item.safetyCopy ? "نسخة أمان قبل الاستيراد" : "نسخة تصدير"}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{date(item.createdAt)} — {(item.bytes / 1024 / 1024).toFixed(2)} MB</p></div><a className="rounded-lg border px-3 py-2 text-sm hover:bg-[var(--surface-2)]" href={`/api/v1/database/backups/${encodeURIComponent(item.name)}`} download>تنزيل</a></li>)}</ul>}</div>
      <Modal open={preview !== null} onClose={close} title="تأكيد استيراد قاعدة البيانات" footer={<><Button variant="secondary" onClick={close} disabled={busy === "import"}>إلغاء</Button><Button variant="danger" onClick={importFile} loading={busy === "import"} disabled={!confirmed || busy !== null}>استبدال البيانات واستيراد النسخة</Button></>}>
        {preview && <div className="space-y-4 text-sm"><p>تاريخ النسخة: {date(preview.createdAt)}</p><dl className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--surface-2)] p-3"><div><dt>الأشخاص</dt><dd className="mt-1 font-bold">{preview.people}</dd></div><div><dt>العلاقات</dt><dd className="mt-1 font-bold">{preview.relationships}</dd></div><div><dt>الحسابات</dt><dd className="mt-1 font-bold">{preview.users}</dd></div><div><dt>ملفات الصور</dt><dd className="mt-1 font-bold">{preview.photos}</dd></div></dl><p>ستُستبدل البيانات الحالية بمحتوى النسخة، وسيتم تسجيل الخروج من جميع الحسابات. بعد الاستيراد استخدم اسم المستخدم وكلمة المرور المحفوظين في النسخة المستوردة.</p><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy === "import"} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" /><span>أفهم أن هذه العملية تستبدل البيانات الحالية، وأعرف بيانات الدخول للنسخة المستوردة.</span></label>{busy === "import" && <p role="status">جارٍ حفظ نسخة الأمان واستيراد البيانات. أبقِ هذه النافذة مفتوحة.</p>}</div>}
      </Modal>
    </section>
  );
}
