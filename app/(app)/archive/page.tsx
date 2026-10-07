import { requirePageUser } from "@/lib/page-auth";
import { ArchiveClient } from "@/components/admin/ArchiveClient";

export const dynamic = "force-dynamic";

export default async function ArchivePage() {
  await requirePageUser({ admin: true });
  return <ArchiveClient />;
}
