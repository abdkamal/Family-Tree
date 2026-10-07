import { NextRequest } from "next/server";
import { z } from "zod";
import { assertBodySize, handle, ok, requireAdmin } from "@/lib/api";
import { approveImport } from "@/lib/import-service";
import { recordAudit } from "@/lib/audit";

const approvalSchema = z.object({
  rowNumber: z.number().int().min(1).max(100_000).optional(),
  // 4000 = أطول حقل مسموح (الملاحظات في lib/validation.ts)؛ أقل منه يرفض اعتمادًا نجحت معاينته
  row: z.record(z.string().max(4000)),
  existingId: z.string().uuid().optional(),
  approvedFields: z.record(z.boolean()).optional(),
  skip: z.boolean().optional(),
  // "row:<رقم الصف>" أو "person:<uuid>"
  fatherRef: z
    .string()
    .regex(/^(row:\d{1,6}|person:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i, "مرجع الأب غير صالح")
    .nullable()
    .optional(),
});
const schema = z.object({
  filename: z.string().max(200).optional(),
  rows: z.array(approvalSchema).max(5000),
});

export async function POST(req: NextRequest) {
  return handle(async () => {
    const u = await requireAdmin();
    assertBodySize(req, 8 * 1024 * 1024);
    const b = schema.parse(await req.json());
    const filename = b.filename || "import";
    const result = await approveImport(u.id, filename, b.rows);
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
