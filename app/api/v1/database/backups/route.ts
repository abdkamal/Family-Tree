import { ok } from "@/lib/api";
import { handleDatabase, requireDatabaseAdmin } from "@/lib/database-backup-api";
import { listDatabaseBackups } from "@/lib/database-backup";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  return handleDatabase(async () => {
    await requireDatabaseAdmin();
    return ok(await listDatabaseBackups(), {headers: {"Cache-Control": "no-store, private"}});
  });
}
