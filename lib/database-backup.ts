import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { storageRoot, uploadsDir } from "./storage";
import { APP_VERSION } from "./version";
import { BACKUP_MODELS, BACKUP_SCHEMA, backupModels, backupHash, decodeSnapshot, encodeSnapshot, snapshotSummary, DatabaseBackupError, type BackupModel, type BackupRows, type DatabaseSnapshot } from "./database-backup-format";

function backupsDir() {
  return path.join(storageRoot(), "backups");
}
const BACKUP_NAME = /^database-(?:export|before-import|before-repair)-[0-9T-]+-[0-9a-f-]{36}\.ftbackup$/;
const operation = globalThis as typeof globalThis & { familyDatabaseBackupBusy?: boolean };
type Delegate = { findMany(): Promise<Record<string, unknown>[]>; deleteMany(): Promise<unknown>; createMany(args: {data: Record<string, unknown>[]}): Promise<unknown> };
function table(tx: Prisma.TransactionClient, name: BackupModel): Delegate {
  // All table names and scalar fields come from the fixed model allowlist and validated Prisma schema.
  const key = name[0]!.toLowerCase() + name.slice(1);
  return (tx as unknown as Record<string, Delegate>)[key]!;
}
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (operation.familyDatabaseBackupBusy) throw new DatabaseBackupError("تجري عملية نسخ أو استعادة أخرى. انتظر اكتمالها.", 409);
  operation.familyDatabaseBackupBusy = true;
  try { return await work(); } finally { operation.familyDatabaseBackupBusy = false; }
}

async function capture(): Promise<DatabaseSnapshot> {
  return prisma.$transaction(async (tx) => {
    const data = {} as BackupRows;
    for (const name of BACKUP_MODELS) data[name] = await table(tx, name).findMany();
    const photos: DatabaseSnapshot["photos"] = [];
    let bytesRead = 0;
    for (const id of new Set(data.Person.map((p) => p.photoId).filter((id): id is string => typeof id === "string"))) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new DatabaseBackupError("يوجد معرف صورة غير صالح؛ أصلحه قبل التصدير.");
      for (const suffix of [".webp", "_thumb.webp"]) {
        const name = id + suffix;
        try {
          const file = await fs.readFile(path.join(uploadsDir(), name));
          bytesRead += file.length;
          if (bytesRead > 120 * 1024 * 1024) throw new DatabaseBackupError("حجم الصور يتجاوز الحد المدعوم لهذه النسخة.", 413);
          photos.push({name, base64: file.toString("base64")});
        } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      }
    }
    return {format: "family-tree-backup", formatVersion: 1, schema: BACKUP_SCHEMA, createdAt: new Date().toISOString(), appVersion: APP_VERSION, data, photos};
  }, {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120_000});
}

async function saveSnapshot(kind: "export" | "before-import" | "before-repair") {
  const snapshot = await capture();
  const bytes = encodeSnapshot(snapshot);
  const name = `database-${kind}-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}-${randomUUID()}.ftbackup`;
  await fs.mkdir(backupsDir(), {recursive: true});
  await fs.writeFile(path.join(backupsDir(), name), bytes, {flag: "wx", mode: 0o600});
  // Do not allow restore to proceed unless the safety copy was written and read back successfully.
  if (backupHash(await fs.readFile(path.join(backupsDir(), name))) !== backupHash(bytes)) throw new DatabaseBackupError("تعذر التحقق من حفظ نسخة الأمان؛ لم تُستبدل البيانات.", 500);
  return {name, bytes, summary: snapshotSummary(snapshot)};
}
export function exportDatabase() { return exclusive(() => saveSnapshot("export")); }

/** نسخة أمان قبل إصلاح صحة البيانات. الاسم يظهر للمدير قبل اعتبار الإصلاح مكتملًا. */
export function createRepairSafetyBackup() {
  return exclusive(() => saveSnapshot("before-repair"));
}

