import { NextRequest } from "next/server";
import { assertBodySize, handle, ok } from "@/lib/api";
import { formClientIp, submitNewMember } from "@/lib/public-form";

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertBodySize(req, 64 * 1024);
    const body = await req.json().catch(() => null);
    const result = await submitNewMember(body, formClientIp(req.headers));
    return ok(result, { status: 201 });
  });
}
