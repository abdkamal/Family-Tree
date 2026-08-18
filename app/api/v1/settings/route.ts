import { NextRequest } from "next/server";
import { handle, ok, requireAdmin, requireUser } from "@/lib/api";
import { getSettings, updateSettings } from "@/lib/settings";
import { settingsUpdateSchema } from "@/lib/validation";

export async function GET() {
  return handle(async () => {
    await requireUser();
    const s = await getSettings();
    return ok({
      title: s.title,
      timezone: s.timezone,
      rootPersonId: s.rootPersonId,
    });
  });
}

export async function PATCH(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const body = await req.json();
    const data = settingsUpdateSchema.parse(body);
    const s = await updateSettings(data);
    return ok({
      title: s.title,
      timezone: s.timezone,
      rootPersonId: s.rootPersonId,
    });
  });
}
