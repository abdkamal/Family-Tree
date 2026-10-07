import { NextRequest } from "next/server";
import { handle, ok, AppError, fail } from "@/lib/api";
import { loadFormView, personIdFromFormToken } from "@/lib/public-form";
import { readFormToken } from "@/lib/form-cookie";

export async function GET(req: NextRequest) {
  return handle(async () => {
    try {
      const session = await personIdFromFormToken(readFormToken(req));
      return ok(await loadFormView(session.personId));
    } catch (error) {
      if (error instanceof AppError && error.status === 403) return fail(error.message, 403);
      throw error;
    }
  });
}
