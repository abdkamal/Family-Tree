import { NextRequest } from "next/server"; import { handle, ok, requireAdmin } from "@/lib/api"; import { parseImport } from "@/lib/import-service";
export async function POST(req:NextRequest){return handle(async()=>{await requireAdmin();const f=(await req.formData()).get("file");if(!(f instanceof File))throw new Error("اختر ملف XLSX أو CSV");return ok(await parseImport(f))})}
