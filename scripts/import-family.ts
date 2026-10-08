/**
 * استيراد بيانات العائلة من ملف Excel المُحلَّل (classified.json) إلى قاعدة البيانات.
 * - يُثري الأشخاص الموجودين (isExisting) برقم الهوية/الميلاد/الجوال دون تكرار.
 * - يُنشئ الجدد بأجزاء اسم منظّمة (العائلة = أبوعون) والحالة = حي.
 * - يبني النسب تلقائيًا حيث يكون التطابق فريدًا (اسم الأب = الأب، اسم جده = الجد).
 * الكل داخل معاملة واحدة. DRY=1 لتشغيل تجريبي (تراجع).
 * التشغيل: node --import tsx scripts/import-family.ts <path-to-json>
 */
import fs from "fs";
import { prisma } from "../lib/db";
import { autoMarkMarried } from "../lib/marital";
import { buildPersonDisplayName } from "../lib/names";
import {
  compactArabicSearch,
  normalizeArabicName,
  normalizePhone,
  normalizeNationalId,
} from "../lib/arabic";

const FAMILY = "أبوعون";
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
function parseDate(s: string | null): Date | null {
  return s ? new Date(s + "T00:00:00.000Z") : null;
}

interface Row {
  id: string;
  first: string;
  father: string | null;
  grand: string | null;
  extra: string | null;
  birth: string | null;
  mob: string | null;
  isExisting: boolean;
  matchId: string | null;
}

async function main() {
  const path = process.argv[2]!;
  const rows: Row[] = JSON.parse(fs.readFileSync(path, "utf8"));

  const summary = {
    enriched: 0,
    created: 0,
    linked: 0,
    rootsLeft: 0,
    ambiguous: 0,
    skippedIdConflict: 0,
  };
  const ambiguousList: string[] = [];
  const rootList: string[] = [];

  await prisma.$transaction(
    async (tx) => {
      const existing = await tx.person.findMany({
        select: {
          id: true,
          firstName: true,
          fatherName: true,
          grandfatherName: true,
          nationalId: true,
          birthDate: true,
          phone: true,
        },
      });

      // 1) إثراء الموجودين
      for (const r of rows) {
        if (!r.isExisting || !r.matchId) continue;
        const ex = existing.find((e) => e.id === r.matchId);
        if (!ex) continue;
        const nid = normalizeNationalId(r.id);
        // لا نضبط الهوية إن كانت موجودة أو مستخدمة لآخر
        let setNid: string | null = null;
        if (nid && !ex.nationalId) {
          const clash = await tx.person.findFirst({
            where: { nationalId: nid, id: { not: ex.id } },
            select: { id: true },
          });
          if (!clash) setNid = nid;
          else summary.skippedIdConflict++;
        }
        await tx.person.update({
          where: { id: ex.id },
          data: {
            ...(setNid ? { nationalId: setNid } : {}),
            ...(ex.birthDate ? {} : { birthDate: parseDate(r.birth) }),
            ...(ex.phone ? {} : { phone: r.mob, phoneSearch: normalizePhone(r.mob) }),
            lifeStatus: "ALIVE",
          },
        });
        summary.enriched++;
      }

      // 2) إنشاء الجدد
      const created: { id: string; first: string; father: string | null; grand: string | null }[] =
        [];
      for (const r of rows) {
        if (r.isExisting) continue;
        const first = r.first;
        const father = r.father || null;
        const grand = r.grand || null;
        const fullName = buildPersonDisplayName({
          firstName: first,
          fatherName: father,
          grandfatherName: grand,
          familyName: FAMILY,
        });
        const fullNameSearch = normalizeArabicName(
          [first, father, grand, FAMILY].filter(Boolean).join(" "),
        );
        const nid = normalizeNationalId(r.id);
        const p = await tx.person.create({
          data: {
            firstName: first,
            fatherName: father,
            grandfatherName: grand,
            familyName: FAMILY,
            // الملف نسب أبوي للرجال؛ لا أسماء أنثوية إطلاقًا → الجنس ذكر
            gender: "MALE",
            fullName,
            fullNameSearch,
            fullNameCompactSearch: compactArabicSearch(fullNameSearch),
            nationalId: nid,
            phone: r.mob,
            phoneSearch: normalizePhone(r.mob),
            birthDate: parseDate(r.birth),
            lifeStatus: "ALIVE",
            isBranchRoot: true,
            notes: r.extra ? `الجد الأعلى: ${r.extra}` : null,
          },
          select: { id: true },
        });
        created.push({ id: p.id, first, father, grand });
        summary.created++;
      }

      // 3) فهرس الآباء (هوية الأب = اسمه الأول + اسم أبيه)
      const fatherIndex = new Map<string, string[]>();
      const push = (first: string | null, father: string | null, id: string) => {
        const k = norm(first) + "|" + norm(father);
        if (!fatherIndex.has(k)) fatherIndex.set(k, []);
        fatherIndex.get(k)!.push(id);
      };
      for (const e of existing) push(e.firstName, e.fatherName, e.id);
      for (const c of created) push(c.first, c.father, c.id);

      // 4) ربط الجدد بآبائهم حيث التطابق فريد
      for (const c of created) {
        const fkey = norm(c.father) + "|" + norm(c.grand);
        if (norm(c.father) === "") {
          summary.rootsLeft++;
          rootList.push(`${c.first} ${c.father ?? ""}`);
          continue;
        }
        const cands = (fatherIndex.get(fkey) ?? []).filter((id) => id !== c.id);
        if (cands.length === 1) {
          const fatherId = cands[0]!;
          await tx.parentChild.create({
            data: { parentId: fatherId, childId: c.id, parentRole: "FATHER" },
          });
          await autoMarkMarried(tx, [fatherId]);
          await tx.person.update({
            where: { id: c.id },
            data: { treeParentId: fatherId, isBranchRoot: false },
          });
          summary.linked++;
        } else if (cands.length > 1) {
          summary.ambiguous++;
          summary.rootsLeft++;
          ambiguousList.push(`${c.first} بن ${c.father} ${c.grand ?? ""}`);
        } else {
          summary.rootsLeft++;
          rootList.push(`${c.first} ${c.father} ${c.grand ?? ""}`);
        }
      }

      console.log("=== ملخّص الاستيراد ===");
      console.log(JSON.stringify(summary, null, 2));
      console.log("=== غامض (لم يُربط، آباء متعددون بنفس الاسم) ===");
      ambiguousList.slice(0, 40).forEach((x) => console.log("  " + x));
      console.log(`عدد الغامض: ${ambiguousList.length}`);
      console.log("=== فروع مستقلة (لم يُعثر على أب في البيانات) ===");
      rootList.slice(0, 60).forEach((x) => console.log("  " + x));
      console.log(`عدد الفروع المستقلة الجديدة: ${rootList.length}`);

      if (DRY) {
        throw new Error("__DRY_RUN_ROLLBACK__");
      }
    },
    { timeout: 120000 },
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
    console.log(DRY ? "DRY RUN (تراجع)" : "تم الاستيراد بنجاح");
  })
  .catch(async (e) => {
    await prisma.$disconnect();
    if (e instanceof Error && e.message === "__DRY_RUN_ROLLBACK__") {
      console.log("DRY RUN اكتمل — تم التراجع (لا تغييرات).");
      process.exit(0);
    }
    console.error("فشل الاستيراد:", e);
    process.exit(1);
  });
