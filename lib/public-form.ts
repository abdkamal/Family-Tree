// النموذج العام: تحقق، جلسة قصيرة، طلب مراجعة، ثم اعتماد عبر دوال الشجرة القائمة.
import { createHash, randomUUID } from "crypto";
import { z } from "zod";
import type { Person, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { AppError } from "./api";
import { toISODate } from "./age";
import { normalizeNationalId } from "./arabic";
import {
  birthDateProblem,
  canonicalPhone,
  deathDateProblem,
  nationalIdProblem,
  optionalNationalIdField,
  optionalPhoneField,
  phoneProblem,
} from "./contact";
import { generateSessionToken, hashSessionToken } from "./auth";
import { recordAudit } from "./audit";
import { clientIp, createRateLimiter } from "./rate-limit";
import { getAppToday, getSettings } from "./settings";
import { personToInput, updatePerson, type Db } from "./people";
import { createChildOf, createSpouseOf, linkParentChild } from "./relations";
import { recomputeKunyaFor } from "./kunya-service";
import { EDUCATION_LABELS } from "./education";
import { parentRoleFromGender } from "./labels";
import {
  deletePendingPhoto,
  deletePhoto,
  cleanupOldPendingPhotos,
  promotePendingPhoto,
} from "./photos";
import { deriveChildNameDefaults, normalizeNamePart } from "./names";
import { genderSchema, lifeStatusSchema, personCreateSchema, personFieldsSchema } from "./validation";
import { maritalStatusLabel } from "./marital";
import {
  FIELD_LABELS,
  RELATIVE_FIELDS,
  SELF_FIELDS,
  VERIFY_ERROR,
  diffFields,
  typedFatherMismatch,
  valuesStale,
  maskSensitive,
  motherNameMatches,
  nationalIdsEqual,
  newMemberSchema,
  type NewMemberInput,
} from "./public-form-match";

export const FORM_SESSION_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_NEW_RELATIVES = 20;
const MAX_PENDING_PER_DAY = 5;
export const MAX_PENDING_NEW_MEMBERS_PER_DAY = 200;
const MAX_SESSION_PHOTOS = 10;
const VERIFY_MIN_MS = 200;
const DUMMY_PERSON_ID = "00000000-0000-0000-0000-000000000000";
const GENERIC = VERIFY_ERROR;
const PHOTO_MISSING = "الصورة المرفقة لم تعد متاحة";

const selfPatchSchema = personFieldsSchema.pick({
  firstName: true,
  fatherName: true,
  grandfatherName: true,
  familyName: true,
  motherName: true,
  birthDate: true,
  lifeStatus: true,
  maritalStatus: true,
  deathDate: true,
  phone: true,
  whatsapp: true,
  country: true,
  districtRegion: true,
  governorate: true,
  city: true,
  neighborhood: true,
  educationLevel: true,
  universitySpecialization: true,
  skills: true,
  hobbies: true,
}).partial();

const relativePatchSchema = personFieldsSchema.pick({
  firstName: true,
  fatherName: true,
  grandfatherName: true,
  familyName: true,
  motherName: true,
  birthDate: true,
  lifeStatus: true,
  maritalStatus: true,
  deathDate: true,
  phone: true,
  whatsapp: true,
  country: true,
  districtRegion: true,
  governorate: true,
  city: true,
  neighborhood: true,
  residence: true,
  educationLevel: true,
  universitySpecialization: true,
  skills: true,
  hobbies: true,
  nationalId: true,
}).partial();

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")));

const verifySchema = z.object({
  nationalId: z.string().trim().min(1).max(40),
  birthDate: dateOnly,
  motherName: z.string().trim().min(1).max(150),
});

const looseValue = z.union([z.string().max(2000), z.null()]);

export const publicSubmitSchema = z.object({
  self: z.record(z.string(), looseValue).optional(),
  relativesEdits: z
    .array(z.object({ personId: z.string().uuid(), changes: z.record(z.string(), looseValue) }))
    .max(40)
    .optional(),
  newChildren: z
    .array(
      z.object({
        firstName: z.string().trim().min(1).max(150),
        gender: genderSchema,
        birthDate: dateOnly.optional().nullable(),
        lifeStatus: lifeStatusSchema.optional(),
        deathDate: dateOnly.optional().nullable(),
        nationalId: optionalNationalIdField,
        phone: optionalPhoneField,
        secondaryParentId: z.string().uuid().optional().nullable(),
      }).superRefine((row, ctx) => {
        const birth = birthDateProblem(row.birthDate);
        if (birth) ctx.addIssue({ code: "custom", message: birth, path: ["birthDate"] });
        const death = deathDateProblem(row.deathDate, row.birthDate);
        if (death) ctx.addIssue({ code: "custom", message: death, path: ["deathDate"] });
      }),
    )
    .max(MAX_NEW_RELATIVES)
    .optional(),
  newSpouses: z
    .array(
      z.object({
        firstName: z.string().trim().min(1).max(150),
        birthDate: dateOnly.optional().nullable(),
        lifeStatus: lifeStatusSchema.optional(),
        deathDate: dateOnly.optional().nullable(),
        nationalId: optionalNationalIdField,
        phone: optionalPhoneField,
      }).superRefine((row, ctx) => {
        const birth = birthDateProblem(row.birthDate);
        if (birth) ctx.addIssue({ code: "custom", message: birth, path: ["birthDate"] });
        const death = deathDateProblem(row.deathDate, row.birthDate);
        if (death) ctx.addIssue({ code: "custom", message: death, path: ["deathDate"] });
      }),
    )
    .max(MAX_NEW_RELATIVES)
    .optional(),
});

export const reviewSchema = z.object({
  action: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional().nullable(),
  selfFields: z.array(z.string()).max(40).optional(),
  relatives: z
    .array(z.object({ personId: z.string().uuid(), fields: z.array(z.string()).max(40) }))
    .max(40)
    .optional(),
  newChildIndexes: z.array(z.number().int().nonnegative()).max(MAX_NEW_RELATIVES).optional(),
  newSpouseIndexes: z.array(z.number().int().nonnegative()).max(MAX_NEW_RELATIVES).optional(),
  photo: z.boolean().optional(),
  motherId: z.string().uuid().nullable().optional(),
});

type SubmitInput = z.infer<typeof publicSubmitSchema>;

interface StoredPayload {
  self?: { changes: Record<string, string | null>; before: Record<string, string | null> };
  relativesEdits?: { personId: string; changes: Record<string, string | null>; before: Record<string, string | null> }[];
  newChildren?: SubmitInput["newChildren"];
  newSpouses?: SubmitInput["newSpouses"];
  newMember?: NewMemberInput;
  fatherNationalId?: string;
  fatherMatched?: boolean;
}

const IP_WINDOW_MS = 15 * 60 * 1000;
const ID_WINDOW_MS = 30 * 60 * 1000;
let ipLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 10, maxKeys: 20_000 });
let newMemberIpLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 10, maxKeys: 20_000 });
let idLimiter = createRateLimiter({ windowMs: ID_WINDOW_MS, max: 5, maxKeys: 20_000 });
// عند غياب عنوان العميل (TRUST_PROXY غير مفعّل) يشترك الجميع في دلو واحد محدود.
let localLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 30, maxKeys: 4 });
let newMemberLocalLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 30, maxKeys: 4 });
let ipAudit = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 1, maxKeys: 20_000 });
let idAudit = createRateLimiter({ windowMs: ID_WINDOW_MS, max: 1, maxKeys: 20_000 });
let lastCleanup = 0;

