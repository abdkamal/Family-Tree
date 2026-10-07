import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { APP_VERSION, APP_MODE, BUILD_COMMIT, BUILD_DATE } from "@/lib/version";
import { getDataIntegrityCounts } from "@/lib/data-health-service";

export const dynamic = "force-dynamic";

const VERSION = process.env.APP_VERSION || APP_VERSION;

export async function GET() {
  let db = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch {
    db = false;
  }
  // الحالة عامة (لفحوص الصحة)؛ الإصدار والبناء للمدير المسجَّل فقط حتى لا نكشف بصمة النظام.
  let details = {};
  try {
    const user = await getCurrentUser();
    if (user?.role === "ADMIN") {
      details = { version: VERSION, mode: APP_MODE, commit: BUILD_COMMIT, buildDate: BUILD_DATE };
    }
  } catch {
    // بلا جلسة صالحة: الحالة فقط
  }
  return NextResponse.json(
    { status: db ? "ok" : "degraded", db, ...details, dataIntegrity: getDataIntegrityCounts() },
    { status: db ? 200 : 503 },
  );
}
