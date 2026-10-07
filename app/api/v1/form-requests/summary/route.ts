import { handle, ok, requireAdmin } from "@/lib/api";
import { formAdminSummary } from "@/lib/public-form";

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    return ok(await formAdminSummary());
  });
}
