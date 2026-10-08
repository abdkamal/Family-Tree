/**
 * مطابقة/إثراء «كشف اللجنة المصرية أبو عون 2025» مع النظام.
 * لكل شخص: طابق بالهوية ثم بالاسم؛ فإن وُجد أثرِ الناقص فقط (يُبقى ما في النظام عند التعارض)،
 * وإلا أنشئه (مع مكان الإقامة والجوال والهوية والجنس) واربط نسبه حيث يكون فريدًا.
 * DRY=1 للتشغيل التجريبي (تراجع).
 */
import fs from "fs";
import { prisma } from "../lib/db";
import { autoMarkMarried } from "../lib/marital";
import { buildPersonDisplayName } from "../lib/names";
import { compactArabicSearch, normalizeArabicName, normalizePhone, normalizeNationalId } from "../lib/arabic";

const FAMILY = "أبوعون";
const DRY = process.env.DRY === "1";
const norm = (s: string | null | undefined) =>
  (s ?? "").normalize("NFKC").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ـ/g, "").replace(/\s+/g, "").trim();
const key3 = (f: string | null, fa: string | null, g: string | null) => `${norm(f)}|${norm(fa)}|${norm(g)}`;
const key2 = (f: string | null, fa: string | null) => `${norm(f)}|${norm(fa)}`;

interface Row {
  id: string; first: string; father: string | null; grand: string | null; extra: string | null;
  gender: "MALE" | "FEMALE"; mob: string | null; place: string | null;
}

async function main() {
  const rows: Row[] = JSON.parse(fs.readFileSync(process.argv[2]!, "utf8"));
  const s = { enrichedById: 0, enrichedByName: 0, created: 0, linked: 0, rootsLeft: 0, setResidence: 0, setPhone: 0, setId: 0 };
  const log: string[] = [];

  await prisma.$transaction(async (tx) => {
    const existing = await tx.person.findMany();
    const byId = new Map<string, (typeof existing)[number]>();
    const byName3 = new Map<string, string[]>();
    for (const p of existing) {
      if (p.nationalId) byId.set(p.nationalId, p);
      const k = key3(p.firstName, p.fatherName, p.grandfatherName);
      if (!byName3.has(k)) byName3.set(k, []);
      byName3.get(k)!.push(p.id);
    }
    const nidTaken = new Set(existing.filter((p) => p.nationalId).map((p) => p.nationalId as string));

    const created: { id: string; first: string; father: string | null; grand: string | null }[] = [];

    for (const r of rows) {
      const nid = normalizeNationalId(r.id);
      let targetId: string | null = null;
      let byName = false;
      if (nid && byId.has(nid)) targetId = byId.get(nid)!.id;
      if (!targetId) {
        const cands = (byName3.get(key3(r.first, r.father, r.grand)) ?? []);
        if (cands.length === 1) { targetId = cands[0]!; byName = true; }
      }

      if (targetId) {
        const cur = await tx.person.findUnique({ where: { id: targetId } });
        if (!cur) continue;
        const data: Record<string, unknown> = {};
        if (nid && !cur.nationalId && !nidTaken.has(nid)) { data.nationalId = nid; nidTaken.add(nid); s.setId++; }
        if (r.place && !cur.residence) { data.residence = r.place; s.setResidence++; }
        if (r.mob && !cur.phone) { data.phone = r.mob; data.phoneSearch = normalizePhone(r.mob); s.setPhone++; }
        if (Object.keys(data).length) {
          await tx.person.update({ where: { id: targetId }, data });
          if (byName) s.enrichedByName++; else s.enrichedById++;
        } else {
          if (byName) s.enrichedByName++; else s.enrichedById++;
        }
      } else {
        const first = r.first, father = r.father || null, grand = r.grand || null;
        const fullName = buildPersonDisplayName({ firstName: first, fatherName: father, grandfatherName: grand, familyName: FAMILY });
        const fullNameSearch = normalizeArabicName([first, father, grand, FAMILY].filter(Boolean).join(" "));
        if (nid && nidTaken.has(nid)) { s.rootsLeft++; log.push(`تعارض هوية، تخطّي: ${fullName}`); continue; }
        const p = await tx.person.create({
          data: {
            firstName: first, fatherName: father, grandfatherName: grand, familyName: FAMILY,
            gender: r.gender, fullName, fullNameSearch,
            fullNameCompactSearch: compactArabicSearch(fullNameSearch),
            nationalId: nid, phone: r.mob, phoneSearch: normalizePhone(r.mob),
            residence: r.place || null, lifeStatus: "ALIVE", isBranchRoot: true,
            notes: r.extra ? `الجد الأعلى: ${r.extra}` : null,
          }, select: { id: true },
        });
        if (nid) nidTaken.add(nid);
        created.push({ id: p.id, first, father, grand });
        s.created++;
      }
    }

    // فهرس الآباء لربط الجدد
    const after = await tx.person.findMany({ select: { id: true, firstName: true, fatherName: true } });
    const fatherIndex = new Map<string, string[]>();
    for (const p of after) { const k = key2(p.firstName, p.fatherName); if (!fatherIndex.has(k)) fatherIndex.set(k, []); fatherIndex.get(k)!.push(p.id); }
    for (const c of created) {
      if (!c.father) { s.rootsLeft++; continue; }
      const cands = (fatherIndex.get(key2(c.father, c.grand)) ?? []).filter((id) => id !== c.id);
      if (cands.length === 1) {
        await tx.parentChild.create({ data: { parentId: cands[0]!, childId: c.id, parentRole: "FATHER" } }).then(() => autoMarkMarried(tx, [cands[0]!])).catch(() => {});
        await tx.person.update({ where: { id: c.id }, data: { treeParentId: cands[0]!, isBranchRoot: false } });
        s.linked++;
      } else s.rootsLeft++;
    }

    console.log("=== ملخّص كشف اللجنة المصرية ===");
    console.log(JSON.stringify(s, null, 2));
    log.slice(0, 20).forEach((l) => console.log("  " + l));
    if (DRY) throw new Error("__DRY__");
  }, { timeout: 180000 });
}

main().then(async () => { await prisma.$disconnect(); console.log(DRY ? "DRY (تراجع)" : "تم"); })
  .catch(async (e) => { await prisma.$disconnect(); if (e instanceof Error && e.message === "__DRY__") { console.log("DRY تراجع."); process.exit(0);} console.error(e); process.exit(1); });
