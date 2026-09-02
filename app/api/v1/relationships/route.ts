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
  type SpouseMotherAssignment,
} from "@/lib/relations";
import { recordAudit } from "@/lib/audit";
import { spouseMotherMessage } from "@/lib/spouse-mother-message";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireAdmin();
    const body = await req.json();
    const d = relationshipActionSchema.parse(body);

    let createdId: string | null = null;
    let motherAssignment: SpouseMotherAssignment | undefined;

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
        const r = await addSpouse(d.personId, d.relatedId!);
        motherAssignment = r.motherAssignment;
      } else {
        const r = await createSpouseOf(d.personId, d.person!);
        createdId = r.id;
        motherAssignment = r.motherAssignment;
      }
    } else if (d.action === "add-sibling") {
      if (d.mode === "existing") {
        await addSibling(d.personId, d.relatedId!);
      } else {
        const r = await createSiblingOf(d.personId, d.person!);
        createdId = r.id;
      }
    }

    const message = motherAssignment ? spouseMotherMessage(motherAssignment) : "تمت الإضافة";
    await recordAudit({
      actorUserId: user.id, action: "تعديل علاقة", entityType: "relationship",
      entityId: createdId ?? d.personId,
      entityLabel: motherAssignment?.motherName && motherAssignment.fatherName
        ? `${motherAssignment.fatherName} / ${motherAssignment.motherName}` : undefined,
      summary: motherAssignment ? message : `تم تنفيذ علاقة: ${d.action}`,
      ...(motherAssignment ? { metadata: {
        motherAssignment,
        changes: motherAssignment.linkedChildren.map(child => ({
          field: `الأم — ${child.name}`, from: "أم غير مسجلة", to: motherAssignment.motherName ?? "الأم المرتبطة",
        })),
      } } : {}),
    });
    return ok({ ok: true, id: createdId, message, motherAssignment }, { status: 201 });
  });
}
