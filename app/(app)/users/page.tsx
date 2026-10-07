import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/page-auth";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  await requirePageUser();
  redirect("/settings?tab=users");
}
