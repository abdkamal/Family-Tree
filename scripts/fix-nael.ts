/** تصحيح اسم أب نائل (علدربة → عبدربه) وربطه بجدّه عبدربه حسين. */
import { prisma } from "../lib/db";
import { autoMarkMarried } from "../lib/marital";
import { buildPersonDisplayName } from "../lib/names";
import { compactArabicSearch, normalizeArabicName } from "../lib/arabic";

const norm = (s: string | null | undefined) =>
  (s ?? "").normalize("NFKC").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, "");

async function main() {
  const all = await prisma.person.findMany();
  const nael = all.find((p) => norm(p.fatherName).includes("لدرب"));
  const father = all.find(
    (p) => norm(p.firstName) === "عبدربه" && norm(p.fatherName) === "حسين",
  );
  if (!nael) { console.log("لم يُعثر على نائل"); return; }
  if (!father) { console.log("لم يُعثر على عبدربه حسين"); return; }
  console.log(`نائل: ${nael.fullName} (أب حاليًا: ${nael.fatherName})`);
  console.log(`الأب: ${father.fullName}`);

  await prisma.$transaction(async (tx) => {
    const fullName = buildPersonDisplayName({
      firstName: nael.firstName,
      fatherName: "عبدربه",
      grandfatherName: nael.grandfatherName,
      familyName: nael.familyName,
    });
    const fullNameSearch = normalizeArabicName(
      [nael.firstName, "عبدربه", nael.grandfatherName, nael.familyName].filter(Boolean).join(" "),
    );
    await tx.person.update({
      where: { id: nael.id },
      data: { fatherName: "عبدربه", fullName, fullNameSearch, fullNameCompactSearch: compactArabicSearch(fullNameSearch), treeParentId: father.id, isBranchRoot: false },
    });
    const exists = await tx.parentChild.findFirst({ where: { parentId: father.id, childId: nael.id } });
    if (!exists) {
      await tx.parentChild.create({ data: { parentId: father.id, childId: nael.id, parentRole: "FATHER" } });
      await autoMarkMarried(tx, [father.id]);
    }
  });
  console.log("تم التصحيح والربط: نائل عبدربه حسين أبوعون تحت عبدربه");
}
main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
