import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { restorePerson } from "@/lib/archive";

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    await restorePerson(id);
    return ok({ id, restored: true });
  });
}
