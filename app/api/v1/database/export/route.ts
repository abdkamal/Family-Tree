import { backupDownload, handleDatabase, requireDatabaseAdmin } from "@/lib/database-backup-api";
import { exportDatabase } from "@/lib/database-backup";
import { recordAudit } from "@/lib/audit";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return handleDatabase(async () => {
    const user = await requireDatabaseAdmin(request);
    const backup = await exportDatabase();
    await recordAudit({actorUserId: user.id, action: "تصدير قاعدة البيانات", entityType: "database", summary: "تم تصدير نسخة كاملة من بيانات النظام والصور", metadata: {people: backup.summary.people}});
    return backupDownload(backup.name, backup.bytes);
  });
}
