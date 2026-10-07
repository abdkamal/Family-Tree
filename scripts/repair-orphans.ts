/**
 * يصلح الأشخاص المخفيين من الشجرة بتعليمهم جذور فروع (isBranchRoot=true).
 * الوضع الافتراضي: تقرير فقط (dry-run) بلا أي كتابة. للتطبيق مرّر --apply.
 *   node --import tsx scripts/repair-orphans.ts [--apply] [--include-unattached]
 * آمن لإعادة التشغيل (idempotent). خُذ نسخة احتياطية قبل --apply.
 */
import { prisma } from "../lib/db";
import { planOrphanRepair } from "../lib/tree-repair";

async function main() {
  const apply = process.argv.includes("--apply");
  const includeUnattached = process.argv.includes("--include-unattached");
  const people = await prisma.person.findMany({
    select: { id: true, fullName: true, isArchived: true, isBranchRoot: true, treeParentId: true },
  });
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 }, select: { rootPersonId: true } });
  const plan = planOrphanRepair(people, { includeUnattached, rootPersonId: settings?.rootPersonId ?? null });

  console.log(`الأشخاص: ${people.length}`);
  console.log(`سيُرقّون إلى جذور فروع: ${plan.promote.length}`);
  for (const p of plan.promote) console.log(`  + ${p.fullName} (${p.id}) — ${p.reason}`);
  console.log(`خارج الشجرة بلا أبناء شجريين (لا تغيير): ${plan.unattached.length}`);
  console.log(`دوائر تحتاج مراجعة يدوية: ${plan.cycles.length}`);
  for (const p of plan.cycles) console.log(`  ! ${p.fullName} (${p.id})`);

  if (!apply) {
    console.log("\nتشغيل تجريبي — لم يُكتب شيء. أضف --apply للتطبيق.");
    return;
  }
  const ids = plan.promote.map((p) => p.id);
  const res = await prisma.person.updateMany({
    where: { id: { in: ids }, isArchived: false },
    // الجذر لا أب شجري له (يبقى رابط ParentChild كما هو)
    data: { isBranchRoot: true, treeParentId: null },
  });
  console.log(`\nتم تحديث ${res.count} شخصًا.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
