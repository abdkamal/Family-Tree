import { handle, ok } from "@/lib/api";
import { destroySession } from "@/lib/auth";
import { getCurrentUser, readSessionToken, clearSessionCookie } from "@/lib/session";
import { recordAudit } from "@/lib/audit";

export async function POST() {
  return handle(async () => {
    const user = await getCurrentUser();
    const token = await readSessionToken();
    await destroySession(token);
    await clearSessionCookie();
    if (user) {
      await recordAudit({ actorUserId: user.id, action: "تسجيل خروج", entityType: "user", entityId: user.id, entityLabel: user.username, summary: "تسجيل خروج" });
    }
    return ok({ ok: true });
  });
}
