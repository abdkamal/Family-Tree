import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { seedUnreachableFixture } from "@/lib/data-health-service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ stamp: z.string().regex(/^[0-9a-z]{4,24}$/i) });

/** مسار اختبار المتصفح فقط. يبقى 404 ما لم يُضبط E2E_HEALTH_FIXTURE=1 على الخادم. */
export async function POST(req: NextRequest) {
  if (process.env.E2E_HEALTH_FIXTURE !== "1") {
    return new Response(null, { status: 404 });
  }
  return handle(async () => {
    await requireAdmin();
    const body = bodySchema.parse(await req.json());
    return ok(await seedUnreachableFixture(body.stamp));
  });
}
