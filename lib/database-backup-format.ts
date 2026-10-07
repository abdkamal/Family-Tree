import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";

export const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 256 * 1024 * 1024;
export const BACKUP_MODELS = ["User", "Person", "ParentChild", "SpouseRelation", "ExplicitSiblingRelation", "AppSettings", "ImportBatch", "AuditLog", "EditRequest"] as const;
export type BackupModel = (typeof BACKUP_MODELS)[number];
export type BackupRows = Record<BackupModel, Record<string, unknown>[]>;
export const PHOTO_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:_thumb)?\.webp$/i;

export class DatabaseBackupError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export const backupModels = BACKUP_MODELS.map((name) => {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === name);
  if (!model) throw new Error(`Missing backup model ${name}`);
  return { ...model, fields: model.fields.filter((f) => f.kind !== "object") };
});
export const BACKUP_SCHEMA = createHash("sha256").update(JSON.stringify({
  models: backupModels.map((m) => ({ name: m.name, fields: m.fields.map((f) => [f.name, f.type, f.kind, f.isRequired, f.isList]) })),
  enums: Prisma.dmmf.datamodel.enums.map((e) => [e.name, e.values.map((v) => v.name)]),
})).digest("hex");

const tableSchemas = Object.fromEntries(backupModels.map((model) => {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of model.fields) {
    let schema: z.ZodTypeAny;
    if (field.kind === "enum") {
      const values = Prisma.dmmf.datamodel.enums.find((e) => e.name === field.type)!.values.map((v) => v.name);
      schema = z.enum(values as [string, ...string[]]);
    } else if (field.type === "String") schema = z.string();
    else if (field.type === "Boolean") schema = z.boolean();
    else if (field.type === "Int") schema = z.number().int();
    else if (field.type === "Float") schema = z.number().finite();
    else if (field.type === "DateTime") schema = z.string().datetime({ offset: true });
    else if (field.type === "Json") schema = z.unknown();
    else throw new Error(`Unsupported backup type ${field.type}`);
    shape[field.name] = field.isRequired ? schema : schema.nullable();
  }
  return [model.name, z.array(z.object(shape).strict().refine((row) => model.fields.every((f) => Object.hasOwn(row, f.name)))).max(100_000)];
}));
const envelope = z.object({
  format: z.literal("family-tree-backup"),
  formatVersion: z.literal(1),
  schema: z.literal(BACKUP_SCHEMA),
  createdAt: z.string().datetime(),
  appVersion: z.string().max(100),
  data: z.object(tableSchemas).strict(),
  photos: z.array(z.object({ name: z.string().regex(PHOTO_NAME), base64: z.string() }).strict()).max(100_000),
}).strict();
export interface DatabaseSnapshot {
  format: "family-tree-backup";
  formatVersion: 1;
  schema: string;
  createdAt: string;
  appVersion: string;
  data: BackupRows;
  photos: { name: string; base64: string }[];
}

export function backupHash(bytes: Buffer) { return createHash("sha256").update(bytes).digest("hex"); }

