import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { UserProvider } from "@/components/UserProvider";
import { AppHeader } from "@/components/AppHeader";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");

  const settings = await getSettings();

  return (
    <UserProvider
      user={{ id: user.id, username: user.username, role: user.role }}
    >
      <div className="flex h-screen flex-col">
        <AppHeader title={settings.title} familyName={settings.familyName} />
        <main className="relative flex-1 overflow-hidden">{children}</main>
      </div>
    </UserProvider>
  );
}