export function resetPublicFormLimits() {
  ipLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 10, maxKeys: 20_000 });
  newMemberIpLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 10, maxKeys: 20_000 });
  idLimiter = createRateLimiter({ windowMs: ID_WINDOW_MS, max: 5, maxKeys: 20_000 });
  localLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 30, maxKeys: 4 });
  newMemberLocalLimiter = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 30, maxKeys: 4 });
  ipAudit = createRateLimiter({ windowMs: IP_WINDOW_MS, max: 1, maxKeys: 20_000 });
  idAudit = createRateLimiter({ windowMs: ID_WINDOW_MS, max: 1, maxKeys: 20_000 });
  lastCleanup = 0;
}

function sha(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

/** true فقط عند أول مرة يتجاوز فيها المفتاح الحد داخل النافذة. */
function justLocked(audit: ReturnType<typeof createRateLimiter>, key: string) {
  return !audit.hit(key);
}

async function padVerify(started: number) {
  const wait = VERIFY_MIN_MS - (Date.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

export async function assertFormOpen() {
  const settings = await getSettings();
  if (!settings.publicFormEnabled) {
    throw new AppError("التحديثات مغلقة حاليًا", 403);
  }
  return settings;
}

async function cleanupPublicForm() {
  const now = Date.now();
  if (now - lastCleanup < 10 * 60 * 1000) return;
  lastCleanup = now;
  const old = new Date(now - 30 * DAY_MS);
  const [pendingPhotos, sessionPhotos] = await Promise.all([
    prisma.editRequest.findMany({
      where: { status: "PENDING", photoUploadId: { not: null } },
      select: { photoUploadId: true },
    }),
    prisma.publicFormSession.findMany({
      where: { pendingPhotoId: { not: null } },
      select: { pendingPhotoId: true },
    }),
  ]);
  const keep = new Set<string>();
  for (const row of pendingPhotos) if (row.photoUploadId) keep.add(row.photoUploadId);
  for (const row of sessionPhotos) if (row.pendingPhotoId) keep.add(row.pendingPhotoId);
  await prisma.publicFormSession.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date(now) } }, { createdAt: { lt: old } }] },
  });
  await cleanupOldPendingPhotos(30 * DAY_MS, keep);
}

async function auditLock(kind: "id" | "ip", nationalId: string) {
  const digits = (normalizeNationalId(nationalId) ?? "").replace(/\D/g, "");
  const tail = digits.slice(-2);
  await recordAudit({
    action: "قفل التحقق من النموذج",
    entityType: "publicForm",
    summary: `أُوقف التحقق بعد تكرار المحاولات (${kind === "id" ? "هوية" : "عنوان"}). آخر رقمين: ${tail || "—"}، بصمة: ${sha(digits || "none").slice(0, 12)}`,
  });
}

function currentMap(person: Person): Record<string, unknown> {
  const input = personToInput(person);
  return input as unknown as Record<string, unknown>;
}

async function linkedMotherFirstName(personId: string, db: Db = prisma) {
  const link = await db.parentChild.findUnique({
    where: { childId_parentRole: { childId: personId, parentRole: "MOTHER" } },
    select: { parent: { select: { firstName: true } } },
  });
  return link?.parent.firstName ?? null;
}

export async function verifyIdentity(raw: unknown, ip: string) {
  const started = Date.now();
  try {
    await assertFormOpen();
    await cleanupPublicForm();
    const parsed = verifySchema.safeParse(raw);
    const nationalId = parsed.success ? (normalizeNationalId(parsed.data.nationalId) ?? "") : "";
    const idKey = sha(nationalId || "none");
    // نفس الاستعلامات سواء وُجد السجل أم لا، حتى لا يُستنتج الوجود من الزمن.
    const person = await prisma.person.findFirst({
      where: { nationalId: nationalId || "__none__", isArchived: false },
    });
    const linked = await linkedMotherFirstName(person?.id ?? DUMMY_PERSON_ID);
    if (!parsed.success) throw new AppError(GENERIC, 401);

    const limitedByIp = ip === "local" ? localLimiter.hit("global") : ipLimiter.hit(ip);
    const limitedById = idLimiter.hit(idKey);
    if (limitedByIp || limitedById) {
      if (limitedById && justLocked(idAudit, idKey)) await auditLock("id", nationalId);
      if (limitedByIp && justLocked(ipAudit, ip === "local" ? "local" : ip)) await auditLock("ip", nationalId);
      throw new AppError(GENERIC, 401);
    }

    const idOk = nationalIdsEqual(nationalId, person?.nationalId ?? "");
    const birthOk = !!person?.birthDate && toISODate(person.birthDate) === parsed.data.birthDate;
    const motherOk = motherNameMatches(parsed.data.motherName, person?.motherName, linked);
    const eligible = !!person && !!person.nationalId && !!person.birthDate && !!(person.motherName || linked);
    if (!person || !idOk || !birthOk || !motherOk || !eligible) {
      throw new AppError(GENERIC, 401);
    }

    idLimiter.reset(idKey);
    idAudit.reset(idKey);
    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + FORM_SESSION_MS);
    await prisma.publicFormSession.create({
      data: { tokenHash: hashSessionToken(token), personId: person.id, expiresAt, ipHash: sha(ip) },
    });
    return { token, expiresAt, view: await loadFormView(person.id) };
  } finally {
    await padVerify(started);
  }
}

