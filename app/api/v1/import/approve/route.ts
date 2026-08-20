import { NextRequest } from "next/server"; import { handle, ok, requireAdmin } from "@/lib/api"; import { approveImport } from "@/lib/import-service";
export async function POST(req:NextRequest){return handle(async()=>{const u=await requireAdmin();const b=await req.json();return ok(await approveImport(u.id,String(b.filename||"import"),Array.isArray(b.rows)?b.rows:[]))})}
