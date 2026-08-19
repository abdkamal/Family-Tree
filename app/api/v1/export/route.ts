import { NextRequest, NextResponse } from "next/server";
import { handle, requireAdmin, fail } from "@/lib/api";
import { exportRequestSchema } from "@/lib/validation";
import { EXPORT_COLUMN_KEYS } from "@/lib/export-columns";
import { collectMatching, generateXlsx, generateCsv } from "@/lib/export";

export const dynamic = "force-dynamic";

// التصدير للمدير فقط (يمنع تسريب الهوية/الهاتف — أمان على الخادم لا على الواجهة).
export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const body = await req.json();
    const { format, columns, filters } = exportRequestSchema.parse(body);

    // نقبل فقط الأعمدة المعروفة، مع الحفاظ على ترتيب الطلب
    const cols = columns.filter((c) => EXPORT_COLUMN_KEYS.includes(c));
    if (cols.length === 0) return fail("لم يتم اختيار أي عمود صالح", 400);

    const rows = await collectMatching(filters);

    const dateStr = new Date().toISOString().slice(0, 10);
    if (format === "csv") {
      const buf = generateCsv(rows, cols);
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="family-tree-export-${dateStr}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const buf = await generateXlsx(rows, cols, filters);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="family-tree-export-${dateStr}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