export async function personIdFromFormToken(token: string | undefined) {
  await assertFormOpen();
  if (!token) throw new AppError("انتهت جلسة النموذج. أعد التحقق.", 401);
  const row = await prisma.publicFormSession.findUnique({ where: { tokenHash: hashSessionToken(token) } });
  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw new AppError("انتهت جلسة النموذج. أعد التحقق.", 401);
  }
  return row;
}

async function familyOf(personId: string) {
  const [childLinks, spouseLinks] = await Promise.all([
    prisma.parentChild.findMany({
      where: { parentId: personId },
      include: { child: true },
    }),
    prisma.spouseRelation.findMany({
      where: { OR: [{ personAId: personId }, { personBId: personId }] },
      include: { personA: true, personB: true },
    }),
  ]);
  const children = childLinks.map((l) => l.child).filter((p) => !p.isArchived);
  const spouses = spouseLinks
    .map((l) => (l.personAId === personId ? l.personB : l.personA))
    .filter((p) => !p.isArchived);
  return { children, spouses };
}

function relativeCard(person: Person) {
  const birth = toISODate(person.birthDate);
  return {
    id: person.id,
    fullName: person.fullName,
    firstName: person.firstName,
    gender: person.gender,
    birthYear: birth ? birth.slice(0, 4) : null,
    nationalIdMasked: maskSensitive(person.nationalId),
    phoneMasked: maskSensitive(person.phone),
    nationalIdEmpty: !person.nationalId,
    // تاريخ الميلاد الكامل واسم الأم سرّان للتحقق: لا يُرسلان. التعديل يُكتب دون رؤية القيمة.
    prefill: {
      firstName: person.firstName,
      fatherName: person.fatherName,
      grandfatherName: person.grandfatherName,
      familyName: person.familyName,
      lifeStatus: person.lifeStatus,
      deathDate: toISODate(person.deathDate),
      country: person.country,
      districtRegion: person.districtRegion,
      governorate: person.governorate,
      city: person.city,
      neighborhood: person.neighborhood,
      residence: person.residence,
      educationLevel: person.educationLevel,
      universitySpecialization: person.universitySpecialization,
      skills: person.skills,
      hobbies: person.hobbies,
    },
  };
}

export async function loadFormView(personId: string) {
  const person = await prisma.person.findUnique({ where: { id: personId } });
  if (!person || person.isArchived) throw new AppError("انتهت جلسة النموذج. أعد التحقق.", 401);
  const { children, spouses } = await familyOf(personId);
  const input = personToInput(person);
  const motherLink = input.motherName
    ? null
    : await prisma.parentChild.findFirst({
        where: { childId: personId, parentRole: "MOTHER", parent: { isArchived: false } },
        select: { parent: { select: { fullName: true } } },
      });
  return {
    self: {
      id: person.id,
      fullName: person.fullName,
      gender: person.gender,
      nationalIdMasked: maskSensitive(person.nationalId),
      firstName: input.firstName,
      fatherName: input.fatherName,
      grandfatherName: input.grandfatherName,
      familyName: input.familyName,
      motherName: input.motherName,
      linkedMotherName: motherLink?.parent.fullName ?? null,
      birthDate: input.birthDate,
      lifeStatus: input.lifeStatus,
      maritalStatus: input.maritalStatus ?? null,
      deathDate: input.deathDate,
      phone: input.phone,
      whatsapp: input.whatsapp,
      country: input.country,
      districtRegion: input.districtRegion,
      governorate: input.governorate,
      city: input.city,
      neighborhood: input.neighborhood,
      educationLevel: input.educationLevel,
      universitySpecialization: input.universitySpecialization,
      skills: input.skills,
      hobbies: input.hobbies,
    },
    spouses: spouses.map(relativeCard),
    children: children.map(relativeCard),
    mothers: spouses
      .filter((s) => s.gender === "FEMALE")
      .map((s) => ({ id: s.id, firstName: s.firstName, fullName: s.fullName })),
  };
}

async function isSpouse(db: Db, a: string, b: string) {
  const [personAId, personBId] = a < b ? [a, b] : [b, a];
  const row = await db.spouseRelation.findUnique({ where: { personAId_personBId: { personAId, personBId } } });
  return !!row;
}

async function assertOwnRelative(db: Db, subjectId: string, relativeId: string) {
  if (relativeId === subjectId) throw new AppError("لا يمكن تعديل شخص خارج أسرتك", 403);
  const child = await db.parentChild.findFirst({ where: { parentId: subjectId, childId: relativeId }, select: { id: true } });
  if (child) return;
  if (await isSpouse(db, subjectId, relativeId)) return;
  throw new AppError("لا يمكن تعديل شخص خارج أسرتك", 403);
}

function parsePatch(
  schema: { parse(value: unknown): Record<string, unknown> },
  proposed: Record<string, unknown>,
  allowed: readonly string[],
  current: Record<string, unknown>,
) {
  const sent: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(proposed, key)) continue;
    sent[key] = proposed[key] === "" ? null : proposed[key];
  }
  const parsed = schema.parse(sent);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(sent)) out[key] = parsed[key];
  if (typeof out.phone === "string") {
    const err = phoneProblem(out.phone, false);
    if (err) throw new AppError(err, 422);
    out.phone = canonicalPhone(out.phone);
  }
  if (typeof out.nationalId === "string") {
    const err = nationalIdProblem(out.nationalId, false);
    if (err) throw new AppError(err, 422);
    out.nationalId = normalizeNationalId(out.nationalId);
  }
  if (typeof out.birthDate === "string") {
    const err = birthDateProblem(out.birthDate);
    if (err) throw new AppError(err, 422);
  }
  const birth = "birthDate" in out ? out.birthDate : current.birthDate;
  const death = "deathDate" in out ? out.deathDate : current.deathDate;
  if (typeof death === "string") {
    const err = deathDateProblem(death, typeof birth === "string" ? birth : null);
    if (err) throw new AppError(err, 422);
  }
  return out;
}

