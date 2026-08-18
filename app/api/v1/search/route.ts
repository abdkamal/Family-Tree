import { NextRequest } from "next/server";
import { handle, ok, requireUser } from "@/lib/api";
import { searchPeople } from "@/lib/search";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser();
    const q = new URL(req.url).searchParams.get("q") || "";
    const results = await searchPeople(q, user.role);
    return ok({ results });
  });
}
