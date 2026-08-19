import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { detachBranch } from "@/lib/relations";

type Params = { params: Promise<{ id: string }> };

// فك الشخص ليصبح جذر فرع مستقل (بلا أب شجري) دون حذف ذريته.
export async function POST(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    await detachBranch(id);
    return ok({ id, detached: true });
  });
}
