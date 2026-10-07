import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { previewHealthRepair } from "@/lib/data-health-service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.enum(["UNREACHABLE_BRANCH", "ROOT_INVALID"]),
  personId: z.string().uuid().optional(),
  all: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const body = bodySchema.parse(await req.json());
    return ok(await previewHealthRepair(body));
  });
}
