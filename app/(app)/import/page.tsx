import { requirePageUser } from "@/lib/page-auth";
import { ImportClient } from "@/components/admin/ImportClient";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  await requirePageUser({ admin: true });
  return <ImportClient />;
}
