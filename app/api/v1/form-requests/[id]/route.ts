import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { getEditRequestDetail } from "@/lib/public-form";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    return ok(await getEditRequestDetail(id));
  });
}
