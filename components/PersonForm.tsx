"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea, FieldError } from "@/components/ui/Field";
import { EDUCATION_LABELS, EDUCATION_LEVELS, type EducationLevelValue } from "@/lib/education";
import { maritalStatusLabel } from "@/lib/marital";
import { nationalIdProblem, phoneProblem } from "@/lib/contact";
import { normalizeNationalId } from "@/lib/arabic";

export interface PersonFormValues {
  firstName: string;
  fatherName: string;
  grandfatherName: string;
  motherName: string;
  familyName: string;
  gender: "MALE" | "FEMALE";
  nationalId: string;
  birthDate: string;
  lifeStatus: "ALIVE" | "DECEASED";
  maritalStatus: "" | "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED";
  deathDate: string;
  phone: string;
  whatsapp: string;
  residence: string;
  country: string;
  districtRegion: string;
  governorate: string;
  city: string;
  neighborhood: string;
  kunya: string;
  kunyaMode: "AUTO" | "MANUAL";
  educationLevel: EducationLevelValue | "";
  universitySpecialization: string;
  skills: string;
  hobbies: string;
  notes: string;
}

const empty: PersonFormValues = {
  firstName: "",
  fatherName: "",
  grandfatherName: "",
  motherName: "",
  familyName: "",
  gender: "MALE",
  nationalId: "",
  birthDate: "",
  lifeStatus: "ALIVE",
  maritalStatus: "",
  deathDate: "",
  phone: "",
  whatsapp: "",
  residence: "",
  country: "",
  districtRegion: "",
  governorate: "",
  city: "",
  neighborhood: "",
  kunya: "",
  kunyaMode: "AUTO",
  educationLevel: "",
  universitySpecialization: "",
  skills: "",
  hobbies: "",
  notes: "",
};

export interface PersonPayload {
  firstName: string;
  fatherName: string | null;
  grandfatherName: string | null;
  motherName?: string | null;
  familyName: string | null;
  gender: "MALE" | "FEMALE";
  nationalId: string | null;
  birthDate: string | null;
  lifeStatus: "ALIVE" | "DECEASED";
  maritalStatus?: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED" | null;
  deathDate: string | null;
  phone: string | null;
  whatsapp: string | null;
  residence: string | null;
  country: string | null;
  districtRegion: string | null;
  governorate: string | null;
  city: string | null;
  neighborhood: string | null;
  kunya: string | null;
  kunyaMode: "AUTO" | "MANUAL";
  educationLevel: EducationLevelValue | null;
  universitySpecialization: string | null;
  skills: string | null;
  hobbies: string | null;
  notes: string | null;
}

export function toPayload(
  v: PersonFormValues,
  opts?: { includeMarital?: boolean; omitKeys?: ("motherName")[] },
): PersonPayload {
  const t = (s: string) => s.replace(/\s+/g, " ").trim();
  const orNull = (s: string) => (t(s).length > 0 ? t(s) : null);
  const payload: PersonPayload = {
    firstName: t(v.firstName),
    fatherName: orNull(v.fatherName),
    grandfatherName: orNull(v.grandfatherName),
    motherName: orNull(v.motherName),
    familyName: orNull(v.familyName),
    gender: v.gender,
    nationalId: orNull(v.nationalId),
    birthDate: v.birthDate || null,
    lifeStatus: v.lifeStatus,
    ...(opts?.includeMarital ? { maritalStatus: v.maritalStatus || null } : {}),
    deathDate: v.lifeStatus === "DECEASED" ? v.deathDate || null : null,
    phone: orNull(v.phone),
    whatsapp: orNull(v.whatsapp),
    residence: orNull(v.residence),
    country: orNull(v.country),
    districtRegion: orNull(v.districtRegion),
    governorate: orNull(v.governorate),
    city: orNull(v.city),
    neighborhood: orNull(v.neighborhood),
    kunya: orNull(v.kunya),
    kunyaMode: v.kunyaMode,
    educationLevel: v.educationLevel || null,
    universitySpecialization: orNull(v.universitySpecialization),
    skills: orNull(v.skills),
    hobbies: orNull(v.hobbies),
    notes: orNull(v.notes),
  };
  if (opts?.omitKeys?.includes("motherName")) delete payload.motherName;
  return payload;
}

