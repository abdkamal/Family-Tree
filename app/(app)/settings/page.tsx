import { requirePageUser } from "@/lib/page-auth";
import { SettingsClient } from "@/components/admin/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser();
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
