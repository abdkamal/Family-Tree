import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { getArchiveImpact } from "@/lib/archive";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    const impact = await getArchiveImpact(id);
    return ok(impact);
  });
}
