import { backupDownload, handleDatabase, requireDatabaseAdmin } from "@/lib/database-backup-api";
import { readDatabaseBackup } from "@/lib/database-backup";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: {params: Promise<{name: string}>}) {
  return handleDatabase(async () => {
    await requireDatabaseAdmin();
    const {name} = await context.params;
    return backupDownload(name, await readDatabaseBackup(name));
  });
}
