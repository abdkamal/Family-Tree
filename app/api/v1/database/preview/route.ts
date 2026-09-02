import { ok } from "@/lib/api";
import { handleDatabase, readBackupUpload, requireDatabaseAdmin } from "@/lib/database-backup-api";
import { backupHash, decodeSnapshot, snapshotSummary } from "@/lib/database-backup-format";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handleDatabase(async () => {
    await requireDatabaseAdmin(request);
    const {bytes} = await readBackupUpload(request);
    return ok({...snapshotSummary(decodeSnapshot(bytes)), hash: backupHash(bytes)}, {headers: {"Cache-Control": "no-store"}});
  });
}