export async function listDatabaseBackups() {
  await fs.mkdir(backupsDir(), {recursive: true});
  const names = (await fs.readdir(backupsDir())).filter((n) => BACKUP_NAME.test(n));
  const items = await Promise.all(names.map(async (name) => {
    const stat = await fs.stat(path.join(backupsDir(), name));
    return {name, bytes: stat.size, createdAt: stat.mtime.toISOString(), safetyCopy: name.startsWith("database-before-")};
  }));
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function readDatabaseBackup(name: string) {
  if (!BACKUP_NAME.test(name)) throw new DatabaseBackupError("اسم نسخة غير صالح.", 404);
  try { return await fs.readFile(path.join(backupsDir(), name)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new DatabaseBackupError("النسخة غير موجودة.", 404); throw error; }
}

function databaseRows(modelName: BackupModel, rows: Record<string, unknown>[]) {
  const fields = backupModels.find((m) => m.name === modelName)!.fields;
  return rows.map((row) => Object.fromEntries(fields.map((field) => {
    const value = row[field.name];
    return [field.name, field.type === "DateTime" && value !== null ? new Date(value as string) : field.type === "Json" && value === null ? Prisma.DbNull : value];
  })));
}

export async function importDatabase(bytes: Buffer, expectedHash: string, actor: {username: string}) {
  return exclusive(async () => {
    if (backupHash(bytes) !== expectedHash) throw new DatabaseBackupError("تغير ملف النسخة بعد المعاينة. أعد اختيار الملف ومعاينته.", 409);
    const snapshot = decodeSnapshot(bytes);
    const safety = await saveSnapshot("before-import");
    const createdFiles: string[] = [];
    let committed = false;
    try {
      await fs.mkdir(uploadsDir(), {recursive: true});
      const groups = new Map<string, DatabaseSnapshot["photos"]>();
      for (const photo of snapshot.photos) {
        const id = photo.name.slice(0, 36).toLowerCase();
        groups.set(id, [...(groups.get(id) ?? []), photo]);
      }
      const replacements = new Map<string, string>();
      for (const [id, photos] of groups) {
        let targetId = id;
        for (const photo of photos) {
          try {
            const existing = await fs.readFile(path.join(uploadsDir(), photo.name));
            if (!existing.equals(Buffer.from(photo.base64, "base64"))) targetId = randomUUID();
          } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
        }
        replacements.set(id, targetId);
        for (const photo of photos) {
          const destination = path.join(uploadsDir(), targetId + photo.name.slice(36));
          try { await fs.writeFile(destination, Buffer.from(photo.base64, "base64"), {flag: "wx", mode: 0o600}); createdFiles.push(destination); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
        }
      }
      const people: Record<string, unknown>[] = snapshot.data.Person.map((row) => ({...row, photoId: typeof row.photoId === "string" ? replacements.get(row.photoId.toLowerCase()) ?? row.photoId : null}));
      await prisma.$transaction(async (tx) => {
        // Invalid or conflicting input rolls back the complete replacement, including all deletes.
        await tx.session.deleteMany();
        await tx.publicFormSession.deleteMany();
        for (const name of [...BACKUP_MODELS].reverse()) await table(tx, name).deleteMany();
        for (const name of BACKUP_MODELS) {
          const rows = name === "Person" ? people.map((row) => ({...row, treeParentId: null})) : snapshot.data[name];
          if (rows.length) await table(tx, name).createMany({data: databaseRows(name, rows)});
        }
        const links = people.filter((row) => row.treeParentId !== null).map((row) => ({id: row.id, treeParentId: row.treeParentId}));
        if (links.length) await tx.$executeRaw`UPDATE "Person" AS p SET "treeParentId" = r."treeParentId"::uuid FROM json_to_recordset(${JSON.stringify(links)}::json) AS r(id text, "treeParentId" text) WHERE p.id = r.id::uuid`;
        // نفس تعبئة ترحيل 9d بعد إدراج الصفوف: زوج أو والد بلا حالة مثبّتة يصبح متزوجًا.
        await tx.$executeRaw`
          UPDATE "Person" AS p
          SET "maritalStatus" = 'MARRIED'
          WHERE p."maritalStatusManual" = false
            AND p."maritalStatus" IS NULL
            AND (
              EXISTS (
                SELECT 1 FROM "SpouseRelation" AS s
                WHERE s."personAId" = p.id OR s."personBId" = p.id
              )
              OR EXISTS (
                SELECT 1 FROM "ParentChild" AS c
                WHERE c."parentId" = p.id
              )
            )
        `;
        await tx.auditLog.create({data: {action: "استيراد قاعدة البيانات", entityType: "database", summary: `تمت استعادة نسخة كاملة بواسطة ${actor.username}؛ عدد الأشخاص: ${people.length}.`, metadata: {safetyBackup: safety.name, backupCreatedAt: snapshot.createdAt}}});
      }, {timeout: 120_000, maxWait: 10_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable});
      committed = true;
      return {safetyBackup: safety.name, ...snapshotSummary(snapshot)};
    } catch (error) {
      if (!committed) await Promise.all(createdFiles.map((file) => fs.unlink(file).catch(() => undefined)));
      if (error instanceof DatabaseBackupError) throw error;
      throw new DatabaseBackupError(`لم يكتمل الاستيراد وبقيت البيانات السابقة محفوظة. نسخة الأمان: ${safety.name}`, 422);
    }
  });
}
