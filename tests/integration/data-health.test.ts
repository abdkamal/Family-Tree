import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { buildTree } from "@/lib/tree-service";
import { listDatabaseBackups } from "@/lib/database-backup";
import { AppError } from "@/lib/api";
import {
  applyHealthRepair,
  clearDataHealthCache,
  previewHealthRepair,
  scanAndCache,
  seedUnreachableFixture,
} from "@/lib/data-health-service";
import { dbTestsAllowed } from "./guard";

let storage = "";
let previousStorage: string | undefined;

async function clean() {
  await prisma.parentChild.deleteMany();
  await prisma.spouseRelation.deleteMany();
  await prisma.explicitSiblingRelation.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.appSettings.updateMany({ data: { rootPersonId: null } });
  await prisma.person.deleteMany();
  clearDataHealthCache();
}

describe.skipIf(!dbTestsAllowed)("data health repair on an isolated test database", () => {
  beforeAll(async () => {
    previousStorage = process.env.STORAGE_DIR;
    storage = await fs.mkdtemp(path.join(os.tmpdir(), "data-health-"));
    process.env.STORAGE_DIR = storage;
    await fs.mkdir(path.join(storage, "uploads"), { recursive: true });
  });

  beforeEach(async () => {
    await clean();
  });

  afterAll(async () => {
    if (dbTestsAllowed) await clean();
    if (previousStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = previousStorage;
    await fs.rm(storage, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it("يجد الفرع المخفي، يحفظ نسخة، يُظهره، ثم يكون الإصلاح عديم الأثر", async () => {
    const seeded = await seedUnreachableFixture("h1test");
    const scan = await scanAndCache();
    const issue = scan.issues.find((item) => item.code === "UNREACHABLE_BRANCH");
    expect(issue?.personIds).toContain(seeded.childId);
    expect(scan.report.errors).toBeGreaterThan(0);

    const preview = await previewHealthRepair({ code: "UNREACHABLE_BRANCH", personId: seeded.childId });
    expect(preview.people.map((person) => person.id)).toContain(seeded.childId);
    const applied = await applyHealthRepair(
      { code: "UNREACHABLE_BRANCH", personId: seeded.childId },
      preview.fingerprint,
      null,
    );
    expect(applied.applied).toBe(1);
    expect(applied.backupName).toMatch(/^database-before-repair-.*\.ftbackup$/);
    expect((await listDatabaseBackups()).some((item) => item.name === applied.backupName)).toBe(true);
    expect((await buildTree()).nodes.some((node) => node.id === seeded.childId)).toBe(true);

    const again = await previewHealthRepair({ code: "UNREACHABLE_BRANCH", all: true });
    const second = await applyHealthRepair({ code: "UNREACHABLE_BRANCH", all: true }, again.fingerprint, null);
    expect(second.applied).toBe(0);
    expect(second.backupName).toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { action: "إصلاح صحة البيانات" } });
    expect(audit?.summary).not.toContain(seeded.childName);
    expect(JSON.stringify(audit?.metadata ?? {})).not.toContain(seeded.childName);
  }, 60_000);

  it("يلغي الإصلاح إذا تغيرت البيانات بعد المعاينة", async () => {
    const seeded = await seedUnreachableFixture("h2test");
    const preview = await previewHealthRepair({ code: "UNREACHABLE_BRANCH", all: true });
    await prisma.person.update({ where: { id: seeded.childId }, data: { firstName: "تغير" } });
    await expect(
      applyHealthRepair({ code: "UNREACHABLE_BRANCH", all: true }, preview.fingerprint, null),
    ).rejects.toBeInstanceOf(AppError);
    await expect(
      applyHealthRepair({ code: "UNREACHABLE_BRANCH", all: true }, preview.fingerprint, null),
    ).rejects.toMatchObject({ status: 409 });
    const child = await prisma.person.findUniqueOrThrow({ where: { id: seeded.childId } });
    expect(child.isBranchRoot).toBe(false);
    expect((await buildTree()).nodes.some((node) => node.id === seeded.childId)).toBe(false);
  }, 60_000);
});
