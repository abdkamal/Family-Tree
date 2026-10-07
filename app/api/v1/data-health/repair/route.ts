import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { applyHealthRepair } from "@/lib/data-health-service";

export const dynamic = "force-dynamic";
const bodySchema = z.object({
  code: z.enum(["UNREACHABLE_BRANCH", "ROOT_INVALID"]),
  personId: z.string().uuid().optional(),
  all: z.boolean().optional(),
  fingerprint: z.string().min(32).max(128),
});

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireAdmin();
    const body = bodySchema.parse(await req.json());
    const { fingerprint, ...scope } = body;
    return ok(await applyHealthRepair(scope, fingerprint, user.id));
  });
}
