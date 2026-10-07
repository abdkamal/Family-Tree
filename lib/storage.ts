import path from "path";
import { promises as fs } from "fs";

/**
 * الجذر الدائم للتخزين. يُقرأ عند كل استدعاء حتى تستطيع الاختبارات توجيه
 * STORAGE_DIR إلى مجلد مؤقت بعد تحميل الوحدة. داخل الحاوية = /app/storage.
 */
export function storageRoot(): string {
  return process.env.STORAGE_DIR || path.join(process.cwd(), "storage");
}

export function uploadsDir(): string {
  return path.join(storageRoot(), "uploads");
}

export async function ensureStorage() {
  await fs.mkdir(uploadsDir(), { recursive: true });
}

export function photoFilePath(photoId: string, thumb = false): string {
  const name = thumb ? `${photoId}_thumb.webp` : `${photoId}.webp`;
  return path.join(uploadsDir(), name);
}
