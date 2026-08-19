import { prisma } from "./db";
import type { Db } from "./people";
import { computeAutoKunya, type KunyaSon } from "./kunya";
import { normalizeArabicName } from "./arabic";

/**
 * يعيد حساب الكنية التلقائية لشخص ويحفظها إن كان kunyaMode=AUTO.
 * MANUAL: لا يُغيَّر. يُستدعى بعد إضافة ابن أو تعديل بيانات مؤثّرة.
 */
export async function recomputeKunyaFor(personId: string, db: Db = prisma) {
  const person = await db.person.findUnique({
    where: { id: personId },
    select: { id: true, gender: true, kunyaMode: true },
  });
  if (!person || person.kunyaMode === "MANUAL") return;

  // أبناء ذكور مباشرون
  const links = await db.parentChild.findMany({
    where: { parentId: personId, child: { gender: "MALE", isArchived: false } },
    select: {
      child: { select: { firstName: true, birthDate: true, createdAt: true } },
    },
  });
  const sons: KunyaSon[] = links.map((l) => ({
    firstName: l.child.firstName,
    birthDate: l.child.birthDate,
    order: l.child.createdAt.getTime(),
  }));

  const kunya = computeAutoKunya(person.gender, sons);
  await db.person.update({
    where: { id: personId },
    data: {
      kunya,
      kunyaSearch: kunya ? normalizeArabicName(kunya) : null,
    },
  });
}

/** يثبّت كنية يدويًا (kunyaMode=MANUAL) بقيمة محدّدة. */
export async function setManualKunya(
  personId: string,
  kunya: string | null,
  db: Db = prisma,
) {
  const trimmed = kunya && kunya.trim() ? kunya.trim() : null;
  await db.person.update({
    where: { id: personId },
    data: {
      kunya: trimmed,
      kunyaMode: "MANUAL",
      kunyaSearch: trimmed ? normalizeArabicName(trimmed) : null,
    },
  });
}

/** يعيد الوضع إلى AUTO ويعيد الحساب من الأبناء الحاليين. */
export async function useAutoKunya(personId: string, db: Db = prisma) {
  await db.person.update({
    where: { id: personId },
    data: { kunyaMode: "AUTO" },
  });
  await recomputeKunyaFor(personId, db);
}
