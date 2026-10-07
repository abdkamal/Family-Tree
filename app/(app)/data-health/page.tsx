import { requirePageUser } from "@/lib/page-auth";
import { DataHealthClient } from "@/components/admin/DataHealthClient";

export const dynamic = "force-dynamic";

export default async function DataHealthPage() {
  await requirePageUser({ admin: true });
  return <DataHealthClient />;
}
