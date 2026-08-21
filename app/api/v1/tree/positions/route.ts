import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { prisma } from "@/lib/db";
const schema=z.object({clear:z.literal(true)});
export async function PATCH(req:NextRequest){return handle(async()=>{await requireAdmin();schema.parse(await req.json());await prisma.person.updateMany({data:{posX:null,posY:null}});return ok({cleared:true})})}
