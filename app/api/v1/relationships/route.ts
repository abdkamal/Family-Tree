import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { relationshipActionSchema } from "@/lib/validation";
import {
  addParent,
  addExistingChild,
  addSpouse,
  addSibling,
  createChildOf,
  createParentOf,
  createSpouseOf,
  createSiblingOf,
} from "@/lib/relations";
import { recordAudit } from "@/lib/audit";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireAdmin();
    const body = await req.json();
    const d = relationshipActionSchema.parse(body);

    let createdId: string | null = null;

    if (d.action === "add-child") {
      if (d.mode === "existing") {
        await addExistingChild(d.personId, d.relatedId!, {
          setAsTreeParent: d.setAsTreeParent,
        });
      } else {
        const r = await createChildOf(d.personId, d.person!);
        createdId = r.id;
      }
    } else if (d.action === "add-parent") {
      if (d.mode === "existing") {
        await addParent(d.personId, d.relatedId!, {
          setAsTreeParent: d.setAsTreeParent,
          replace: d.replace,
        });
      } else {
        const r = await createParentOf(d.personId, d.person!, {
          replace: d.replace,
        });
        createdId = r.id;
      }
    } else if (d.action === "add-spouse") {
      if (d.mode === "existing") {
        await addSpouse(d.personId, d.relatedId!);
      } else {
        const r = await createSpouseOf(d.personId, d.person!);
        createdId = r.id;
      }
    } else if (d.action === "add-sibling") {
      if (d.mode === "existing") {
        await addSibling(d.personId, d.relatedId!);
      } else {
        const r = await createSiblingOf(d.personId, d.person!);
        createdId = r.id;
      }
    }

    await recordAudit({ actorUserId: user.id, action: "تعديل علاقة", entityType: "relationship", entityId: createdId ?? d.personId, summary: `تم تنفيذ علاقة: ${d.action}` });
    return ok({ ok: true, id: createdId }, { status: 201 });
  });
}
