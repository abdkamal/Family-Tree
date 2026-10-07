import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.mustChangePassword) redirect("/settings?tab=password");

  return (
    <main className="flex min-h-screen min-h-[100dvh] items-center justify-center px-4 py-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-4 text-center text-xl font-bold">تغيير كلمة المرور</h1>
        <div className="rounded-2xl border bg-[var(--surface)] p-6 shadow-card">
          <ChangePasswordForm forced={user.mustChangePassword} />
        </div>
      </div>
    </main>
  );
}
