import { requirePageUser } from "@/lib/page-auth";
import { DataGridClient } from "@/components/admin/DataGridClient";

export const dynamic = "force-dynamic";

export default async function DataPage() {
  await requirePageUser({ admin: true });
  return <DataGridClient />;
}
