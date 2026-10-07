// تجهيز الصورة في المتصفح قبل الرفع: صور الجوال الكبيرة (12MP+) تتجاوز حد الخادم
// وتُهدر بيانات الجوال. نصغّرها إلى 2048px كحد أقصى (JPEG 0.85) عند الحاجة فقط.

const MAX_SIDE = 2048;
const REENCODE_ABOVE_BYTES = 2 * 1024 * 1024;
const MAX_INPUT_BYTES = 40 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

export class ImagePrepError extends Error {}

export async function prepareImageForUpload(file: File, maxUploadBytes: number): Promise<File> {
  if (file.size > MAX_INPUT_BYTES) {
    throw new ImagePrepError("الصورة كبيرة جدًا. اختر صورة أصغر.");
  }
  const isHeic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  const allowedType = ALLOWED.includes(file.type);

  // صورة صغيرة ومدعومة: نرفعها كما هي دون إعادة ترميز (تحفظ الشفافية والجودة)
  if (allowedType && file.size <= REENCODE_ABOVE_BYTES) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImagePrepError(
      isHeic
        ? "صيغة HEIC غير مدعومة في هذا المتصفح. التقط الصورة بصيغة JPEG أو اختر صورة أخرى."
        : "تعذّر قراءة الصورة. اختر ملف JPEG أو PNG أو WebP صالحًا.",
    );
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (allowedType && scale === 1 && file.size <= maxUploadBytes) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImagePrepError("تعذّر معالجة الصورة على هذا الجهاز.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob) throw new ImagePrepError("تعذّر ضغط الصورة. اختر صورة أصغر.");
    if (blob.size > maxUploadBytes) {
      throw new ImagePrepError(`حجم الصورة بعد الضغط يتجاوز ${Math.floor(maxUploadBytes / 1048576)} ميغابايت.`);
    }
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