export function validateSnapshot(input: unknown): DatabaseSnapshot {
  const result = envelope.safeParse(input);
  if (!result.success) throw new DatabaseBackupError("ملف النسخة غير صالح أو لا يطابق بنية هذا الإصدار. استخدم ملف .ftbackup صادرًا من نفس إصدار النظام.", 422);
  const value = result.data as unknown as DatabaseSnapshot;
  const people = new Set(value.data.Person.map((r) => r.id));
  const users = new Set(value.data.User.map((r) => r.id));
  for (const name of BACKUP_MODELS) {
    const rows = value.data[name];
    if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new DatabaseBackupError("النسخة تحتوي معرفات مكررة.", 422);
  }
  if (!value.data.User.some((u) => u.username === "admin" && u.role === "ADMIN" && u.isActive === true)) {
    throw new DatabaseBackupError("يجب أن تحتوي النسخة على حساب admin فعّال حتى تتمكن من الدخول بعد الاستعادة.", 422);
  }
  if (value.data.AppSettings.length !== 1 || value.data.AppSettings[0]?.id !== 1) throw new DatabaseBackupError("إعدادات النسخة غير صالحة.", 422);
  const validPerson = (id: unknown) => id === null || people.has(id);
  const treeParents = new Map<unknown, unknown>();
  for (const p of value.data.Person) {
    if (!validPerson(p.treeParentId) || p.treeParentId === p.id || (p.photoId !== null && !z.string().uuid().safeParse(p.photoId).success)) throw new DatabaseBackupError("النسخة تحتوي رابط شخص أو صورة غير صالح.", 422);
    treeParents.set(p.id, p.treeParentId);
  }
  const visited = new Set<unknown>();
  for (const start of people) {
    const chain = new Set<unknown>();
    let id: unknown = start;
    while (id !== null && !visited.has(id)) {
      if (chain.has(id)) throw new DatabaseBackupError("النسخة تحتوي دورة في علاقات الشجرة.", 422);
      chain.add(id); id = treeParents.get(id);
    }
    for (const item of chain) visited.add(item);
  }
  for (const row of value.data.ParentChild) {
    if (!people.has(row.parentId) || !people.has(row.childId) || row.parentId === row.childId) throw new DatabaseBackupError("علاقة أبوة غير صالحة في النسخة.", 422);
  }
  for (const row of [...value.data.SpouseRelation, ...value.data.ExplicitSiblingRelation]) {
    if (!people.has(row.personAId) || !people.has(row.personBId) || row.personAId === row.personBId) throw new DatabaseBackupError("علاقة غير صالحة في النسخة.", 422);
  }
  if (!validPerson(value.data.AppSettings[0]?.rootPersonId) || value.data.ImportBatch.some((r) => !users.has(r.adminUserId)) || value.data.AuditLog.some((r) => r.actorUserId !== null && !users.has(r.actorUserId))) throw new DatabaseBackupError("النسخة تحتوي مراجع ناقصة.", 422);
  const names = new Set<string>();
  for (const photo of value.photos) {
    if (names.has(photo.name)) throw new DatabaseBackupError("النسخة تحتوي ملفات صور مكررة.", 422);
    names.add(photo.name);
    const decoded = Buffer.from(photo.base64, "base64");
    if (decoded.toString("base64") !== photo.base64 || decoded.toString("ascii", 0, 4) !== "RIFF" || decoded.toString("ascii", 8, 12) !== "WEBP") throw new DatabaseBackupError("ملف صورة غير صالح في النسخة.", 422);
  }
  return value;
}

export function encodeSnapshot(snapshot: DatabaseSnapshot): Buffer {
  const json = Buffer.from(JSON.stringify(snapshot));
  if (json.length > MAX_EXPANDED_BYTES) throw new DatabaseBackupError("حجم بيانات النسخة أكبر من الحد المدعوم.", 413);
  const bytes = gzipSync(json);
  if (bytes.length > MAX_BACKUP_BYTES) throw new DatabaseBackupError("حجم النسخة أكبر من 100 ميغابايت.", 413);
  return bytes;
}

export function decodeSnapshot(bytes: Buffer): DatabaseSnapshot {
  if (!bytes.length || bytes.length > MAX_BACKUP_BYTES) throw new DatabaseBackupError("حجم الملف غير صالح؛ الحد الأقصى 100 ميغابايت.", 413);
  let input: unknown;
  try { input = JSON.parse(gunzipSync(bytes, { maxOutputLength: MAX_EXPANDED_BYTES }).toString("utf8")); }
  catch { throw new DatabaseBackupError("تعذر قراءة النسخة. اختر ملف .ftbackup صالحًا صادرًا من النظام.", 422); }
  return validateSnapshot(input);
}

export function snapshotSummary(snapshot: DatabaseSnapshot) {
  return { createdAt: snapshot.createdAt, appVersion: snapshot.appVersion, people: snapshot.data.Person.length, users: snapshot.data.User.length, relationships: snapshot.data.ParentChild.length + snapshot.data.SpouseRelation.length + snapshot.data.ExplicitSiblingRelation.length, photos: snapshot.photos.length };
}
