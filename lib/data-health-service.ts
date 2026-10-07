// تحميل الفحص من القاعدة، والتخزين المؤقت، والإصلاح الموجَّه.
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { AppError } from "./api";
import { toISODate } from "./age";
import { createPerson, type Db } from "./people";
import { personCreateSchema } from "./validation";
import { createRepairSafetyBackup } from "./database-backup";
import { DatabaseBackupError } from "./database-backup-format";
import { recordAudit } from "./audit";
import {
  dataFingerprint,
  planHealthRepair,
  scanDataHealth,
  type HealthInput,
  type HealthIssue,
  type HealthReport,
  type RepairScope,
} from "./data-health";

export interface HealthCache {
  checkedAt: string;
  report: HealthReport;
  issues: HealthIssue[];
  names: Record<string, string>;
  fingerprint: string;
}

export interface HealthIssueView extends HealthIssue {
  count: number;
  people: { id: string; fullName: string }[];
}

export function presentIssues(cache: HealthCache): HealthIssueView[] {
  return cache.issues.map((issue) => ({
    ...issue,
    count: issue.personIds.length,
    people:
      issue.code === "MISSING_FORM_KEYS"
        ? []
        : issue.personIds.map((id) => ({ id, fullName: cache.names[id] ?? "شخص غير متاح" })),
  }));
}

const globalCache = globalThis as typeof globalThis & { familyDataHealth?: HealthCache | null };

export function getDataHealthCache(): HealthCache | null {
  return globalCache.familyDataHealth ?? null;
}

export function clearDataHealthCache() {
  globalCache.familyDataHealth = null;
}

export function getDataIntegrityCounts(): { errors: number; warnings: number; checkedAt: string | null } {
  const cache = getDataHealthCache();
  if (!cache) return { errors: 0, warnings: 0, checkedAt: null };
  return { errors: cache.report.errors, warnings: cache.report.warnings, checkedAt: cache.checkedAt };
}

export async function loadHealthInput(db: Db = prisma): Promise<HealthInput> {
  const [people, parentLinks, spouses, settings] = await Promise.all([
    db.person.findMany({
      where: { isArchived: false },
      select: {
        id: true,
        fullName: true,
        gender: true,
        lifeStatus: true,
        isArchived: true,
        isBranchRoot: true,
        treeParentId: true,
        firstName: true,
        fatherName: true,
        grandfatherName: true,
        familyName: true,
        birthDate: true,
        nationalId: true,
        motherName: true,
      },
    }),
    db.parentChild.findMany({ select: { parentId: true, childId: true, parentRole: true } }),
    db.spouseRelation.findMany({ select: { personAId: true, personBId: true } }),
    db.appSettings.findUnique({ where: { id: 1 }, select: { rootPersonId: true } }),
  ]);
  return {
    rootPersonId: settings?.rootPersonId ?? null,
    parentLinks,
    spouses,
    people: people.map((person) => ({
      ...person,
      birthDate: toISODate(person.birthDate),
    })),
  };
}

export async function scanAndCache(db: Db = prisma): Promise<HealthCache> {
  const input = await loadHealthInput(db);
  const report = scanDataHealth(input);
  const cache: HealthCache = {
    checkedAt: new Date().toISOString(),
    report,
    issues: report.issues,
    names: Object.fromEntries(input.people.map((person) => [person.id, person.fullName])),
    fingerprint: dataFingerprint(input),
  };
  globalCache.familyDataHealth = cache;
  return cache;
}

export interface RepairPreview {
  fingerprint: string;
  count: number;
  people: { id: string; fullName: string }[];
  note: string | null;
}

export async function previewHealthRepair(scope: RepairScope, db: Db = prisma): Promise<RepairPreview> {
  const input = await loadHealthInput(db);
  let plan;
  try {
    plan = planHealthRepair(input, scope);
  } catch (error) {
    if ((error as Error).message === "ROOT_NOT_REPAIRABLE") {
      throw new AppError("لا يمكن إظهار هذا الجذر تلقائيًا. اختر جذرًا صالحًا من الإعدادات.", 409);
    }
    throw error;
  }
  return { fingerprint: dataFingerprint(input), count: plan.people.length, people: plan.people, note: plan.note };
}

