import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { approveImport } from "@/lib/import-service";
import { recordAudit } from "@/lib/audit";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const u = await requireAdmin();
    const b = await req.json();
    const filename = String(b.filename || "import");
    const result = await approveImport(u.id, filename, Array.isArray(b.rows) ? b.rows : []);
    await recordAudit({
      actorUserId: u.id,
      action: "اعتماد استيراد",
      entityType: "import",
      entityLabel: filename,
      summary: `تم اعتماد استيراد: ${result.created} جديد، ${result.updated} محدّث، ${result.linked} ربط أب، ${result.conflicts} مرفوض`,
    });
    return ok(result);
  });
}
