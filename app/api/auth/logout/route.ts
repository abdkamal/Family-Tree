import { handle, ok } from "@/lib/api";
import { destroySession } from "@/lib/auth";
import { readSessionToken, clearSessionCookie } from "@/lib/session";

export async function POST() {
  return handle(async () => {
    const token = await readSessionToken();
    await destroySession(token);
    await clearSessionCookie();
    return ok({ ok: true });
  });
}
