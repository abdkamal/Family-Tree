/**
 * دمج النسخ المكرّرة الناتجة عن الاستيراد (بسبب أشخاص أُضيفوا بعد لقطة المطابقة).
 * لكل مجموعة بنفس الاسم المطبّع (الاسم|الأب|الجد): نُبقي الأقدم إنشاءً (الأصل المبني يدويًا)
 * وندمج فيه النسخة الأحدث (نقل الهوية/الميلاد/الجوال + إعادة ربط الأبناء + treeParent) ثم نحذفها.
 * بعدها نعيد ربط الأشخاص المستوردين المستقلين الذين صار لهم أب فريد.
 * DRY=1 للتشغيل التجريبي (تراجع).
 *
 * ⚠️ خطِر: يدمج أشخاصًا بمجرّد تطابق ثلاثة أسماء (الاسم|الأب|الجد) ويحذف الأحدث نهائيًا،
 * وقد يدمج أشخاصًا مختلفين فعلًا. لا يعمل بلا --i-understand. شغّله DRY=1 أولًا وراجع
 * الناتج، وخذ نسخة احتياطية قبل أي تشغيل فعلي.
 */
import { prisma } from "../lib/db";
import { autoMarkMarried } from "../lib/marital";

if (!process.argv.includes("--i-understand")) {
  console.error(
    "تم الرفض: هذا السكربت يحذف أشخاصًا نهائيًا بعد دمجهم بمطابقة الأسماء فقط.\n" +
      "راجع الهيكل أعلى الملف، شغّله DRY=1 أولًا، ثم أضف --i-understand إن كنت متأكدًا.",
  );
  process.exit(1);
}

const DRY = process.env.DRY === "1";
function norm(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .normalize("NFKC")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ـ/g, "")
    .replace(/\s+/g, "")
    .trim();
}
const key3 = (f: string | null, fa: string | null, g: string | null) =>
  `${norm(f)}|${norm(fa)}|${norm(g)}`;
const key2 = (f: string | null, fa: string | null) => `${norm(f)}|${norm(fa)}`;