export async function submitEditRequest(
  personId: string,
  raw: unknown,
  ip: string,
  pendingPhotoId: string | null,
  sessionId?: string | null,
) {
  await assertFormOpen();
  const input = publicSubmitSchema.parse(raw);
  const added = (input.newChildren?.length ?? 0) + (input.newSpouses?.length ?? 0);
  if (added > MAX_NEW_RELATIVES) throw new AppError("الحد الأقصى عشرون قريبًا جديدًا في الطلب", 422);
  const seenRelatives = new Set<string>();
  for (const edit of input.relativesEdits ?? []) {
    if (seenRelatives.has(edit.personId)) throw new AppError("تكرار تعديل القريب في الطلب نفسه", 422);
    seenRelatives.add(edit.personId);
  }

  const person = await prisma.person.findUnique({ where: { id: personId } });
  if (!person || person.isArchived) throw new AppError("انتهت جلسة النموذج. أعد التحقق.", 401);
  const personCurrent = currentMap(person);

  const selfDiff = diffFields(
    personCurrent,
    parsePatch(selfPatchSchema, input.self ?? {}, SELF_FIELDS, personCurrent),
    SELF_FIELDS,
  );
  const relativesEdits: StoredPayload["relativesEdits"] = [];
  for (const edit of input.relativesEdits ?? []) {
    await assertOwnRelative(prisma, personId, edit.personId);
    const relative = await prisma.person.findUnique({ where: { id: edit.personId } });
    if (!relative || relative.isArchived) throw new AppError("القريب غير موجود", 404);
    const proposed = { ...edit.changes };
    if (relative.nationalId) delete proposed.nationalId;
    const relativeCurrent = currentMap(relative);
    const diff = diffFields(
      relativeCurrent,
      parsePatch(relativePatchSchema, proposed, RELATIVE_FIELDS, relativeCurrent),
      RELATIVE_FIELDS,
    );
    if (Object.keys(diff.changes).length) {
      relativesEdits.push({ personId: edit.personId, ...diff });
    }
  }

  for (const child of input.newChildren ?? []) {
    if (child.secondaryParentId) {
      if (!(await isSpouse(prisma, personId, child.secondaryParentId))) {
        throw new AppError("الأم المختارة ليست من أزواج هذا الشخص", 422);
      }
    }
    personCreateSchema.parse({
      firstName: child.firstName,
      gender: child.gender,
      lifeStatus: child.lifeStatus ?? "ALIVE",
      birthDate: child.birthDate ?? null,
      deathDate: child.deathDate ?? null,
      nationalId: child.nationalId ?? null,
      phone: child.phone ?? null,
    });
  }
  for (const spouse of input.newSpouses ?? []) {
    personCreateSchema.parse({
      firstName: spouse.firstName,
      gender: person.gender === "MALE" ? "FEMALE" : "MALE",
      lifeStatus: spouse.lifeStatus ?? "ALIVE",
      birthDate: spouse.birthDate ?? null,
      deathDate: spouse.deathDate ?? null,
      nationalId: spouse.nationalId ?? null,
      phone: spouse.phone ?? null,
    });
  }

  const payload: StoredPayload = {};
  if (Object.keys(selfDiff.changes).length) payload.self = selfDiff;
  if (relativesEdits.length) payload.relativesEdits = relativesEdits;
  if (input.newChildren?.length) payload.newChildren = input.newChildren;
  if (input.newSpouses?.length) payload.newSpouses = input.newSpouses;
  const photoUploadId = pendingPhotoId;
  if (!payload.self && !payload.relativesEdits && !payload.newChildren && !payload.newSpouses && !photoUploadId) {
    throw new AppError("لا توجد تغييرات لإرسالها", 422);
  }

  const today = await getAppToday();
  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Person" WHERE id = ${personId}::uuid FOR UPDATE`;
    const pendingToday = await tx.editRequest.count({
      where: { personId, status: "PENDING", submittedAt: { gte: today } },
    });
    if (pendingToday >= MAX_PENDING_PER_DAY) {
      throw new AppError("لديك طلبات قيد المراجعة كثيرة اليوم. انتظر مراجعتها أو حاول غدًا.", 429);
    }
    const row = await tx.editRequest.create({
      data: {
        personId,
        payload: payload as unknown as Prisma.InputJsonValue,
        photoUploadId,
        ipHash: sha(ip),
      },
    });
    if (sessionId) await tx.publicFormSession.delete({ where: { id: sessionId } });
    return row;
  });
  return { id: created.id, reference: referenceOf(created.id) };
}

export function referenceOf(id: string) {
  return `FT-${id.slice(0, 8).toUpperCase()}`;
}

function genericNewMemberReceipt() {
  return { reference: referenceOf(randomUUID()) };
}

async function pendingNewMemberIdTaken(nationalId: string) {
  const rows = await prisma.editRequest.findMany({
    where: { kind: "NEW_MEMBER", status: "PENDING" },
    select: { payload: true },
  });
  return rows.some((row) => {
    const payload = row.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
    const stored = (payload as { newMember?: { nationalId?: unknown } }).newMember?.nationalId;
    return normalizeNationalId(typeof stored === "string" ? stored : null) === nationalId;
  });
}

