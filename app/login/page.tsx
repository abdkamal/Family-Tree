import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LoginForm } from "@/components/LoginForm";
import { TreePine } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");
  const settings = await getSettings().catch(() => null);
  const title = settings?.title || "شجرة العائلة";

  return (
    <main className="flex min-h-screen min-h-[100dvh] items-center justify-center px-4 py-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white">
            <TreePine className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            سجّل الدخول للمتابعة
          </p>
        </div>
        <div className="rounded-2xl border bg-[var(--surface)] p-6 shadow-card">
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