/**
 * حقل اسم مستقلّ بهوية ثابتة على مستوى الوحدة.
 * تعريفه خارج PersonForm ضروري: لو عُرّف داخل المكوّن لأُعيد إنشاؤه في كل render
 * (مع كل ضغطة مفتاح) فيعيد React تركيب الـinput ويفقد التركيز — وهو سبب الـbug.
 */
function NameField({
  id,
  label,
  value,
  onChange,
  required,
  autoFocus,
  isAuto,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  required?: boolean;
  autoFocus?: boolean;
  isAuto?: boolean;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <Label htmlFor={id} required={required}>
          {label}
        </Label>
        {isAuto && (
          <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] text-brand-600">
            تلقائي
          </span>
        )}
      </div>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        autoFocus={autoFocus}
        enterKeyHint="next"
      />
    </div>
  );
}

interface Props {
  initial?: Partial<PersonFormValues>;
  /** مفاتيح الحقول المعبّأة تلقائيًا من الأب (تظهر "تلقائي" حتى يعدّلها المستخدم). */
  autofilledKeys?: Array<keyof PersonFormValues>;
  genderLocked?: boolean;
  /** ملاحظة تظهر أعلى النموذج (مثل الاسم القديم أو اقتراح الأب). */
  hint?: React.ReactNode;
  submitLabel?: string;
  /** حقول التعبئة التلقائية التي لم يمسّها المدير لا تُكتب (مثل اسم الأم المرتبطة). */
  dropUntouchedAuto?: boolean;
  onSubmit: (payload: PersonPayload) => Promise<void>;
  onCancel?: () => void;
}

