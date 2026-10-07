import { NextRequest } from "next/server";
import { handle, ok, requireAdmin, requireUser } from "@/lib/api";
import { getSettings, updateSettings } from "@/lib/settings";
import { settingsUpdateSchema } from "@/lib/validation";
import { resolveCardColors, type CardColorConfig } from "@/lib/card-colors";
import { APP_VERSION } from "@/lib/version";
import { recordAudit } from "@/lib/audit";

function serialize(s: {
  title: string;
  timezone: string;
  rootPersonId: string | null;
  familyName: string | null;
  baseCountry: string;
  cardColors: unknown;
  publicFormEnabled: boolean;
  publicFormMessage: string | null;
}) {
  return {
    title: s.title,
    timezone: s.timezone,
    rootPersonId: s.rootPersonId,
    familyName: s.familyName,
    baseCountry: s.baseCountry,
    cardColors: resolveCardColors(
      (s.cardColors as Partial<CardColorConfig> | null) ?? null,
    ),
    version: APP_VERSION,
    publicFormEnabled: s.publicFormEnabled,
    publicFormMessage: s.publicFormMessage,
    // حد رفع الصورة بالميغابايت (MAX_UPLOAD_MB) ليضغط المتصفح وفقه لا وفق رقم ثابت
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 5),
  };
}

export async function GET() {
  return handle(async () => {
    await requireUser();
    const s = await getSettings();
    return ok(serialize(s));
  });
}

export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const user = await requireAdmin();
    const body = await req.json();
    const data = settingsUpdateSchema.parse(body);
    const s = await updateSettings(data);
    const opened = typeof data.publicFormEnabled === "boolean";
    await recordAudit({
      actorUserId: user.id,
      action: opened ? (data.publicFormEnabled ? "فتح نموذج العائلة" : "إغلاق نموذج العائلة") : "تعديل الإعدادات",
      entityType: "settings",
      entityId: "1",
      summary: opened
        ? (data.publicFormEnabled ? "فُتح نموذج تحديث بيانات العائلة" : "أُغلق نموذج تحديث بيانات العائلة")
        : "تم تعديل إعدادات النظام",
    });
    return ok(serialize(s));
  });
}
