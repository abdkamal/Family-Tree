import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireUser } from "@/lib/api";
import { searchPeople } from "@/lib/search";

export const dynamic = "force-dynamic";

const genderSchema = z.enum(["MALE", "FEMALE"]);

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser();
    const params = new URL(req.url).searchParams;
    const q = params.get("q") || "";
    // الفلترة بالجنس داخل الاستعلام قبل حد النتائج (لا بعده في المتصفح)
    const rawGender = params.get("gender");
    const gender = rawGender ? genderSchema.parse(rawGender) : undefined;
    const results = await searchPeople(q, user.role, 20, gender);
    return ok({ results });
  });
}
