import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { prisma } from "@/lib/db";

const positionSchema = z.object({
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
});

/** يحفظ موضع الرسم فقط؛ لا يمس روابط النسب أو treeParentId. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    const { x, y } = positionSchema.parse(await req.json());
    await prisma.person.update({ where: { id }, data: { posX: x, posY: y } });
    return ok({ x, y });
  });
}
