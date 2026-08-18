import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { ArchiveClient } from "@/components/admin/ArchiveClient";

export const dynamic = "force-dynamic";

export default async function ArchivePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/");
  return <ArchiveClient />;
}
