import { NextResponse } from "next/server";
import { AppError, handle, requireAdmin } from "./api";
import { DatabaseBackupError, MAX_BACKUP_BYTES } from "./database-backup-format";

export async function requireDatabaseAdmin(request?: Request) {
  const user = await requireAdmin();
  if (user.username !== "admin") throw new AppError("تصدير قاعدة البيانات واستيرادها متاحان لحساب admin فقط.", 403);
  if (user.mustChangePassword) throw new AppError("غيّر كلمة المرور الأولية قبل إدارة النسخ الاحتياطية.", 403);
  // A custom header makes browser cross-origin uploads require a CORS preflight, which is not enabled.
  if (request && (request.headers.get("x-familytree-backup") !== "1" || request.headers.get("sec-fetch-site") === "cross-site")) throw new AppError("طلب غير صالح. أعد المحاولة من الإعدادات.", 403);
  return user;
}
export function handleDatabase(fn: () => Promise<NextResponse>) {
  return handle(async () => {
    try { return await fn(); }
    catch (error) { if (error instanceof DatabaseBackupError) throw new AppError(error.message, error.status); throw error; }
  });
}
export async function readBackupUpload(request: Request) {
  const length = Number(request.headers.get("content-length"));
  if (length > MAX_BACKUP_BYTES + 64 * 1024) throw new AppError("الحد الأقصى للملف 100 ميغابايت.", 413);
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".ftbackup")) throw new AppError("اختر ملف نسخة احتياطية بامتداد .ftbackup.", 422);
  if (!file.size || file.size > MAX_BACKUP_BYTES) throw new AppError("حجم الملف غير صالح؛ الحد الأقصى 100 ميغابايت.", 413);
  return {form, bytes: Buffer.from(await file.arrayBuffer())};
}
export function backupDownload(name: string, bytes: Buffer) {
  return new NextResponse(new Uint8Array(bytes), {headers: {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
  }});
}
