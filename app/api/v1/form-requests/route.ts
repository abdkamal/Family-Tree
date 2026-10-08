import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { listEditRequests, referenceOf } from "@/lib/public-form";
import type { Prisma } from "@prisma/client";

function newMemberListName(payload: Prisma.JsonValue) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return "تسجيل فرد جديد";
  const member = (payload as { newMember?: { firstName?: string } }).newMember;
  const name = member?.firstName?.trim();
  return name ? `تسجيل فرد جديد: ${name}` : "تسجيل فرد جديد";
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const { searchParams } = new URL(req.url);
    const rows = await listEditRequests({
      status: searchParams.get("status") ?? undefined,
      q: searchParams.get("q") ?? undefined,
    });
    return ok({
      requests: rows.map((row) => {
        const memberName = row.kind === "NEW_MEMBER" ? newMemberListName(row.payload) : null;
        return {
          id: row.id,
          reference: referenceOf(row.id),
          status: row.status,
          submittedAt: row.submittedAt.toISOString(),
          kind: row.kind,
          personId: row.kind === "NEW_MEMBER" ? `new:${row.id}` : (row.person?.id ?? row.id),
          fullName: memberName ?? row.person?.fullName ?? "شخص محذوف",
        };
      }),
    });
  });
}
