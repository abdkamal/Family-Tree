import { handle, ok, requireAdmin } from "@/lib/api";
import { listArchived } from "@/lib/archive";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    const people = await listArchived();
    return ok({ people });
  });
}
