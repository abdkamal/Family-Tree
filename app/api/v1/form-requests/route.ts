import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { listEditRequests, referenceOf } from "@/lib/public-form";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const { searchParams } = new URL(req.url);
    const rows = await listEditRequests({
      status: searchParams.get("status") ?? undefined,
      q: searchParams.get("q") ?? undefined,
    });
    return ok({
      requests: rows.map((row) => ({
        id: row.id,
        reference: referenceOf(row.id),
        status: row.status,
        submittedAt: row.submittedAt.toISOString(),
        personId: row.person.id,
        fullName: row.person.fullName,
      })),
    });
  });
}
