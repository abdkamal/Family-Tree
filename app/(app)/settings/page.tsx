import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { SettingsClient } from "@/components/admin/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <SettingsClient
      isAdmin={user.role === "ADMIN"}
      canResetOtherPasswords={user.username === "admin"}
      canManageRoles={user.username === "admin"}
      canViewAudit={user.username === "admin"}
      canManageDatabase={user.username === "admin" && user.role === "ADMIN"}
    />
  );
}
