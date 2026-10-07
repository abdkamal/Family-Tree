import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import sharp from "sharp";
import { AppError } from "./api";
import { ensureStorage, photoFilePath, UPLOADS_DIR } from "./storage";
import path from "path";

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 5);
const MAX_BYTES = MAX_MB * 1024 * 1024;
/** حد جسم الطلب (الصورة + هامش multipart). */
export const MAX_UPLOAD_REQUEST_BYTES = MAX_BYTES + 512 * 1024;
const MAX_INPUT_PIXELS = 40e6;

// توقيعات الملفات المسموحة (magic bytes)
function detectType(buf: Buffer): "jpeg" | "png" | "webp" | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  )
    return "png";
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  )
    return "webp";
  return null;
}

/**
 * يحفظ صورة مرفوعة: يتحقّق من الحجم والنوع الفعلي، ينشئ نسخة رئيسية ومصغّرة
 * بصيغة WebP باسم UUID (لا يُستخدم الاسم الأصلي). يعيد photoId.
 */
export async function saveUpload(file: File): Promise<string> {
  if (file.size > MAX_BYTES) {
    throw new AppError(`حجم الصورة يتجاوز ${MAX_MB} ميغابايت`, 413);
  }
  const arrayBuf = await file.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  const kind = detectType(buf);
  if (!kind) {
    throw new AppError("نوع الصورة غير مدعوم. المسموح: JPEG, PNG, WebP", 415);
  }

  await ensureStorage();
  const photoId = randomUUID();

  // سقف البكسلات يمنع قنابل فك الضغط (صورة صغيرة الحجم هائلة الأبعاد)
  const image = sharp(buf, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  await image
    .clone()
    .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(photoFilePath(photoId, false));
  await image
    .clone()
    .resize(256, 256, { fit: "cover" })
    .webp({ quality: 80 })
    .toFile(photoFilePath(photoId, true));

  return photoId;
}

export async function readPhoto(
  photoId: string,
  thumb: boolean,
): Promise<Buffer | null> {
  // حماية من path traversal: نسمح فقط بصيغة UUID
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return null;
  const p = photoFilePath(photoId, thumb);
  const resolved = path.resolve(p);
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR))) return null;
  try {
    return await fs.readFile(resolved);
  } catch {
    // إن لم توجد المصغّرة، جرّب الأصلية
    if (thumb) return readPhoto(photoId, false);
    return null;
  }
}

export async function deletePhoto(photoId: string) {
  await fs.rm(photoFilePath(photoId, false)).catch(() => {});
  await fs.rm(photoFilePath(photoId, true)).catch(() => {});
}
