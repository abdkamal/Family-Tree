import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { UsersClient } from "@/components/admin/UsersClient";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/");
  return <UsersClient />;
}
