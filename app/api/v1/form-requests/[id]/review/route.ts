import { NextRequest } from "next/server";
import { assertBodySize, handle, ok, requireAdmin } from "@/lib/api";
import { reviewEditRequest } from "@/lib/public-form";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireAdmin();
    assertBodySize(req, 64 * 1024);
    const { id } = await params;
    const body = await req.json();
    return ok(await reviewEditRequest(id, user.id, body));
  });
}
