"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea, FieldError } from "@/components/ui/Field";

export interface PersonFormValues {
  firstName: string;
  fatherName: string;
  grandfatherName: string;
  familyName: string;
  gender: "MALE" | "FEMALE";
  nationalId: string;
  birthDate: string;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: string;
  phone: string;
  residence: string;
  notes: string;
}

const empty: PersonFormValues = {
  firstName: "",
  fatherName: "",
  grandfatherName: "",
  familyName: "",
  gender: "MALE",
  nationalId: "",
  birthDate: "",
  lifeStatus: "ALIVE",
  deathDate: "",
  phone: "",
  residence: "",
  notes: "",
};

export interface PersonPayload {
  firstName: string;
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
  gender: "MALE" | "FEMALE";
  nationalId: string | null;
  birthDate: string | null;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: string | null;
  phone: string | null;
  residence: string | null;
  notes: string | null;
}

export function toPayload(v: PersonFormValues): PersonPayload {
  const t = (s: string) => s.replace(/\s+/g, " ").trim();
  const orNull = (s: string) => (t(s).length > 0 ? t(s) : null);
  return {
    firstName: t(v.firstName),
    fatherName: orNull(v.fatherName),
    grandfatherName: orNull(v.grandfatherName),
    familyName: orNull(v.familyName),
    gender: v.gender,
    nationalId: orNull(v.nationalId),
    birthDate: v.birthDate || null,
    lifeStatus: v.lifeStatus,
    deathDate: v.lifeStatus === "DECEASED" ? v.deathDate || null : null,
    phone: orNull(v.phone),
    residence: orNull(v.residence),
    notes: orNull(v.notes),
  };
}

interface Props {
  initial?: Partial<PersonFormValues>;
  /** مفاتيح الحقول المعبّأة تلقائيًا من الأب (تظهر "تلقائي" حتى يعدّلها المستخدم). */
  autofilledKeys?: Array<keyof PersonFormValues>;
  genderLocked?: boolean;
  /** ملاحظة تظهر أعلى النموذج (مثل الاسم القديم أو اقتراح الأب). */
  hint?: React.ReactNode;
  submitLabel?: string;
  onSubmit: (payload: PersonPayload) => Promise<void>;
  onCancel?: () => void;
}

export function PersonForm({
  initial,
  autofilledKeys = [],
  genderLocked,
  hint,
  submitLabel = "حفظ",
  onSubmit,
  onCancel,
}: Props) {
  const [v, setV] = useState<PersonFormValues>({ ...empty, ...initial });
  const [auto, setAuto] = useState<Set<string>>(new Set(autofilledKeys as string[]));
  const [error, setError] = useState<string | null>(null);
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
      await onSubmit(toPayload(v));
    } catch (err) {
      setError((err as Error).message || "تعذّر الحفظ");
    } finally {
      setLoading(false);
    }
  }

  const NameField = ({
    k,
    label,
    required,
    autoFocus,
  }: {
    k: keyof PersonFormValues;
    label: string;
    required?: boolean;
    autoFocus?: boolean;
  }) => (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <Label htmlFor={k} required={required}>
          {label}
        </Label>
        {auto.has(k as string) && (
          <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] text-brand-600">
            تلقائي
          </span>
        )}
      </div>
      <Input
        id={k}
        value={v[k] as string}
        onChange={(e) => set(k, e.target.value as PersonFormValues[typeof k])}
        required={required}
        autoFocus={autoFocus}
      />
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {hint && (
        <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-muted)]">
          {hint}
        </div>
      )}

      {/* أجزاء الاسم */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NameField k="firstName" label="الاسم" required autoFocus />
        <NameField k="fatherName" label="الأب" />
        <NameField k="grandfatherName" label="الجد" />
        <NameField k="familyName" label="العائلة" />
      </div>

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
            onChange={(e) => set("nationalId", e.target.value)}
            className="ltr-nums"
            inputMode="numeric"
          />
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
            onChange={(e) => set("phone", e.target.value)}
            className="ltr-nums"
            inputMode="tel"
          />
        </div>
        <div>
          <Label htmlFor="residence">مكان الإقامة</Label>
          <Input
            id="residence"
            value={v.residence}
            onChange={(e) => set("residence", e.target.value)}
          />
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

      <div className="flex justify-end gap-2 pt-1">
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