async function main() {
  const summary = { groups: 0, merged: 0, relinked: 0 };
  const log: string[] = [];

  await prisma.$transaction(
    async (tx) => {
      const all = await tx.person.findMany({
        orderBy: { createdAt: "asc" },
      });

      // 1) مجموعات التكرار
      const groups = new Map<string, typeof all>();
      for (const p of all) {
        // الجنس ضمن المفتاح: لا ندمج ذكرًا بأنثى (يقلب دور الأب/الأم)
        const k = `${p.gender}|${key3(p.firstName, p.fatherName, p.grandfatherName)}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push(p);
      }

      for (const [k, members] of groups) {
        if (members.length < 2) continue;
        summary.groups++;
        const keeper = members[0]!; // الأقدم
        const dups = members.slice(1);
        for (const dup of dups) {
          // نقل البيانات القياسية للأصل إن كانت ناقصة
          const data: Record<string, unknown> = {};
          const freshKeep = await tx.person.findUnique({ where: { id: keeper.id } });
          if (!freshKeep) continue;
          if (dup.nationalId && !freshKeep.nationalId) {
            await tx.person.update({ where: { id: dup.id }, data: { nationalId: null } });
            data.nationalId = dup.nationalId;
          }
          if (dup.birthDate && !freshKeep.birthDate) data.birthDate = dup.birthDate;
          if (dup.phone && !freshKeep.phone) {
            data.phone = dup.phone;
            data.phoneSearch = dup.phoneSearch;
          }
          if (dup.notes && !freshKeep.notes) data.notes = dup.notes;
          if (!freshKeep.treeParentId && dup.treeParentId && dup.treeParentId !== keeper.id) {
            data.treeParentId = dup.treeParentId;
            data.isBranchRoot = false;
          }
          if (Object.keys(data).length) await tx.person.update({ where: { id: keeper.id }, data });

          // أبناء المكرّرة (كأب) → الأصل
          const childLinks = await tx.parentChild.findMany({ where: { parentId: dup.id } });
          let gainedChild = false;
          for (const l of childLinks) {
            // الأصل ابن للمكرّرة: نقل الرابط يجعله أبًا لنفسه — نحذف الرابط
            if (l.childId === keeper.id) {
              await tx.parentChild.delete({ where: { id: l.id } });
              continue;
            }
            const clash = await tx.parentChild.findFirst({
              where: {
                OR: [
                  { parentId: keeper.id, childId: l.childId },
                  { childId: l.childId, parentRole: l.parentRole, NOT: { parentId: keeper.id } },
                ],
              },
            });
            if (clash) await tx.parentChild.delete({ where: { id: l.id } });
            else {
              await tx.parentChild.update({ where: { id: l.id }, data: { parentId: keeper.id } });
              gainedChild = true;
            }
          }
          if (gainedChild) await autoMarkMarried(tx, [keeper.id]);
          // الأصل نفسه تحت المكرّرة شجريًا: يرث موضعها بدل أن يشير إلى نفسه
          const keeperNow = await tx.person.findUnique({ where: { id: keeper.id } });
          if (keeperNow?.treeParentId === dup.id) {
            await tx.person.update({
              where: { id: keeper.id },
              data: dup.treeParentId && dup.treeParentId !== keeper.id
                ? { treeParentId: dup.treeParentId, isBranchRoot: false }
                : { treeParentId: null, isBranchRoot: true },
            });
          }
          // من كان أبوه الشجري = المكرّرة → الأصل (عدا الأصل نفسه)
          await tx.person.updateMany({
            where: { treeParentId: dup.id, id: { not: keeper.id } },
            data: { treeParentId: keeper.id },
          });
          // طلبات تسجيل ابن جديد تبقى بعد دمج الأب المحذوف.
          const detached = await tx.editRequest.updateMany({
            where: { personId: dup.id, kind: "NEW_MEMBER" },
            data: { personId: null },
          });
          // حذف المكرّرة (بقية علاقاتها تُحذف Cascade)
          await tx.person.delete({ where: { id: dup.id } });
          if (detached.count) log.push(`فُصلت طلبات تسجيل أفراد جدد عن ${dup.fullName}`);
          summary.merged++;
          log.push(`دمج: ${dup.fullName}  →  الأصل ${keeper.fullName}`);
        }
      }

      // 2) إعادة ربط المستوردين المستقلين الذين صار أبوهم فريدًا
      const after = await tx.person.findMany();
      const fatherIndex = new Map<string, string[]>();
      for (const p of after) {
        if (p.gender !== "MALE") continue; // الأب ذكر فقط (لا نربط أنثى بدور أب)
        const kk = key2(p.firstName, p.fatherName);
        if (!fatherIndex.has(kk)) fatherIndex.set(kk, []);
        fatherIndex.get(kk)!.push(p.id);
      }
      for (const p of after) {
        if (p.treeParentId || !p.isBranchRoot || !p.nationalId) continue; // مستورد مستقل فقط
        if (!p.fatherName) continue;
        const fkey = key2(p.fatherName, p.grandfatherName);
        const cands = (fatherIndex.get(fkey) ?? []).filter((id) => id !== p.id);
        if (cands.length === 1) {
          const fatherId = cands[0]!;
          const exists = await tx.parentChild.findFirst({
            where: { parentId: fatherId, childId: p.id },
          });
          if (!exists) {
            await tx.parentChild.create({
              data: { parentId: fatherId, childId: p.id, parentRole: "FATHER" },
            });
            await autoMarkMarried(tx, [fatherId]);
          }
          await tx.person.update({
            where: { id: p.id },
            data: { treeParentId: fatherId, isBranchRoot: false },
          });
          summary.relinked++;
          log.push(`ربط: ${p.fullName}  تحت أبيه`);
        }
      }

      console.log("=== ملخّص الدمج ===");
      console.log(JSON.stringify(summary, null, 2));
      log.forEach((l) => console.log("  " + l));

      if (DRY) throw new Error("__DRY__");
    },
    { timeout: 120000 },
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
    console.log(DRY ? "DRY (تراجع)" : "تم الدمج");
  })
  .catch(async (e) => {
    await prisma.$disconnect();
    if (e instanceof Error && e.message === "__DRY__") {
      console.log("DRY اكتمل — تراجع.");
      process.exit(0);
    }
    console.error("فشل:", e);
    process.exit(1);
  });
