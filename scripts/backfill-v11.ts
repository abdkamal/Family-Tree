/** تعبئة كنية كل الأشخاص الحاليين (AUTO) وضبط اسم العائلة العام. لمرة واحدة بعد v1.1.0. */
import { prisma } from "../lib/db";
import { recomputeKunyaFor } from "../lib/kunya-service";

async function main() {
  // اسم العائلة العام (يظهر في الشريط) — قابل للتعديل من الإعدادات لاحقًا
  await prisma.appSettings.update({
    where: { id: 1 },
    data: { familyName: "أبو عون" },
  }).catch(async () => {
    await prisma.appSettings.create({ data: { id: 1, familyName: "أبو عون" } });
  });

  const people = await prisma.person.findMany({
    where: { kunyaMode: "AUTO" },
    select: { id: true },
  });
  let done = 0;
  for (const p of people) {
    await recomputeKunyaFor(p.id);
    done++;
  }
  const withKunya = await prisma.person.count({ where: { kunya: { not: null } } });
  console.log(`recomputed=${done} withKunya=${withKunya}`);
}
main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
