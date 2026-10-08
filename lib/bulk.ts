import { prisma } from "./db";
import { AppError } from "./api";
import { createPerson } from "./people";
import { recomputeKunyaFor } from "./kunya-service";
import { normalizeNationalId } from "./arabic";
import { parentRoleFromGender } from "./labels";
import { attachUnderTreeParent } from "./tree-attach";
import type { PersonInput } from "./validation";
import { autoMarkMarried } from "./marital";

export interface BulkChildrenInput {
  parentId: string;
  secondaryParentId?: string | null;
  shared?: {
    fatherName?: string | null;
    grandfatherName?: string | null;
    familyName?: string | null;
  };
  children: PersonInput[];
}

/**
 * إنشاء عدة أبناء لشخص داخل معاملة واحدة (all-or-nothing).
 * يرث كل طفل أجزاء الاسم المشتركة ما لم يخصّصها صفّه.
 * يربط الوالد (والأم/الأب الثانوي إن وُجد) لكل الأبناء، ويضبط الأب الشجري = الوالد.
 */
export async function bulkCreateChildren(
  input: BulkChildrenInput,
): Promise<{ ids: string[] }> {
  // تحقّق من تكرار رقم الهوية داخل الدفعة نفسها
  const seen = new Map<string, number>();
  input.children.forEach((c, i) => {
    const nid = normalizeNationalId(c.nationalId ?? null);
    if (!nid) return;
    if (seen.has(nid)) {
      throw new AppError(
        `الصف ${i + 1}: رقم الهوية مكرّر داخل الدفعة`,
        409,
      );
    }
    seen.set(nid, i);
  });

  return prisma.$transaction(async (tx) => {
    const parent = await tx.person.findUnique({ where: { id: input.parentId } });
    if (!parent) throw new AppError("الوالد غير موجود", 404);
    const parentRole = parentRoleFromGender(parent.gender);

    let secondary: { id: string; role: "FATHER" | "MOTHER" } | null = null;
    if (input.secondaryParentId) {
      const sp = await tx.person.findUnique({
        where: { id: input.secondaryParentId },
      });
      if (!sp) throw new AppError("الوالد الثاني غير موجود", 404);
      const secRole = parentRole === "FATHER" ? "MOTHER" : "FATHER";
      if (parentRoleFromGender(sp.gender) !== secRole) {
        throw new AppError("جنس الوالد الثاني لا يطابق الدور المطلوب", 400);
      }
      secondary = { id: sp.id, role: secRole };
    }

    const ids: string[] = [];
    for (let i = 0; i < input.children.length; i++) {
      const row = input.children[i]!;
      // وراثة أجزاء الاسم المشتركة إن لم يخصّصها الصف
      const merged: PersonInput = {
        ...row,
        fatherName: row.fatherName ?? input.shared?.fatherName ?? null,
        grandfatherName:
          row.grandfatherName ?? input.shared?.grandfatherName ?? null,
        familyName: row.familyName ?? input.shared?.familyName ?? null,
      };

      let child;
      try {
        child = await createPerson(merged, {}, tx);
      } catch (e) {
        if (e instanceof AppError) {
          throw new AppError(`الصف ${i + 1}: ${e.message}`, e.status);
        }
        throw e;
      }
      ids.push(child.id);

      await tx.parentChild.create({
        data: { parentId: input.parentId, childId: child.id, parentRole },
      });
      if (secondary) {
        await tx.parentChild.create({
          data: { parentId: secondary.id, childId: child.id, parentRole: secondary.role },
        });
      }
      // يرقّي الوالد إلى جذر فرع إن لم يكن مرئيًا حتى لا يختفي الأبناء
      await attachUnderTreeParent(tx, child.id, input.parentId);
    }

    await autoMarkMarried(tx, [input.parentId, ...(secondary ? [secondary.id] : [])]);
    // إعادة حساب كنية الوالدين بعد إضافة الدفعة
    await recomputeKunyaFor(input.parentId, tx);
    if (secondary) await recomputeKunyaFor(secondary.id, tx);

    return { ids };
  });
}
