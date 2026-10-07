import { backupDownload, handleDatabase, requireDatabaseAdmin } from "@/lib/database-backup-api";
import { readDatabaseBackup } from "@/lib/database-backup";
import { recordAudit } from "@/lib/audit";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: {params: Promise<{name: string}>}) {
  return handleDatabase(async () => {
    const user = await requireDatabaseAdmin();
    const {name} = await context.params;
    const bytes = await readDatabaseBackup(name);
    await recordAudit({ actorUserId: user.id, action: "تنزيل نسخة احتياطية", entityType: "database", entityLabel: name, summary: "تم تنزيل نسخة احتياطية من قاعدة البيانات" });
    return backupDownload(name, bytes);
  });
}
