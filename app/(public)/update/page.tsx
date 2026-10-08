import { TreePine } from "lucide-react";
import { FamilyUpdateClient } from "@/components/public/FamilyUpdateClient";
import { effectiveFamilyName, getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "تحديث بيانات العائلة",
  robots: { index: false, follow: false },
};

export default async function PublicUpdatePage() {
  const settings = await getSettings();
  const title = settings.title || "شجرة العائلة";
  if (!settings.publicFormEnabled) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white">
          <TreePine className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold">{settings.familyName ? `${title} ${settings.familyName}` : title}</h1>
        <p className="mt-3 text-base">التحديثات مغلقة حاليًا</p>
        {settings.publicFormMessage && (
          <p className="mt-2 text-sm text-[var(--text-muted)]">{settings.publicFormMessage}</p>
        )}
      </main>
    );
  }
  return (
    <FamilyUpdateClient
      title={title}
      familyName={await effectiveFamilyName(settings.familyName)}
      message={settings.publicFormMessage}
      maxUploadMb={Number(process.env.MAX_UPLOAD_MB || 5)}
    />
  );
}