export function PersonForm({
  initial,
  autofilledKeys = [],
  genderLocked,
  hint,
  submitLabel = "حفظ",
  dropUntouchedAuto = false,
  onSubmit,
  onCancel,
}: Props) {
  const [v, setV] = useState<PersonFormValues>({ ...empty, ...initial });
  const [maritalDirty, setMaritalDirty] = useState(false);
  const [auto, setAuto] = useState<Set<string>>(new Set(autofilledKeys as string[]));
  const [error, setError] = useState<string | null>(null);
  const [idError, setIdError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function set<K extends keyof PersonFormValues>(k: K, val: PersonFormValues[K]) {
    setV((prev) => ({ ...prev, [k]: val }));
    if (auto.has(k as string)) {
      setAuto((prev) => {
        const n = new Set(prev);
        n.delete(k as string);
        return n;
      });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (v.firstName.trim().length < 1) {
      setError("الاسم مطلوب");
      return;
    }
    const nextId = normalizeNationalId(v.nationalId) ?? "";
    const prevId = normalizeNationalId(initial?.nationalId) ?? "";
    const idProblem = nextId !== prevId ? nationalIdProblem(v.nationalId, false) : null;
    const phoneProblemText = v.phone.trim() !== (initial?.phone ?? "").trim() ? phoneProblem(v.phone, false) : null;
    setIdError(idProblem);
    setPhoneError(phoneProblemText);
    if (idProblem || phoneProblemText) return;
    if (
      v.birthDate &&
      v.lifeStatus === "DECEASED" &&
      v.deathDate &&
      v.deathDate < v.birthDate
    ) {
      setError("تاريخ الوفاة لا يمكن أن يسبق تاريخ الميلاد");
      return;
    }
    setLoading(true);
    try {
      const omitKeys: ("motherName")[] = dropUntouchedAuto && auto.has("motherName") ? ["motherName"] : [];
      await onSubmit(toPayload(v, { includeMarital: maritalDirty, omitKeys }));
    } catch (err) {
      setError((err as Error).message || "تعذّر الحفظ");
    } finally {
      setLoading(false);
    }
  }

  // Enter في حقل نصي ينتقل للحقل التالي (لا يحفظ النموذج بالخطأ على الجوال)؛
  // في آخر حقل يبقى السلوك الافتراضي (الحفظ).
  function onKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    // الأجهزة اللمسية فقط؛ على سطح المكتب يبقى Enter يحفظ كما كان
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || ["checkbox", "radio", "submit", "button"].includes(t.type)) return;
    const fields = [
      ...e.currentTarget.querySelectorAll<HTMLElement>(
        "input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled])",
      ),
    ];
    const i = fields.indexOf(t);
    if (i >= 0 && i < fields.length - 1) {
      e.preventDefault();
      fields[i + 1]!.focus();
    }
  }

  return (
    <form onSubmit={submit} onKeyDown={onKeyDown} className="space-y-4" noValidate>
      {hint && (
        <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-muted)]">
          {hint}
        </div>
      )}

      {/* أجزاء الاسم */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NameField
          id="firstName"
          label="الاسم"
          required
          autoFocus
          value={v.firstName}
          isAuto={auto.has("firstName")}
          onChange={(val) => set("firstName", val)}
        />
        <NameField
          id="fatherName"
          label="الأب"
          value={v.fatherName}
          isAuto={auto.has("fatherName")}
          onChange={(val) => set("fatherName", val)}
        />
        <NameField
          id="grandfatherName"
          label="الجد"
          value={v.grandfatherName}
          isAuto={auto.has("grandfatherName")}
          onChange={(val) => set("grandfatherName", val)}
        />
        <NameField
          id="familyName"
          label="العائلة"
          value={v.familyName}
          isAuto={auto.has("familyName")}
          onChange={(val) => set("familyName", val)}
        />
      </div>

      <NameField
        id="motherName"
        label="اسم الأم"
        value={v.motherName}
        isAuto={auto.has("motherName")}
        onChange={(val) => set("motherName", val)}
      />

      <div>
        <Label required>الجنس</Label>
        <div className="flex gap-2">
          {(["MALE", "FEMALE"] as const).map((g) => (
            <button
              key={g}
              type="button"
              disabled={genderLocked}
              onClick={() => set("gender", g)}
              className={
                "flex-1 rounded-xl border px-3 py-2.5 text-sm transition " +
                (v.gender === g
                  ? "border-brand-500 bg-brand-50 text-brand-700"
                  : "hover:bg-[var(--surface-2)]") +
                (genderLocked ? " opacity-70" : "")
              }
            >
              {g === "MALE" ? "ذكر" : "أنثى"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="birthDate">تاريخ الميلاد</Label>
          <Input
            id="birthDate"
            type="date"
            value={v.birthDate}
            onChange={(e) => set("birthDate", e.target.value)}
            className="ltr-nums"
          />
        </div>
        <div>
          <Label htmlFor="nationalId">رقم الهوية</Label>
          <Input
            id="nationalId"
            value={v.nationalId}
            onChange={(e) => { setIdError(null); set("nationalId", e.target.value); }}
            onBlur={() => {
              const nextId = normalizeNationalId(v.nationalId) ?? "";
              const prevId = normalizeNationalId(initial?.nationalId) ?? "";
              setIdError(nextId !== prevId ? nationalIdProblem(v.nationalId, false) : null);
            }}
            className="ltr-nums"
            dir="ltr"
            inputMode="numeric"
            aria-invalid={!!idError}
          />
          {idError && <p className="mt-1 text-xs text-red-600">{idError}</p>}
        </div>
      </div>

      <div>
        <Label>الحالة</Label>
        <div className="flex gap-2">
          {(["ALIVE", "DECEASED"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => set("lifeStatus", s)}
              className={
                "flex-1 rounded-xl border px-3 py-2.5 text-sm transition " +
                (v.lifeStatus === s
                  ? "border-brand-500 bg-brand-50 text-brand-700"
                  : "hover:bg-[var(--surface-2)]")
              }
            >
              {s === "ALIVE" ? "حيّ" : "متوفى"}
            </button>
          ))}
        </div>
      </div>

      <div>
        <Label htmlFor="maritalStatus">الحالة الاجتماعية</Label>
        <Select
          id="maritalStatus"
          className="min-h-11 text-base"
          value={v.maritalStatus}
          onChange={(e) => {
            setMaritalDirty(true);
            set("maritalStatus", e.target.value as PersonFormValues["maritalStatus"]);
          }}
        >
          <option value="">غير محدد</option>
          {(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const).map((status) => (
            <option key={status} value={status}>{maritalStatusLabel(status, v.gender)}</option>
          ))}
        </Select>
      </div>

      {v.lifeStatus === "DECEASED" && (
        <div>
          <Label htmlFor="deathDate">تاريخ الوفاة</Label>
          <Input
            id="deathDate"
            type="date"
            value={v.deathDate}
            onChange={(e) => set("deathDate", e.target.value)}
            className="ltr-nums"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="phone">الهاتف</Label>
          <Input
            id="phone"
            value={v.phone}
            onChange={(e) => { setPhoneError(null); set("phone", e.target.value); }}
            onBlur={() => {
              setPhoneError(v.phone.trim() !== (initial?.phone ?? "").trim() ? phoneProblem(v.phone, false) : null);
            }}
            className="ltr-nums"
            dir="ltr"
            inputMode="tel"
            aria-invalid={!!phoneError}
          />
          {phoneError && <p className="mt-1 text-xs text-red-600">{phoneError}</p>}
        </div>
        <div>
          <Label htmlFor="residence">مكان الإقامة (قديم)</Label>
          <Input
            id="residence"
            value={v.residence}
            onChange={(e) => set("residence", e.target.value)}
            placeholder="نص حرّ سابق"
          />
        </div>
        <div>
          <Label htmlFor="whatsapp">رقم الواتساب</Label>
          <Input
            id="whatsapp"
            value={v.whatsapp}
            onChange={(e) => set("whatsapp", e.target.value)}
            className="ltr-nums"
            inputMode="tel"
            placeholder="مثال: +970 59 000 0000"
          />
        </div>
      </div>

      {/* مكان الإقامة المنظّم (كلها اختيارية) */}
      <div className="rounded-xl border p-3">
        <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">
          مكان الإقامة
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="country">الدولة</Label>
            <Input id="country" value={v.country} onChange={(e) => set("country", e.target.value)} />
          </div>
          <div>
            <Label htmlFor="districtRegion">المقاطعة</Label>
            <Input id="districtRegion" value={v.districtRegion} onChange={(e) => set("districtRegion", e.target.value)} />
          </div>
          <div>
            <Label htmlFor="governorate">المحافظة</Label>
            <Input id="governorate" value={v.governorate} onChange={(e) => set("governorate", e.target.value)} />
          </div>
          <div>
            <Label htmlFor="city">المدينة</Label>
            <Input id="city" value={v.city} onChange={(e) => set("city", e.target.value)} />
          </div>
          <div>
            <Label htmlFor="neighborhood">الحي</Label>
            <Input id="neighborhood" value={v.neighborhood} onChange={(e) => set("neighborhood", e.target.value)} />
          </div>
        </div>
      </div>

      {/* الكنية */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <Label htmlFor="kunya">الكنية</Label>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <input
              type="checkbox"
              checked={v.kunyaMode === "MANUAL"}
              onChange={(e) => set("kunyaMode", e.target.checked ? "MANUAL" : "AUTO")}
            />
            تثبيت يدويًا
          </label>
        </div>
        <Input
          id="kunya"
          value={v.kunya}
          onChange={(e) => set("kunya", e.target.value)}
          disabled={v.kunyaMode === "AUTO"}
          placeholder={v.kunyaMode === "AUTO" ? "تلقائية من الابن الأكبر" : "مثال: أبو خالد"}
        />
      </div>

      <div className="rounded-xl border p-3">
        <p className="mb-3 text-xs font-medium text-[var(--text-muted)]">
          التعليم والاهتمامات
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="educationLevel">آخر شهادة</Label>
            <select
              id="educationLevel"
              value={v.educationLevel}
              onChange={(e) => set("educationLevel", e.target.value as EducationLevelValue | "")}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base sm:text-sm text-[var(--text)] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/40"
            >
              <option value="">غير محدد</option>
              {EDUCATION_LEVELS.map((level) => (
                <option key={level} value={level}>{EDUCATION_LABELS[level]}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="universitySpecialization">التخصص الجامعي</Label>
            <Input
              id="universitySpecialization"
              value={v.universitySpecialization}
              onChange={(e) => set("universitySpecialization", e.target.value)}
              placeholder="مثال: هندسة مدنية"
            />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="skills">المهارات</Label>
            <Textarea
              id="skills"
              value={v.skills}
              onChange={(e) => set("skills", e.target.value)}
              placeholder="افصل بين المهارات بفاصلة أو سطر جديد"
            />
          </div>
          <div>
            <Label htmlFor="hobbies">الهوايات</Label>
            <Textarea
              id="hobbies"
              value={v.hobbies}
              onChange={(e) => set("hobbies", e.target.value)}
              placeholder="افصل بين الهوايات بفاصلة أو سطر جديد"
            />
          </div>
        </div>
      </div>

      <div>
        <Label htmlFor="notes">ملاحظات</Label>
        <Textarea
          id="notes"
          value={v.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </div>

      <FieldError>{error}</FieldError>

      {/* أزرار ثابتة أسفل النافذة مع هامش الشاشة الآمن (شاشات بقصّة/شريط سفلي) */}
      <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t bg-[var(--surface)] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            إلغاء
          </Button>
        )}
        <Button type="submit" loading={loading}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
