import { FormRequestsClient } from "@/components/admin/FormRequestsClient";
import { requirePageUser } from "@/lib/page-auth";

export const dynamic = "force-dynamic";

export default async function FormRequestsPage() {
  await requirePageUser({ admin: true });
  return <FormRequestsClient />;
}
