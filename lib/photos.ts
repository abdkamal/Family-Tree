import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import sharp from "sharp";
import { AppError } from "./api";
import { ensureStorage, photoFilePath, storageRoot, uploadsDir } from "./storage";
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

function pendingDir() {
  return path.join(storageRoot(), "uploads", "pending");
}

export function pendingPhotoPath(photoId: string, thumb = false): string {
  const name = thumb ? `${photoId}_thumb.webp` : `${photoId}.webp`;
  return path.join(pendingDir(), name);
}

async function assertImage(file: File): Promise<Buffer> {
  if (file.size > MAX_BYTES) {
    throw new AppError(`حجم الصورة يتجاوز ${MAX_MB} ميغابايت`, 413);
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (!detectType(buf)) {
    throw new AppError("نوع الصورة غير مدعوم. المسموح: JPEG, PNG, WebP", 415);
  }
  return buf;
}

/** يكتب النسختين WebP في المسارين المعطيين. */
async function writeWebpPair(buf: Buffer, dest: (thumb: boolean) => string) {
  const image = sharp(buf, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  await image
    .clone()
    .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(dest(false));
  await image
    .clone()
    .resize(256, 256, { fit: "cover" })
    .webp({ quality: 80 })
    .toFile(dest(true));
}

/**
 * يحفظ صورة مرفوعة: يتحقّق من الحجم والنوع الفعلي، ينشئ نسخة رئيسية ومصغّرة
 * بصيغة WebP باسم UUID (لا يُستخدم الاسم الأصلي). يعيد photoId.
 */
export async function saveUpload(file: File): Promise<string> {
  const buf = await assertImage(file);
  await ensureStorage();
  const photoId = randomUUID();
  await writeWebpPair(buf, (thumb) => photoFilePath(photoId, thumb));
  return photoId;
}

/** صورة نموذج عام: تبقى في uploads/pending حتى الاعتماد أو الرفض. */
export async function savePendingUpload(file: File): Promise<string> {
  const buf = await assertImage(file);
  await fs.mkdir(pendingDir(), { recursive: true });
  const photoId = randomUUID();
  await writeWebpPair(buf, (thumb) => pendingPhotoPath(photoId, thumb));
  return photoId;
}

export async function readPendingPhoto(photoId: string): Promise<Buffer | null> {
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return null;
  const resolved = path.resolve(pendingPhotoPath(photoId, false));
  if (!resolved.startsWith(path.resolve(pendingDir()))) return null;
  try {
    return await fs.readFile(resolved);
  } catch {
    return null;
  }
}

/**
 * ينقل الصورة المعلّقة إلى مجلد الصور المعتمدة ويعيد معرّفًا جديدًا.
 * ملف مفقود يعني «الصورة لم تعد متاحة» (null) لا خطأ خادم.
 */
export async function promotePendingPhoto(photoId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) {
    throw new AppError("الصورة المرفقة غير صالحة", 400);
  }
  const source = path.resolve(pendingPhotoPath(photoId, false));
  if (!source.startsWith(path.resolve(pendingDir()))) {
    throw new AppError("الصورة المرفقة غير صالحة", 400);
  }
  await ensureStorage();
  const destId = randomUUID();
  try {
    await fs.copyFile(source, photoFilePath(destId, false));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  await fs.copyFile(pendingPhotoPath(photoId, true), photoFilePath(destId, true)).catch(() => {});
  return destId;
}

export async function deletePendingPhoto(photoId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return;
  await fs.rm(pendingPhotoPath(photoId, false)).catch(() => {});
  await fs.rm(pendingPhotoPath(photoId, true)).catch(() => {});
}

/** يحذف ملفات الانتظار الأقدم من المدة، ويتخطى ما زال مربوطًا بطلب معلّق. */
export async function cleanupOldPendingPhotos(maxAgeMs: number, keepIds?: ReadonlySet<string>) {
  let names: string[] = [];
  try {
    names = await fs.readdir(pendingDir());
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of names) {
    const id = name.replace(/_thumb\.webp$/i, "").replace(/\.webp$/i, "");
    if (keepIds?.has(id)) continue;
    const file = path.join(pendingDir(), name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat && now - stat.mtimeMs > maxAgeMs) await fs.rm(file).catch(() => {});
  }
}

export async function readPhoto(
  photoId: string,
  thumb: boolean,
): Promise<Buffer | null> {
  // حماية من path traversal: نسمح فقط بصيغة UUID
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return null;
  const p = photoFilePath(photoId, thumb);
  const resolved = path.resolve(p);
  if (!resolved.startsWith(path.resolve(uploadsDir()))) return null;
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
