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
type FingerprintField = { name: string; type: string; kind: string; isRequired: boolean; isList: boolean };
type FingerprintModel = { name: string; fields: FingerprintField[] };

/** بصمة المخطط من النماذج ومن التعدادات التي تستخدمها فقط. */
function fingerprint(models: FingerprintModel[]) {
  const used = new Set(models.flatMap((m) => m.fields.filter((f) => f.kind === "enum").map((f) => f.type)));
  const enums = Prisma.dmmf.datamodel.enums
    .filter((e) => used.has(e.name))
    .map((e) => [e.name, e.values.map((v) => v.name)]);
  return createHash("sha256").update(JSON.stringify({
    models: models.map((m) => ({ name: m.name, fields: m.fields.map((f) => [f.name, f.type, f.kind, f.isRequired, f.isList]) })),
    enums,
  })).digest("hex");
}

function toFingerprint(models: { name: string; fields: FingerprintField[] }[]): FingerprintModel[] {
  return models.map((m) => ({
    name: m.name,
    fields: m.fields.map((f) => ({ name: f.name, type: f.type, kind: f.kind, isRequired: f.isRequired, isList: f.isList })),
  }));
}

export const BACKUP_SCHEMA = fingerprint(toFingerprint(backupModels));

const FORM_SETTINGS_FIELDS = new Set(["publicFormEnabled", "publicFormMessage"]);
const MARITAL_PERSON_FIELDS = new Set(["maritalStatus", "maritalStatusManual"]);

function withoutMarital<T extends { name: string; fields: { name: string }[] }>(models: T[]): T[] {
  return models.map((model) => model.name === "Person"
    ? { ...model, fields: model.fields.filter((field) => !MARITAL_PERSON_FIELDS.has(field.name)) }
    : model);
}

/** مخطط النسخ الصادرة قبل ترحيل نموذج العائلة: بلا EditRequest وبلا حقلي النموذج في الإعدادات وبلا الحالة الاجتماعية. */
export const previousBackupModels = withoutMarital(backupModels)
  .filter((m) => m.name !== "EditRequest")
  .map((m) => m.name === "AppSettings"
    ? { ...m, fields: m.fields.filter((f) => !FORM_SETTINGS_FIELDS.has(f.name)) }
    : m);

/** نسخ ما بعد نموذج العائلة وقبل الحالة الاجتماعية. */
const preMaritalBackupModels = withoutMarital(backupModels);

/**
 * حقول EditRequest في v1.5.0 (ca8cc37): بلا kind، وpersonId مطلوب.
 * الترتيب هو ترتيب المخطط آنذاك حتى تطابق البصمة النسخ الصادرة من الإنتاج.
 */
const V15_EDIT_REQUEST_FIELDS: { name: string; isRequired: boolean }[] = [
  { name: "id", isRequired: true },
  { name: "personId", isRequired: true },
  { name: "status", isRequired: true },
  { name: "payload", isRequired: true },
  { name: "photoUploadId", isRequired: false },
  { name: "submittedAt", isRequired: true },
  { name: "reviewedAt", isRequired: false },
  { name: "reviewerUserId", isRequired: false },
  { name: "reviewNote", isRequired: false },
  { name: "ipHash", isRequired: false },
];

/** مخطط النسخ الصادرة من الإصدار المنشور v1.5.0: بلا الحالة الاجتماعية وبلا kind. */
export const v15BackupModels = backupModels.map((model) => {
  if (model.name === "Person") {
    return { ...model, fields: model.fields.filter((field) => !MARITAL_PERSON_FIELDS.has(field.name)) };
  }
  if (model.name === "EditRequest") {
    const byName = new Map(model.fields.map((field) => [field.name, field]));
    return {
      ...model,
      fields: V15_EDIT_REQUEST_FIELDS.map((spec) => {
        const field = byName.get(spec.name);
        if (!field) throw new Error(`حقل نسخة v1.5.0 ناقص: ${spec.name}`);
        return { ...field, isRequired: spec.isRequired };
      }),
    };
  }
  return model;
});

/** بصمات معروفة لنسخ أقدم ما زالت تُستعاد. */
export const ACCEPTED_PREVIOUS_SCHEMAS = [
  fingerprint(toFingerprint(previousBackupModels)),
  fingerprint(toFingerprint(preMaritalBackupModels)),
  fingerprint(toFingerprint(v15BackupModels)),
];

