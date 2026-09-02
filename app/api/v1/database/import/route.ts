import { revalidatePath } from "next/cache";
import { AppError, ok } from "@/lib/api";
import { clearSessionCookie, isSecureRequest } from "@/lib/session";
import { handleDatabase, readBackupUpload, requireDatabaseAdmin } from "@/lib/database-backup-api";
import { importDatabase } from "@/lib/database-backup";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handleDatabase(async () => {
    const user = await requireDatabaseAdmin(request);
    const {form, bytes} = await readBackupUpload(request);
    if (form.get("confirmation") !== "REPLACE_DATABASE") throw new AppError("يجب تأكيد استبدال البيانات بعد معاينة النسخة.", 422);
    const hash = form.get("hash");
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new AppError("عاين النسخة أولًا.", 422);
    const result = await importDatabase(bytes, hash, user);
    await clearSessionCookie(isSecureRequest(request));
    revalidatePath("/", "layout");
    return ok(result);
  });
}
