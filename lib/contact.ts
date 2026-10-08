import { z } from "zod";
import { normalizeDigits, normalizeNationalId } from "./arabic";

export const NATIONAL_ID_MESSAGE = "رقم الهوية يجب أن يكون 9 أرقام";
export const PHONE_MESSAGE = "رقم الهاتف يجب أن يكون من 9 إلى 15 رقمًا";
export const BIRTH_FUTURE_MESSAGE = "تاريخ الميلاد لا يمكن أن يكون في المستقبل";
export const DEATH_FUTURE_MESSAGE = "تاريخ الوفاة لا يمكن أن يكون في المستقبل";
export const DEATH_BEFORE_BIRTH_MESSAGE = "تاريخ الوفاة لا يمكن أن يسبق تاريخ الميلاد";

export function isoToday(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** رقم هوية فلسطيني: 9 أرقام بعد تحويل الأرقام العربية-الهندية. الفارغ مسموح إن لم يكن مطلوبًا. */
export function nationalIdProblem(value: string | null | undefined, required: boolean): string | null {
  const normalized = normalizeNationalId(value);
  if (!normalized) return required ? NATIONAL_ID_MESSAGE : null;
  return /^\d{9}$/.test(normalized) ? null : NATIONAL_ID_MESSAGE;
}

/** هاتف: أرقام فقط بعد التطبيع، مع + اختياري في البداية، وطول 9–15 رقمًا. */
export function canonicalPhone(value: string | null | undefined): string | null {
  if (value == null) return null;
  const compact = normalizeDigits(value).trim();
  if (!compact) return null;
  const match = compact.match(/^(\+)?(\d+)$/);
  if (!match) return null;
  if (match[2]!.length < 9 || match[2]!.length > 15) return null;
  return `${match[1] ?? ""}${match[2]}`;
}

export function phoneProblem(value: string | null | undefined, required: boolean): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return required ? PHONE_MESSAGE : null;
  return canonicalPhone(raw) ? null : PHONE_MESSAGE;
}

export function birthDateProblem(value: string | null | undefined, now = new Date()): string | null {
  if (!value) return null;
  return value > isoToday(now) ? BIRTH_FUTURE_MESSAGE : null;
}

export function deathDateProblem(
  death: string | null | undefined,
  birth: string | null | undefined,
  now = new Date(),
): string | null {
  if (!death) return null;
  if (death > isoToday(now)) return DEATH_FUTURE_MESSAGE;
  if (birth && death < birth) return DEATH_BEFORE_BIRTH_MESSAGE;
  return null;
}

export const requiredNationalIdField = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const err = nationalIdProblem(value, true);
    if (err) ctx.addIssue({ code: "custom", message: err });
  })
  .transform((value) => normalizeNationalId(value) ?? "");

export const optionalNationalIdField = z
  .string()
  .trim()
  .max(40)
  .optional()
  .nullable()
  .superRefine((value, ctx) => {
    if (value == null || value === "") return;
    const err = nationalIdProblem(value, false);
    if (err) ctx.addIssue({ code: "custom", message: err });
  })
  .transform((value) => (value ? normalizeNationalId(value) : null));

export const requiredPhoneField = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const err = phoneProblem(value, true);
    if (err) ctx.addIssue({ code: "custom", message: err });
  })
  .transform((value) => canonicalPhone(value) ?? "");

export const optionalPhoneField = z
  .string()
  .trim()
  .max(40)
  .optional()
  .nullable()
  .superRefine((value, ctx) => {
    if (value == null || value === "") return;
    const err = phoneProblem(value, false);
    if (err) ctx.addIssue({ code: "custom", message: err });
  })
  .transform((value) => (value ? canonicalPhone(value) : null));

export function optionalDraftErrors(row: {
  nationalId?: string | null;
  phone?: string | null;
  birthDate?: string | null;
  deathDate?: string | null;
}): Record<string, string> {
  const out: Record<string, string> = {};
  const id = nationalIdProblem(row.nationalId, false);
  if (id) out.nationalId = id;
  const phone = phoneProblem(row.phone, false);
  if (phone) out.phone = phone;
  const birth = birthDateProblem(row.birthDate);
  if (birth) out.birthDate = birth;
  const death = deathDateProblem(row.deathDate, row.birthDate);
  if (death) out.deathDate = death;
  return out;
}
