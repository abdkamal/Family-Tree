import { NextRequest } from "next/server";
import { AppError, assertBodySize, handle, ok, requireAdmin } from "@/lib/api";
import { MAX_IMPORT_BYTES, parseImport } from "@/lib/import-service";

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    assertBodySize(req, MAX_IMPORT_BYTES + 256 * 1024);
    const f = (await req.formData()).get("file");
    if (!(f instanceof File)) throw new AppError("اختر ملف XLSX أو CSV", 422);
    return ok(await parseImport(f));
  });
}
