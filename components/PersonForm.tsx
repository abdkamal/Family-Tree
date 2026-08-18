"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea, FieldError } from "@/components/ui/Field";

export interface PersonFormValues {
  fullName: string;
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
  fullName: "",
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
  fullName: string;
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
  return {
    fullName: v.fullName.trim(),
    gender: v.gender,
    nationalId: v.nationalId.trim() || null,
    birthDate: v.birthDate || null,
    lifeStatus: v.lifeStatus,
    deathDate: v.lifeStatus === "DECEASED" ? v.deathDate || null : null,
    phone: v.phone.trim() || null,
    residence: v.residence.trim() || null,
    notes: v.notes.trim() || null,
  };
}

interface Props {
  initial?: Partial<PersonFormValues>;
  genderLocked?: boolean;
  submitLabel?: string;
  onSubmit: (payload: PersonPayload) => Promise<void>;
  onCancel?: () => void;
}

export function PersonForm({
  initial,
  genderLocked,
  submitLabel = "حفظ",
  onSubmit,
  onCancel,
}: Props) {
  const [v, setV] = useState<PersonFormValues>({ ...empty, ...initial });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function set<K extends keyof PersonFormValues>(k: K, val: PersonFormValues[K]) {
    setV((prev) => ({ ...prev, [k]: val }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (v.fullName.trim().length < 2) {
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

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <Label htmlFor="fullName" required>
          الاسم الكامل
        </Label>
        <Input
          id="fullName"
          value={v.fullName}
          onChange={(e) => set("fullName", e.target.value)}
          required
          autoFocus
        />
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