export async function applyHealthRepair(
  scope: RepairScope,
  fingerprint: string,
  actorUserId: string | null,
  db: Db = prisma,
): Promise<{ backupName: string | null; applied: number; people: { id: string; fullName: string }[] }> {
  const input = await loadHealthInput(db);
  if (dataFingerprint(input) !== fingerprint) {
    throw new AppError("تغيرت البيانات منذ المعاينة. أعد الفحص ثم عاين الإصلاح من جديد.", 409);
  }
  let plan;
  try {
    plan = planHealthRepair(input, scope);
  } catch (error) {
    if ((error as Error).message === "ROOT_NOT_REPAIRABLE") {
      throw new AppError("لا يمكن إظهار هذا الجذر تلقائيًا. اختر جذرًا صالحًا من الإعدادات.", 409);
    }
    throw error;
  }
  if (plan.promoteIds.length === 0) {
    await scanAndCache(db);
    return { backupName: null, applied: 0, people: [] };
  }

  let safety: { name: string };
  try {
    safety = await createRepairSafetyBackup();
  } catch (error) {
    if (error instanceof DatabaseBackupError) throw new AppError(error.message, error.status);
    throw error;
  }
  try {
    await (db as typeof prisma).$transaction(async (tx) => {
      const current = await loadHealthInput(tx);
      if (dataFingerprint(current) !== fingerprint) {
        throw new AppError(
          `تغيرت البيانات أثناء الإصلاح. حُفظت نسخة الأمان ${safety.name} ولم يُطبَّق شيء.`,
          409,
        );
      }
      const again = planHealthRepair(current, scope);
      if (again.promoteIds.length === 0) return;
      const locked = Prisma.join(again.promoteIds.map((id) => Prisma.sql`${id}::uuid`));
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "Person" WHERE id IN (${locked}) FOR UPDATE`);
      await tx.person.updateMany({
        where: { id: { in: again.promoteIds } },
        data: again.clearTreeParent
          ? { isBranchRoot: true, treeParentId: null }
          : { isBranchRoot: true },
      });
    }, {
      timeout: 60_000,
      maxWait: 10_000,
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof DatabaseBackupError) throw new AppError(error.message, error.status);
    throw new AppError(`تعذّر الإصلاح. نسخة الأمان ${safety.name} ما زالت محفوظة.`, 500);
  }

  await recordAudit({
    actorUserId,
    action: "إصلاح صحة البيانات",
    entityType: "data-health",
    summary: `إظهار ${plan.promoteIds.length} كجذر فرع بعد نسخة أمان`,
    metadata: { count: plan.promoteIds.length, code: scope.code, backupName: safety.name },
  });
  await scanAndCache(db);
  return { backupName: safety.name, applied: plan.promoteIds.length, people: plan.people };
}

/** بذرة اختبار فقط: فرع ابنه ظاهر تحت أب يُؤرشف مباشرة فيصبح مخفيًا. */
export async function seedUnreachableFixture(stamp: string) {
  if (!/^[0-9a-z]{4,24}$/i.test(stamp)) throw new AppError("وسم غير صالح", 400);
  const parent = await createPerson(
    personCreateSchema.parse({ firstName: `جد${stamp}`, gender: "MALE", lifeStatus: "ALIVE" }),
    { isBranchRoot: true },
  );
  const child = await createPerson(
    personCreateSchema.parse({ firstName: `فرع${stamp}`, gender: "MALE", lifeStatus: "ALIVE" }),
    { treeParentId: parent.id, isBranchRoot: false },
  );
  await prisma.person.update({
    where: { id: parent.id },
    data: { isArchived: true, archivedAt: new Date() },
  });
  clearDataHealthCache();
  return { parentId: parent.id, childId: child.id, childName: child.fullName };
}
