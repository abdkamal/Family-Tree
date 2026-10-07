import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { getDataHealthCache, presentIssues, scanAndCache } from "@/lib/data-health-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const cache = getDataHealthCache();
    const counts = {
      errors: cache?.report.errors ?? 0,
      warnings: cache?.report.warnings ?? 0,
      info: cache?.report.info ?? 0,
      checkedAt: cache?.checkedAt ?? null,
    };
    if (new URL(req.url).searchParams.get("counts") === "1") return ok(counts);
    return ok({ ...counts, issues: cache ? presentIssues(cache) : [] });
  });
}

export async function POST() {
  return handle(async () => {
    await requireAdmin();
    const cache = await scanAndCache();
    return ok({
      errors: cache.report.errors,
      warnings: cache.report.warnings,
      info: cache.report.info,
      checkedAt: cache.checkedAt,
      issues: presentIssues(cache),
    });
  });
}