/** تسجيل فرد غير موجود. الرد واحد سواء طابق الأب أم لا، وبلا أي بيانات عن الأب. */
export async function submitNewMember(raw: unknown, ip: string) {
  const started = Date.now();
  try {
    await assertFormOpen();
    const input = newMemberSchema.parse(raw);
    const limited = ip === "local"
      ? newMemberLocalLimiter.hit("global")
      : newMemberIpLimiter.hit(`new-member:${ip}`);
    if (limited) throw new AppError("محاولات كثيرة. حاول بعد قليل.", 429);

    const ownId = normalizeNationalId(input.nationalId) ?? "";
    const ownTaken = ownId
      ? await prisma.person.findFirst({ where: { nationalId: ownId }, select: { id: true } })
      : null;
    if (ownTaken) return genericNewMemberReceipt();
    if (ownId && (await pendingNewMemberIdTaken(ownId))) return genericNewMemberReceipt();

    const since = new Date(Date.now() - DAY_MS);
    const pendingDay = await prisma.editRequest.count({
      where: { kind: "NEW_MEMBER", status: "PENDING", submittedAt: { gte: since } },
    });
    if (pendingDay >= MAX_PENDING_NEW_MEMBERS_PER_DAY) {
      console.warn("[public-form] تجاوز سقف طلبات التسجيل المعلّقة خلال 24 ساعة");
      return genericNewMemberReceipt();
    }

    const fatherId = normalizeNationalId(input.fatherNationalId) ?? "";
    const father = fatherId
      ? await prisma.person.findFirst({
          where: { nationalId: fatherId, isArchived: false, gender: "MALE" },
          select: { id: true, nationalId: true },
        })
      : null;
    const fatherMatched = !!father && nationalIdsEqual(fatherId, father.nationalId);
    const { fatherNationalId, ...member } = input;
    const created = await prisma.editRequest.create({
      data: {
        kind: "NEW_MEMBER",
        personId: fatherMatched && father ? father.id : null,
        payload: {
          newMember: member,
          fatherNationalId,
          fatherMatched,
        } as unknown as Prisma.InputJsonValue,
        ipHash: sha(ip),
      },
    });
    return { reference: referenceOf(created.id) };
  } finally {
    await padVerify(started);
  }
}

function asPayload(value: Prisma.JsonValue): StoredPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as StoredPayload;
}

export async function formAdminSummary() {
  await cleanupPublicForm();
  const [pending, approved, rejected, partial, ineligible] = await Promise.all([
    prisma.editRequest.count({ where: { status: "PENDING" } }),
    prisma.editRequest.count({ where: { status: "APPROVED" } }),
    prisma.editRequest.count({ where: { status: "REJECTED" } }),
    prisma.editRequest.count({ where: { status: "PARTIAL" } }),
    prisma.person.count({
      where: {
        isArchived: false,
        OR: [
          { nationalId: null },
          { birthDate: null },
          {
            AND: [
              { OR: [{ motherName: null }, { motherName: "" }] },
              { asChildLinks: { none: { parentRole: "MOTHER" } } },
            ],
          },
        ],
      },
    }),
  ]);
  const settings = await getSettings();
  return {
    pending,
    approved,
    rejected,
    partial,
    ineligible,
    enabled: settings.publicFormEnabled,
    message: settings.publicFormMessage,
  };
}

