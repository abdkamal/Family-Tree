// تجهيز الصورة في المتصفح قبل الرفع: صور الجوال الكبيرة (12MP+) تتجاوز حد الخادم
// وتُهدر بيانات الجوال. نصغّرها إلى 2048px كحد أقصى عند الحاجة فقط.

const MAX_SIDE = 2048;
const REENCODE_ABOVE_BYTES = 2 * 1024 * 1024;
const MAX_INPUT_BYTES = 40 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

export class ImagePrepError extends Error {}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
}

export async function prepareImageForUpload(file: File, maxUploadBytes: number): Promise<File> {
  if (file.size > MAX_INPUT_BYTES) {
    throw new ImagePrepError("الصورة كبيرة جدًا. اختر صورة أصغر.");
  }
  const isHeic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  const allowedType = ALLOWED.includes(file.type);

  // صورة صغيرة ومدعومة: نرفعها كما هي دون إعادة ترميز (تحفظ الشفافية والجودة)
  if (allowedType && file.size <= REENCODE_ABOVE_BYTES && file.size <= maxUploadBytes) return file;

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

    const base = file.name.replace(/\.[^.]+$/, "");
    const limit = Math.floor(maxUploadBytes / 1048576);
    // PNG/WebP قد تحوي شفافية: نبقيها PNG (الخادم يحوّل إلى WebP) إن دخلت الحد، فلا تتحول الخلفية سوداء
    if (file.type === "image/png" || file.type === "image/webp") {
      const png = await toBlob(canvas, "image/png");
      if (png && png.size <= maxUploadBytes) return new File([png], `${base}.png`, { type: "image/png" });
    }
    // JPEG: لا ألفا، لكن نملأ خلفية بيضاء أولًا كي لا تصير الشفافية المتبقية سوداء
    const flat = document.createElement("canvas");
    flat.width = canvas.width;
    flat.height = canvas.height;
    const fctx = flat.getContext("2d");
    if (!fctx) throw new ImagePrepError("تعذّر معالجة الصورة على هذا الجهاز.");
    fctx.fillStyle = "#ffffff";
    fctx.fillRect(0, 0, flat.width, flat.height);
    fctx.drawImage(canvas, 0, 0);
    const jpg = await toBlob(flat, "image/jpeg", 0.85);
    if (!jpg) throw new ImagePrepError("تعذّر ضغط الصورة. اختر صورة أصغر.");
    if (jpg.size > maxUploadBytes) {
      throw new ImagePrepError(`حجم الصورة بعد الضغط يتجاوز ${limit} ميغابايت.`);
    }
    return new File([jpg], `${base}.jpg`, { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
