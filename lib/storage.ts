import path from "path";
import { promises as fs } from "fs";

/** الجذر الدائم للتخزين. داخل الحاوية = /app/storage (volume مثبّت). */
export const STORAGE_ROOT =
  process.env.STORAGE_DIR || path.join(process.cwd(), "storage");

export const UPLOADS_DIR = path.join(STORAGE_ROOT, "uploads");

export async function ensureStorage() {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

export function photoFilePath(photoId: string, thumb = false): string {
  const name = thumb ? `${photoId}_thumb.webp` : `${photoId}.webp`;
  return path.join(UPLOADS_DIR, name);
}