function tablesFor(models: { name: string; fields: FingerprintField[] }[]) {
  return Object.fromEntries(models.map((model) => {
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
}
const tableSchemas = tablesFor(backupModels);
const legacyTableSchemas = tablesFor(previousBackupModels);
const preMaritalTableSchemas = tablesFor(preMaritalBackupModels);
const v15TableSchemas = tablesFor(v15BackupModels);
const photoSchema = z.array(z.object({ name: z.string().regex(PHOTO_NAME), base64: z.string() }).strict()).max(100_000);
const looseEnvelope = z.object({
  format: z.literal("family-tree-backup"),
  formatVersion: z.literal(1),
  schema: z.string(),
  createdAt: z.string().datetime(),
  appVersion: z.string().max(100),
  data: z.unknown(),
  photos: photoSchema,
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

const SNAPSHOT_ERROR = "ملف النسخة غير صالح أو لا يطابق بنية هذا الإصدار. استخدم ملف .ftbackup صادرًا من نفس إصدار النظام.";

function withMaritalDefaults(people: Record<string, unknown>[]): Record<string, unknown>[] {
  return people.map((row) => ({
    ...row,
    maritalStatus: "maritalStatus" in row ? row.maritalStatus : null,
    maritalStatusManual: "maritalStatusManual" in row ? row.maritalStatusManual : false,
  }));
}

/** نفس قاعدة تعبئة الترحيل: زوج أو والد بلا حالة مثبّتة يصبح متزوجًا. */
function withMarriedBackfill(rows: BackupRows) {
  const linked = new Set<unknown>();
  for (const link of rows.ParentChild) linked.add(link.parentId);
  for (const link of rows.SpouseRelation) {
    linked.add(link.personAId);
    linked.add(link.personBId);
  }
  return withMaritalDefaults(rows.Person).map((row) =>
    row.maritalStatusManual === true || row.maritalStatus != null || !linked.has(row.id)
      ? row
      : { ...row, maritalStatus: "MARRIED" },
  );
}

function upgradeLegacyData(data: Record<string, Record<string, unknown>[]>): BackupRows {
  const rows = { ...(data as unknown as BackupRows), EditRequest: [] as BackupRows["EditRequest"] };
  return {
    ...rows,
    Person: withMarriedBackfill(rows),
    AppSettings: rows.AppSettings.map((row) => ({
      ...row,
      publicFormEnabled: false,
      publicFormMessage: null,
    })),
    EditRequest: [],
  };
}

function upgradePreMaritalData(data: Record<string, Record<string, unknown>[]>): BackupRows {
  const rows = data as unknown as BackupRows;
  return { ...rows, Person: withMarriedBackfill(rows) };
}

function upgradeV15Data(data: Record<string, Record<string, unknown>[]>): BackupRows {
  const rows = data as unknown as BackupRows;
  return {
    ...rows,
    Person: withMarriedBackfill(rows),
    EditRequest: rows.EditRequest.map((row) => ({ ...row, kind: "UPDATE" })),
  };
}

export function validateSnapshot(input: unknown): DatabaseSnapshot {
  const loose = looseEnvelope.safeParse(input);
  if (!loose.success) throw new DatabaseBackupError(SNAPSHOT_ERROR, 422);
  let data: BackupRows;
  if (loose.data.schema === BACKUP_SCHEMA) {
    const parsed = z.object(tableSchemas).strict().safeParse(loose.data.data);
    if (!parsed.success) throw new DatabaseBackupError(SNAPSHOT_ERROR, 422);
    data = parsed.data as BackupRows;
  } else if (loose.data.schema === ACCEPTED_PREVIOUS_SCHEMAS[0]) {
    const parsed = z.object(legacyTableSchemas).strict().safeParse(loose.data.data);
    if (!parsed.success) throw new DatabaseBackupError(SNAPSHOT_ERROR, 422);
    data = upgradeLegacyData(parsed.data as Record<string, Record<string, unknown>[]>);
  } else if (loose.data.schema === ACCEPTED_PREVIOUS_SCHEMAS[1]) {
    const parsed = z.object(preMaritalTableSchemas).strict().safeParse(loose.data.data);
    if (!parsed.success) throw new DatabaseBackupError(SNAPSHOT_ERROR, 422);
    data = upgradePreMaritalData(parsed.data as Record<string, Record<string, unknown>[]>);
  } else if (loose.data.schema === ACCEPTED_PREVIOUS_SCHEMAS[2]) {
    const parsed = z.object(v15TableSchemas).strict().safeParse(loose.data.data);
    if (!parsed.success) throw new DatabaseBackupError(SNAPSHOT_ERROR, 422);
    data = upgradeV15Data(parsed.data as Record<string, Record<string, unknown>[]>);
  } else {
    throw new DatabaseBackupError(SNAPSHOT_ERROR, 422);
  }
  const value: DatabaseSnapshot = {
    format: "family-tree-backup",
    formatVersion: 1,
    schema: BACKUP_SCHEMA,
    createdAt: loose.data.createdAt,
    appVersion: loose.data.appVersion,
    data,
    photos: loose.data.photos,
  };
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
