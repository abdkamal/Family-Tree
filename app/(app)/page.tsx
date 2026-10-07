import { requirePageUser } from "@/lib/page-auth";
import { TreeClient } from "@/components/tree/TreeClient";

export const dynamic = "force-dynamic";

export default async function TreePage() {
  await requirePageUser();
  return <TreeClient />;
}
