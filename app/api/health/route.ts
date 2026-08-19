import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

const VERSION = APP_VERSION;

export async function GET() {
  let db = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch {
    db = false;
  }
  return NextResponse.json(
    { status: db ? "ok" : "degraded", version: VERSION, db },
    { status: db ? 200 : 503 },
  );
}