export async function listEditRequests(opts: { status?: string; q?: string }) {
  const status = opts.status && ["PENDING", "APPROVED", "REJECTED", "PARTIAL"].includes(opts.status)
    ? opts.status
    : undefined;
  const q = opts.q?.trim();
  return prisma.editRequest.findMany({
    where: {
      ...(status ? { status: status as "PENDING" } : {}),
      ...(q
        ? {
            OR: [
              {
                person: {
                  is: {
                    OR: [
                      { fullName: { contains: q, mode: "insensitive" } },
                      { firstName: { contains: q, mode: "insensitive" } },
                    ],
                  },
                },
              },
              { payload: { path: ["newMember", "firstName"], string_contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { submittedAt: "desc" },
    take: 200,
    include: { person: { select: { id: true, fullName: true, firstName: true } } },
  });
}

function showField(
  field: string,
  value: string | null | undefined,
  gender?: "MALE" | "FEMALE" | null,
) {
  if (!value) return null;
  if (field === "lifeStatus") return value === "DECEASED" ? "متوفى" : "حي";
  if (field === "maritalStatus") {
    if (value !== "SINGLE" && value !== "MARRIED" && value !== "DIVORCED" && value !== "WIDOWED") return value;
    return maritalStatusLabel(value, gender);
  }
  if (field === "educationLevel") return EDUCATION_LABELS[value as keyof typeof EDUCATION_LABELS] ?? value;
  return value;
}

function fieldRows(
  changes: Record<string, string | null>,
  before: Record<string, string | null>,
  current: Record<string, unknown>,
  gender?: "MALE" | "FEMALE" | null,
) {
  return Object.keys(changes).map((field) => ({
    field,
    label: FIELD_LABELS[field] ?? field,
    before: showField(field, before[field], gender),
    after: showField(field, changes[field], gender),
    current: showField(field, current[field] == null || current[field] === "" ? null : String(current[field]), gender),
    stale: valuesStale({ [field]: before[field] }, current),
  }));
}

function bestMotherId(
  motherName: string,
  spouses: { id: string; fullName: string; firstName: string | null }[],
) {
  let best: { id: string; score: number } | null = null;
  for (const spouse of spouses) {
    let score = 0;
    if (motherNameMatches(motherName, spouse.fullName, spouse.firstName)) score += 2;
    if (motherNameMatches(motherName, spouse.firstName, null)) score += 1;
    if (score > (best?.score ?? 0)) best = { id: spouse.id, score };
  }
  return best && best.score > 0 ? best.id : null;
}

async function newMemberDetail(payload: StoredPayload, fatherId: string | null) {
  const member = payload.newMember!;
  const lines: { label: string; value: string }[] = [
    { label: "الاسم الأول", value: member.firstName },
    { label: "اسم الأب", value: member.fatherName ?? "" },
    { label: "اسم الجد", value: member.grandfatherName ?? "" },
  ];
  if (member.familyName) lines.push({ label: "العائلة", value: member.familyName });
  lines.push(
    { label: "الجنس", value: member.gender === "FEMALE" ? "أنثى" : "ذكر" },
    { label: "تاريخ الميلاد", value: member.birthDate },
    { label: "رقم الهوية", value: member.nationalId },
    { label: "اسم الأم", value: member.motherName },
    { label: "رقم هوية الأب", value: payload.fatherNationalId ?? "" },
    { label: "الهاتف", value: member.phone },
    { label: "الحالة", value: member.lifeStatus === "DECEASED" ? "متوفى" : "حي" },
  );
  if (member.lifeStatus === "DECEASED" && member.deathDate) lines.push({ label: "تاريخ الوفاة", value: member.deathDate });
  if (member.maritalStatus) lines.push({ label: "الحالة الاجتماعية", value: maritalStatusLabel(member.maritalStatus, member.gender) });
  if (member.educationLevel) {
    lines.push({ label: FIELD_LABELS.educationLevel ?? "آخر شهادة", value: EDUCATION_LABELS[member.educationLevel] ?? member.educationLevel });
  }
  for (const key of ["whatsapp", "country", "districtRegion", "governorate", "city", "neighborhood", "universitySpecialization", "skills", "hobbies"] as const) {
    const value = member[key];
    if (value) lines.push({ label: FIELD_LABELS[key] ?? key, value });
  }
  let father: { id: string; fullName: string } | null = null;
  let matchedFather: { firstName: string | null; fatherName: string | null } | null = null;
  let spouses: { id: string; fullName: string }[] = [];
  let suggestedMotherId: string | null = null;
  if (payload.fatherMatched && fatherId) {
    const person = await prisma.person.findUnique({
      where: { id: fatherId },
      select: { id: true, fullName: true, firstName: true, fatherName: true, gender: true, isArchived: true },
    });
    if (person && !person.isArchived && person.gender === "MALE") {
      father = { id: person.id, fullName: person.fullName };
      matchedFather = person;
      const family = await familyOf(fatherId);
      const mothers = family.spouses.filter((s) => s.gender === "FEMALE");
      spouses = mothers.map((s) => ({ id: s.id, fullName: s.fullName }));
      suggestedMotherId = bestMotherId(member.motherName, mothers);
    }
  }
  return {
    lines,
    fatherMatched: !!father,
    father,
    nameMismatch: typedFatherMismatch(member.fatherName, member.grandfatherName, matchedFather),
    spouses,
    suggestedMotherId,
  };
}

export async function getEditRequestDetail(id: string) {
  const row = await prisma.editRequest.findUnique({
    where: { id },
    include: { person: true },
  });
  if (!row) throw new AppError("الطلب غير موجود", 404);
  const payload = asPayload(row.payload);
  const selfRows = payload.self && row.person
    ? fieldRows(payload.self.changes, payload.self.before, currentMap(row.person), row.person.gender)
    : [];
  const relatives = [];
  for (const edit of payload.relativesEdits ?? []) {
    const relative = await prisma.person.findUnique({ where: { id: edit.personId } });
    relatives.push({
      personId: edit.personId,
      fullName: relative?.fullName ?? "شخص محذوف",
      missing: !relative,
      fields: relative ? fieldRows(edit.changes, edit.before, currentMap(relative), relative.gender) : [],
    });
  }
  const stale = selfRows.some((f) => f.stale) || relatives.some((r) => r.fields.some((f) => f.stale));
  const newMemberView = payload.newMember ? await newMemberDetail(payload, row.personId) : null;
  const heading = payload.newMember
    ? `تسجيل فرد جديد: ${payload.newMember.firstName}`
    : row.person?.fullName ?? "شخص محذوف";
  return {
    id: row.id,
    kind: row.kind,
    reference: referenceOf(row.id),
    status: row.status,
    submittedAt: row.submittedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
    person: {
      id: row.person?.id ?? "",
      fullName: heading,
      gender: payload.newMember?.gender ?? row.person?.gender ?? null,
    },
    newMember: newMemberView,
    stale,
    self: selfRows,
    relatives,
    newChildren: await Promise.all(
      (payload.newChildren ?? []).map(async (child) => ({
        ...child,
        motherName: child.secondaryParentId
          ? (await prisma.person.findUnique({ where: { id: child.secondaryParentId }, select: { fullName: true } }))
              ?.fullName ?? null
          : null,
      })),
    ),
    newSpouses: payload.newSpouses ?? [],
    hasPhoto: !!row.photoUploadId,
  };
}

function selectedOrAll<T>(explicit: T[] | undefined, all: T[]): T[] {
  return explicit ?? all;
}

async function approveNewMember(
  id: string,
  payload: StoredPayload,
  fatherPersonId: string | null,
  reviewerUserId: string,
  note: string | null,
  motherId: string | null,
) {
  if (!payload.fatherMatched || !fatherPersonId || !payload.newMember) {
    throw new AppError("لم يُعثر على الأب برقم الهوية", 422);
  }
  const member = payload.newMember;
  const ownId = normalizeNationalId(member.nationalId) ?? "";
  await prisma.$transaction(async (tx) => {
    const father = await tx.person.findUnique({ where: { id: fatherPersonId } });
    if (!father || father.isArchived || father.gender !== "MALE") {
      throw new AppError("الأب لم يعد متاحًا. لا يمكن اعتماد التسجيل.", 422);
    }
    if (ownId) {
      const taken = await tx.person.findFirst({ where: { nationalId: ownId }, select: { id: true } });
      if (taken) throw new AppError("رقم الهوية مستخدم بالفعل", 422);
    }
    let other: { firstName: string | null; fatherName: string | null; familyName: string | null; gender: "MALE" | "FEMALE"; isArchived: boolean } | null = null;
    if (motherId) {
      if (!(await isSpouse(tx, father.id, motherId))) {
        throw new AppError("الأم المختارة ليست من أزواج هذا الشخص", 422);
      }
      other = await tx.person.findUnique({
        where: { id: motherId },
        select: { firstName: true, fatherName: true, familyName: true, gender: true, isArchived: true },
      });
      if (!other || other.gender !== "FEMALE") throw new AppError("جنس الوالد الثاني لا يطابق الدور", 422);
      if (other.isArchived) throw new AppError("الأم المختارة غير متاحة", 422);
    }
    const names = inheritedChildNames(father, other);
    const created = await createChildOf(
      father.id,
      personCreateSchema.parse({
        firstName: member.firstName,
        gender: member.gender,
        lifeStatus: member.lifeStatus,
        birthDate: member.birthDate,
        deathDate: member.deathDate ?? null,
        nationalId: member.nationalId,
        phone: member.phone,
        whatsapp: member.whatsapp ?? null,
        country: member.country ?? null,
        districtRegion: member.districtRegion ?? null,
        governorate: member.governorate ?? null,
        city: member.city ?? null,
        neighborhood: member.neighborhood ?? null,
        educationLevel: member.educationLevel ?? null,
        universitySpecialization: member.universitySpecialization ?? null,
        skills: member.skills ?? null,
        hobbies: member.hobbies ?? null,
        fatherName: names.fatherName ?? null,
        grandfatherName: names.grandfatherName ?? null,
        familyName: names.familyName ?? null,
        motherName: names.motherName ?? member.motherName,
        maritalStatus: member.maritalStatus ?? null,
      }),
      tx,
    );
    if (motherId && other) {
      await linkParentChild(tx, motherId, created.id, parentRoleFromGender(other.gender));
      await recomputeKunyaFor(motherId, tx);
    }
    const claimed = await tx.editRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "APPROVED", reviewedAt: new Date(), reviewerUserId, reviewNote: note },
    });
    if (claimed.count !== 1) throw new AppError("هذا الطلب رُوجع مسبقًا", 409);
  }, { timeout: 20_000 });
  await recordAudit({
    actorUserId: reviewerUserId,
    action: "اعتماد طلب تحديث",
    entityType: "editRequest",
    entityId: id,
    summary: "اعتُمد تسجيل فرد جديد من النموذج العام",
  });
  return { status: "APPROVED" as const };
}

function inheritedChildNames(
  subject: { gender: string; firstName: string | null; fatherName: string | null; familyName: string | null },
  other: { gender: string; firstName: string | null; fatherName: string | null; familyName: string | null } | null,
) {
  const father = subject.gender === "MALE" ? subject : other?.gender === "MALE" ? other : null;
  const mother = subject.gender === "FEMALE" ? subject : other?.gender === "FEMALE" ? other : null;
  const shared = father
    ? deriveChildNameDefaults(father)
    : { fatherName: null, grandfatherName: null, familyName: normalizeNamePart(subject.familyName) };
  return {
    fatherName: shared.fatherName,
    grandfatherName: shared.grandfatherName,
    familyName: shared.familyName,
    motherName: mother ? normalizeNamePart(mother.firstName) : null,
  };
}

export async function reviewEditRequest(id: string, reviewerUserId: string, raw: unknown) {
  const decision = reviewSchema.parse(raw);
  const row = await prisma.editRequest.findUnique({ where: { id }, include: { person: true } });
  if (!row) throw new AppError("الطلب غير موجود", 404);
  if (row.status !== "PENDING") throw new AppError("هذا الطلب رُوجع مسبقًا", 409);
  const payload = asPayload(row.payload);
  const note = decision.note?.trim() || null;

  if (decision.action === "reject") {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.editRequest.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "REJECTED", reviewedAt: new Date(), reviewerUserId, reviewNote: note },
      });
      if (claimed.count !== 1) throw new AppError("هذا الطلب رُوجع مسبقًا", 409);
    });
    if (row.photoUploadId) await deletePendingPhoto(row.photoUploadId);
    await recordAudit({
      actorUserId: reviewerUserId,
      action: "رفض طلب تحديث",
      entityType: "editRequest",
      entityId: id,
      summary: "رُفض طلب تحديث من النموذج العام",
    });
    return { status: "REJECTED" as const };
  }

  if (row.kind === "NEW_MEMBER") {
    return approveNewMember(id, payload, row.personId, reviewerUserId, note, decision.motherId ?? null);
  }
  const subjectId = row.personId;
  if (!row.person || !subjectId) throw new AppError("الشخص غير موجود", 404);

  const explicit =
    decision.selfFields !== undefined ||
    decision.relatives !== undefined ||
    decision.newChildIndexes !== undefined ||
    decision.newSpouseIndexes !== undefined ||
    decision.photo !== undefined;
  const selfKeys = explicit
    ? (decision.selfFields ?? []).filter((k) => payload.self?.changes && k in payload.self.changes)
    : Object.keys(payload.self?.changes ?? {});
  const relativePlan = (payload.relativesEdits ?? []).map((edit) => {
    const chosen = explicit
      ? decision.relatives?.find((r) => r.personId === edit.personId)?.fields ?? []
      : Object.keys(edit.changes);
    return { edit, fields: chosen.filter((k) => k in edit.changes) };
  }).filter((item) => item.fields.length);
  const childIndexes = selectedOrAll(
    explicit ? decision.newChildIndexes ?? [] : undefined,
    (payload.newChildren ?? []).map((_, i) => i),
  ).filter((i) => i < (payload.newChildren?.length ?? 0));
  const spouseIndexes = selectedOrAll(
    explicit ? decision.newSpouseIndexes ?? [] : undefined,
    (payload.newSpouses ?? []).map((_, i) => i),
  ).filter((i) => i < (payload.newSpouses?.length ?? 0));
  // الصورة تُعتمد فقط إذا طلب المراجع ذلك صراحةً ووُجد مرفق.
  const wantPhoto = !!decision.photo && !!row.photoUploadId;

  const total =
    selfKeys.length + relativePlan.reduce((n, r) => n + r.fields.length, 0) + childIndexes.length + spouseIndexes.length + (wantPhoto ? 1 : 0);
  if (!total) throw new AppError("لم يُحدَّد شيء للاعتماد", 422);

  let promoted: string | null = null;
  let photoMissing = false;
  if (wantPhoto && row.photoUploadId) {
    promoted = await promotePendingPhoto(row.photoUploadId);
    photoMissing = !promoted;
  }
  const appliedPhoto = !!promoted;
  const everything =
    selfKeys.length === Object.keys(payload.self?.changes ?? {}).length &&
    (payload.relativesEdits ?? []).every((edit) => {
      const plan = relativePlan.find((r) => r.edit.personId === edit.personId);
      return plan && plan.fields.length === Object.keys(edit.changes).length;
    }) &&
    childIndexes.length === (payload.newChildren?.length ?? 0) &&
    spouseIndexes.length === (payload.newSpouses?.length ?? 0) &&
    appliedPhoto === !!row.photoUploadId;
  const reviewNote = [note, photoMissing ? PHOTO_MISSING : null].filter(Boolean).join(" — ") || null;

  let oldPhoto: string | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.editRequest.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: everything ? "APPROVED" : "PARTIAL",
          reviewedAt: new Date(),
          reviewerUserId,
          reviewNote,
        },
      });
      if (claimed.count !== 1) throw new AppError("هذا الطلب رُوجع مسبقًا", 409);
      if (selfKeys.length && payload.self) {
        const subject = await tx.person.findUnique({ where: { id: subjectId } });
        if (!subject) throw new AppError("الشخص غير موجود", 404);
        const merged = { ...personToInput(subject) } as Record<string, unknown>;
        delete merged.maritalStatus;
        for (const key of selfKeys) merged[key] = payload.self.changes[key];
        await updatePerson(subject.id, personCreateSchema.parse(merged), tx);
      }
      if (promoted) {
        const subject = await tx.person.findUnique({ where: { id: subjectId }, select: { photoId: true } });
        oldPhoto = subject?.photoId ?? null;
        await tx.person.update({ where: { id: subjectId }, data: { photoId: promoted } });
      }
      for (const item of relativePlan) {
        await assertOwnRelative(tx, subjectId, item.edit.personId);
        const relative = await tx.person.findUnique({ where: { id: item.edit.personId } });
        if (!relative) throw new AppError("القريب غير موجود", 404);
        const merged = { ...personToInput(relative) } as Record<string, unknown>;
        delete merged.maritalStatus;
        for (const key of item.fields) {
          if (key === "nationalId" && relative.nationalId) continue;
          merged[key] = item.edit.changes[key];
        }
        await updatePerson(relative.id, personCreateSchema.parse(merged), tx);
      }
      const subject = await tx.person.findUnique({ where: { id: subjectId } });
      if (!subject) throw new AppError("الشخص غير موجود", 404);
      for (const index of childIndexes) {
        const child = payload.newChildren![index]!;
        const named = child as typeof child & {
          fatherName?: string | null;
          grandfatherName?: string | null;
          familyName?: string | null;
          motherName?: string | null;
        };
        const motherId = child.secondaryParentId ?? null;
        const other = motherId
          ? await tx.person.findUnique({
              where: { id: motherId },
              select: { firstName: true, fatherName: true, familyName: true, gender: true },
            })
          : null;
        if (motherId) {
          if (!(await isSpouse(tx, subject.id, motherId))) {
            throw new AppError("الأم المختارة ليست من أزواج هذا الشخص", 422);
          }
          const expected = parentRoleFromGender(subject.gender) === "FATHER" ? "FEMALE" : "MALE";
          if (!other || other.gender !== expected) throw new AppError("جنس الوالد الثاني لا يطابق الدور", 422);
        }
        const names = inheritedChildNames(subject, other);
        const created = await createChildOf(
          subject.id,
          personCreateSchema.parse({
            firstName: child.firstName,
            gender: child.gender,
            lifeStatus: child.lifeStatus ?? "ALIVE",
            birthDate: child.birthDate ?? null,
            deathDate: child.deathDate ?? null,
            nationalId: child.nationalId ?? null,
            phone: child.phone ?? null,
            fatherName: named.fatherName ?? names.fatherName ?? null,
            grandfatherName: named.grandfatherName ?? names.grandfatherName ?? null,
            familyName: named.familyName ?? names.familyName ?? null,
            motherName: named.motherName ?? names.motherName ?? null,
          }),
          tx,
        );
        if (motherId && other) {
          const role = parentRoleFromGender(other.gender);
          await linkParentChild(tx, motherId, created.id, role);
          await recomputeKunyaFor(motherId, tx);
        }
      }
      for (const index of spouseIndexes) {
        const spouse = payload.newSpouses![index]!;
        const named = spouse as typeof spouse & { familyName?: string | null };
        await createSpouseOf(
          subject.id,
          personCreateSchema.parse({
            firstName: spouse.firstName,
            gender: subject.gender === "MALE" ? "FEMALE" : "MALE",
            lifeStatus: spouse.lifeStatus ?? "ALIVE",
            birthDate: spouse.birthDate ?? null,
            deathDate: spouse.deathDate ?? null,
            nationalId: spouse.nationalId ?? null,
            phone: spouse.phone ?? null,
            familyName: named.familyName ?? normalizeNamePart(subject.familyName) ?? null,
          }),
          tx,
        );
      }
    }, { timeout: 20_000 });
  } catch (error) {
    if (promoted) await deletePhoto(promoted).catch(() => {});
    throw error;
  }
  if (oldPhoto) await deletePhoto(oldPhoto).catch(() => {});
  if (row.photoUploadId) await deletePendingPhoto(row.photoUploadId);
  await recordAudit({
    actorUserId: reviewerUserId,
    action: everything ? "اعتماد طلب تحديث" : "اعتماد جزئي لطلب تحديث",
    entityType: "editRequest",
    entityId: id,
    summary: everything ? "اعتُمد طلب تحديث من النموذج العام" : "اعتُمد جزء من طلب تحديث من النموذج العام",
  });
  return { status: everything ? "APPROVED" as const : "PARTIAL" as const };
}

export function formClientIp(headers: Headers) {
  return clientIp(headers);
}

export async function attachPendingPhoto(sessionId: string, photoId: string) {
  const session = await prisma.publicFormSession.findUnique({ where: { id: sessionId } });
  if (!session) throw new AppError("انتهت جلسة النموذج. أعد التحقق.", 401);
  const updated = await prisma.publicFormSession.updateMany({
    where: { id: sessionId, photoUploads: { lt: MAX_SESSION_PHOTOS } },
    data: { pendingPhotoId: photoId, photoUploads: { increment: 1 } },
  });
  if (updated.count !== 1) {
    const still = await prisma.publicFormSession.findUnique({ where: { id: sessionId }, select: { id: true } });
    if (!still) throw new AppError("انتهت جلسة النموذج. أعد التحقق.", 401);
    throw new AppError("تجاوزت حد رفع الصور في هذه الجلسة", 429);
  }
  if (session.pendingPhotoId && session.pendingPhotoId !== photoId) {
    await deletePendingPhoto(session.pendingPhotoId);
  }
}
