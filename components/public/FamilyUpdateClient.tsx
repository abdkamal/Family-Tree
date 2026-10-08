"use client";

import { useEffect, useMemo, useState } from "react";
import { TreePine } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Field";
import { prepareImageForUpload, ImagePrepError } from "@/lib/client-image";
import { EDUCATION_LABELS, EDUCATION_LEVELS } from "@/lib/education";
import {
  FIELD_LABELS,
  RELATIVE_FIELDS,
  SELF_FIELDS,
  diffFields,
  newPersonLines,
} from "@/lib/public-form-match";
import { maritalStatusLabel } from "@/lib/marital";

type Prefill = Record<string, string | null>;

interface RelativeCard {
  id: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
  birthYear: string | null;
  nationalIdMasked: string | null;
  phoneMasked: string | null;
  nationalIdEmpty: boolean;
  prefill: Prefill;
}

interface SelfView {
  id: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
  nationalIdMasked: string | null;
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
  motherName: string | null;
  birthDate: string | null;
  lifeStatus: string | null;
  maritalStatus: string | null;
  deathDate: string | null;
  phone: string | null;
  whatsapp: string | null;
  country: string | null;
  districtRegion: string | null;
  governorate: string | null;
  city: string | null;
  neighborhood: string | null;
  educationLevel: string | null;
  universitySpecialization: string | null;
  skills: string | null;
  hobbies: string | null;
}

interface FormView {
  self: SelfView;
  spouses: RelativeCard[];
  children: RelativeCard[];
  mothers: { id: string; firstName: string | null; fullName: string }[];
}

interface ChildDraft {
  key: string;
  firstName: string;
  gender: "MALE" | "FEMALE";
  birthDate: string;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: string;
  nationalId: string;
  phone: string;
  secondaryParentId: string;
}

interface SpouseDraft {
  key: string;
  firstName: string;
  birthDate: string;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: string;
  nationalId: string;
  phone: string;
}

// مفتاح React للمسودات فقط. crypto.randomUUID غير متاح على http (سياق غير آمن) فيفشل الزر بصمت.
let draftSeq = 0;
function draftKey(): string {
  draftSeq += 1;
  return `draft-${draftSeq}`;
}

async function publicJson<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.error as string)) || "حدث خطأ");
  return data as T;
}

function splitDate(value: string) {
  const [year = "", month = "", day = ""] = value ? value.split("-") : [];
  return { year, month: month ? String(Number(month)) : "", day: day ? String(Number(day)) : "" };
}

function joinDate(p: { year: string; month: string; day: string }) {
  return `${p.year}-${p.month.padStart(2, "0")}-${p.day.padStart(2, "0")}`;
}

function DateParts({
  id,
  value,
  onChange,
  legend,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  legend: string;
}) {
  // نحتفظ بالأجزاء محليًا: التاريخ الناقص (يوم بلا شهر/سنة) يُرسَل للأب كقيمة فارغة،
  // ولو اشتققنا الأجزاء من value وحده لمُسح كل اختيار جزئي فورًا.
  const [parts, setParts] = useState(() => splitDate(value));
  useEffect(() => {
    const complete = parts.year && parts.month && parts.day;
    if (value ? value !== joinDate(parts) : complete) setParts(splitDate(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const { year, month, day } = parts;
  const years: number[] = [];
  const now = new Date().getFullYear();
  for (let y = now + 1; y >= 1920; y--) years.push(y);
  function set(part: "y" | "m" | "d", next: string) {
    const nextParts = {
      year: part === "y" ? next : year,
      month: part === "m" ? next : month,
      day: part === "d" ? next : day,
    };
    setParts(nextParts);
    onChange(nextParts.year && nextParts.month && nextParts.day ? joinDate(nextParts) : "");
  }
  const select = "min-h-11 text-base";
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        <Select id={`${id}-day`} aria-label={`يوم ${legend}`} className={select} value={day ? String(Number(day)) : ""} onChange={(e) => set("d", e.target.value)}>
          <option value="">يوم</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </Select>
        <Select id={`${id}-month`} aria-label={`شهر ${legend}`} className={select} value={month ? String(Number(month)) : ""} onChange={(e) => set("m", e.target.value)}>
          <option value="">شهر</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </Select>
        <Select id={`${id}-year`} aria-label={`سنة ${legend}`} className={select} value={year} onChange={(e) => set("y", e.target.value)}>
          <option value="">سنة</option>
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </Select>
      </div>
    </fieldset>
  );
}

function display(field: string, value: string | null | undefined, gender?: "MALE" | "FEMALE" | null) {
  if (!value) return "فارغ";
  if (field === "lifeStatus") return value === "DECEASED" ? "متوفى" : "حي";
  if (field === "maritalStatus") {
    if (value !== "SINGLE" && value !== "MARRIED" && value !== "DIVORCED" && value !== "WIDOWED") return value;
    return maritalStatusLabel(value, gender);
  }
  if (field === "educationLevel") return EDUCATION_LABELS[value as keyof typeof EDUCATION_LABELS] ?? value;
  if (field === "gender") return value === "FEMALE" ? "أنثى" : "ذكر";
  return value;
}

export function FamilyUpdateClient({
  title,
  familyName,
  message,
  maxUploadMb,
}: {
  title: string;
  familyName: string | null;
  message: string | null;
  maxUploadMb: number;
}) {
  const [step, setStep] = useState<"verify" | "register" | "form" | "review" | "done">("verify");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [motherName, setMotherName] = useState("");
  const [view, setView] = useState<FormView | null>(null);
  const [self, setSelf] = useState<Prefill>({});
  const [relatives, setRelatives] = useState<Record<string, Prefill>>({});
  const [openRelative, setOpenRelative] = useState<string | null>(null);
  const [children, setChildren] = useState<ChildDraft[]>([]);
  const [spouses, setSpouses] = useState<SpouseDraft[]>([]);
  const [photoName, setPhotoName] = useState("");
  const [reference, setReference] = useState("");
  const [member, setMember] = useState({
    firstName: "",
    gender: "MALE" as "MALE" | "FEMALE",
    birthDate: "",
    nationalId: "",
    motherName: "",
    fatherNationalId: "",
    phone: "",
    lifeStatus: "ALIVE" as "ALIVE" | "DECEASED",
    maritalStatus: "",
    deathDate: "",
    whatsapp: "",
    country: "",
    districtRegion: "",
    governorate: "",
    city: "",
    neighborhood: "",
    educationLevel: "",
    universitySpecialization: "",
    skills: "",
    hobbies: "",
  });

  useEffect(() => {
    const hinted = document.cookie.split(";").some((part) => part.trim().startsWith("ft_form_hint="));
    if (!hinted) return;
    publicJson<FormView>("/api/public/form/me", "GET")
      .then((data) => {
        setView(data);
        setSelf(selfFrom(data));
        setStep("form");
      })
      .catch(() => {});
  }, []);

  function selfFrom(data: FormView): Prefill {
    const next: Prefill = {};
    for (const key of SELF_FIELDS) next[key] = data.self[key] ?? null;
    return next;
  }

  async function verify() {
    setBusy(true);
    setError("");
    try {
      const data = await publicJson<FormView>("/api/public/form/verify", "POST", {
        nationalId,
        birthDate,
        motherName,
      });
      setView(data);
      setSelf(selfFrom(data));
      setStep("form");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file || !view) return;
    setError("");
    try {
      const prepared = await prepareImageForUpload(file, maxUploadMb * 1024 * 1024);
      const body = new FormData();
      body.set("photo", prepared);
      const res = await fetch("/api/public/form/photo", { method: "POST", body, credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && data.error) || "تعذّر رفع الصورة");
      setPhotoName(prepared.name);
    } catch (err) {
      setError(err instanceof ImagePrepError ? err.message : (err as Error).message);
    }
  }

  const selfDiff = useMemo(() => {
    if (!view) return { changes: {}, before: {} };
    const current: Record<string, unknown> = {};
    for (const key of SELF_FIELDS) current[key] = view.self[key] ?? null;
    return diffFields(current, self, SELF_FIELDS);
  }, [view, self]);

  function relativeDiff(card: RelativeCard) {
    const draft = relatives[card.id];
    if (!draft) return { changes: {}, before: {} };
    const base: Record<string, unknown> = { ...card.prefill, phone: null, whatsapp: null, nationalId: null, birthDate: null, motherName: null };
    return diffFields(base, draft, RELATIVE_FIELDS);
  }

  function payload() {
    if (!view) return null;
    const relativesEdits = [...view.children, ...view.spouses].flatMap((card) => {
      const diff = relativeDiff(card);
      return Object.keys(diff.changes).length ? [{ personId: card.id, changes: diff.changes }] : [];
    });
    const newChildren = children
      .filter((c) => c.firstName.trim())
      .map((c) => ({
        firstName: c.firstName.trim(),
        gender: c.gender,
        birthDate: c.birthDate || null,
        lifeStatus: c.lifeStatus,
        deathDate: c.lifeStatus === "DECEASED" ? c.deathDate || null : null,
        nationalId: c.nationalId.trim() || null,
        phone: c.phone.trim() || null,
        secondaryParentId: c.secondaryParentId || null,
      }));
    const newSpouses = spouses
      .filter((s) => s.firstName.trim())
      .map((s) => ({
        firstName: s.firstName.trim(),
        birthDate: s.birthDate || null,
        lifeStatus: s.lifeStatus,
        deathDate: s.lifeStatus === "DECEASED" ? s.deathDate || null : null,
        nationalId: s.nationalId.trim() || null,
        phone: s.phone.trim() || null,
      }));
    return {
      self: selfDiff.changes,
      relativesEdits,
      newChildren,
      newSpouses,
    };
  }

  const reviewRows = useMemo(() => {
    if (!view) return [];
    const rows: { title: string; lines: { label: string; from: string; to: string }[] }[] = [];
    const selfLines = Object.entries(selfDiff.changes).map(([field, value]) => ({
      label: FIELD_LABELS[field] ?? field,
      from: display(field, selfDiff.before[field], view.self.gender),
      to: display(field, value, view.self.gender),
    }));
    if (selfLines.length) rows.push({ title: "بياناتي", lines: selfLines });
    if (photoName) rows.push({ title: "الصورة", lines: [{ label: "صورة جديدة", from: "الحالية", to: photoName }] });
    for (const card of [...view.spouses, ...view.children]) {
      const diff = relativeDiff(card);
      const lines = Object.entries(diff.changes).map(([field, value]) => ({
        label: FIELD_LABELS[field] ?? field,
        from: display(field, diff.before[field], card.gender),
        to: display(field, value, card.gender),
      }));
      if (lines.length) rows.push({ title: card.fullName, lines });
    }
    // كل ابن أو زوج جديد في مجموعة مستقلة بكل تفاصيله، لا الاسم وحده.
    children
      .filter((c) => c.firstName.trim())
      .forEach((c, i) => {
        const mother = view.mothers.find((m) => m.id === c.secondaryParentId)?.fullName ?? null;
        rows.push({
          title: `${c.gender === "FEMALE" ? "ابنة جديدة" : "ابن جديد"} ${i + 1}: ${c.firstName.trim()}`,
          lines: newPersonLines(c, mother).map((l) => ({ label: l.label, from: "", to: l.value })),
        });
      });
    spouses
      .filter((sp) => sp.firstName.trim())
      .forEach((sp, i) => {
        rows.push({
          title: `${view.self.gender === "MALE" ? "زوجة جديدة" : "زوج جديد"} ${i + 1}: ${sp.firstName.trim()}`,
          lines: newPersonLines(sp).map((l) => ({ label: l.label, from: "", to: l.value })),
        });
      });
    return rows;
    // relativeDiff يعتمد على relatives؛ ندرجه صراحة.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selfDiff, relatives, children, spouses, photoName]);

  function memberProblem() {
    if (!member.firstName.trim()) return "الاسم الأول مطلوب";
    if (!member.gender) return "الجنس مطلوب";
    if (!member.birthDate) return "تاريخ الميلاد مطلوب";
    if (!member.nationalId.trim()) return "رقم الهوية مطلوب";
    if (!member.motherName.trim()) return "اسم الأم مطلوب";
    if (!member.fatherNationalId.trim()) return "رقم هوية الأب مطلوب";
    if (!member.phone.trim()) return "رقم الهاتف مطلوب";
    if (member.lifeStatus === "DECEASED" && !member.deathDate) return "تاريخ الوفاة مطلوب";
    return "";
  }

  async function submitRegistration() {
    const problem = memberProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await publicJson<{ reference: string }>("/api/public/form/register", "POST", {
        firstName: member.firstName.trim(),
        gender: member.gender,
        birthDate: member.birthDate,
        nationalId: member.nationalId.trim(),
        motherName: member.motherName.trim(),
        fatherNationalId: member.fatherNationalId.trim(),
        phone: member.phone.trim(),
        lifeStatus: member.lifeStatus,
        maritalStatus: member.maritalStatus || null,
        deathDate: member.lifeStatus === "DECEASED" ? member.deathDate : null,
        whatsapp: member.whatsapp.trim() || null,
        country: member.country.trim() || null,
        districtRegion: member.districtRegion.trim() || null,
        governorate: member.governorate.trim() || null,
        city: member.city.trim() || null,
        neighborhood: member.neighborhood.trim() || null,
        educationLevel: member.educationLevel || null,
        universitySpecialization: member.universitySpecialization.trim() || null,
        skills: member.skills.trim() || null,
        hobbies: member.hobbies.trim() || null,
      });
      setReference(result.reference);
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "حدث خطأ");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const body = payload();
    if (!body) return;
    setBusy(true);
    setError("");
    try {
      const result = await publicJson<{ reference: string }>("/api/public/form/submit", "POST", body);
      setReference(result.reference);
      setStep("done");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const heading = familyName ? `${title} ${familyName}` : title;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg px-3 py-4 pb-28">
      <header className="mb-4 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-600 text-white">
          <TreePine className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold">{heading}</h1>
          <p className="text-sm text-[var(--text-muted)]">تحديث بيانات العائلة</p>
        </div>
      </header>

      {step === "verify" && (
        <section className="space-y-4 rounded-2xl border bg-[var(--surface)] p-4 shadow-sm">
          <p className="text-sm leading-6">
            أدخل بياناتك لفتح سجلك. بياناتك تراجع من مسؤول العائلة قبل اعتمادها.
          </p>
          {message && <p className="rounded-xl bg-[var(--surface-2)] p-3 text-sm">{message}</p>}
          <div>
            <Label htmlFor="nationalId" required>رقم الهوية</Label>
            <Input id="nationalId" inputMode="numeric" autoComplete="off" className="min-h-11 ltr-nums" value={nationalId} onChange={(e) => setNationalId(e.target.value)} />
          </div>
          <DateParts id="birth" legend="تاريخ الميلاد" value={birthDate} onChange={setBirthDate} />
          <div>
            <Label htmlFor="motherName" required>اسم الأم</Label>
            <Input id="motherName" autoComplete="name" className="min-h-11" value={motherName} onChange={(e) => setMotherName(e.target.value)} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="button"
            className="min-h-11 w-full rounded-xl border border-brand-700 px-3 text-sm font-medium text-brand-800 dark:text-brand-200"
            onClick={() => { setError(""); setStep("register"); }}
          >
            لست مسجّلًا في الشجرة؟ سجّل بياناتك
          </button>
        </section>
      )}

      {step === "register" && (
        <section className="space-y-4 rounded-2xl border bg-[var(--surface)] p-4 shadow-sm">
          <h2 className="font-semibold">تسجيل فرد جديد</h2>
          <p className="text-sm leading-6">إن كنت مسجّلًا فاستخدم خيار التحقق أعلاه. يراجع مسؤول العائلة بياناتك قبل إضافتها، ولا تُنشر مباشرة.</p>
          <Field id="memberFirstName" label="الاسم الأول" value={member.firstName} onChange={(v) => setMember({ ...member, firstName: v })} />
          <div>
            <Label htmlFor="memberGender" required>الجنس</Label>
            <Select id="memberGender" className="min-h-11 text-base" value={member.gender} onChange={(e) => setMember({ ...member, gender: e.target.value as "MALE" | "FEMALE" })}>
              <option value="MALE">ذكر</option>
              <option value="FEMALE">أنثى</option>
            </Select>
          </div>
          <DateParts id="member-birth" legend="تاريخ الميلاد" value={member.birthDate} onChange={(v) => setMember({ ...member, birthDate: v })} />
          <Field id="memberNationalId" label="رقم الهوية" value={member.nationalId} onChange={(v) => setMember({ ...member, nationalId: v })} ltr />
          <Field id="memberMother" label="اسم الأم" value={member.motherName} onChange={(v) => setMember({ ...member, motherName: v })} />
          <Field id="fatherNationalId" label="رقم هوية الأب" value={member.fatherNationalId} onChange={(v) => setMember({ ...member, fatherNationalId: v })} ltr />
          <Field id="memberPhone" label="رقم الهاتف" value={member.phone} onChange={(v) => setMember({ ...member, phone: v })} ltr />
          <StatusFields
            id="member"
            life={member.lifeStatus}
            death={member.deathDate}
            onLife={(v) => setMember({ ...member, lifeStatus: v as "ALIVE" | "DECEASED" })}
            onDeath={(v) => setMember({ ...member, deathDate: v })}
          />
          <div>
            <Label htmlFor="memberMarital">الحالة الاجتماعية</Label>
            <Select id="memberMarital" className="min-h-11 text-base" value={member.maritalStatus} onChange={(e) => setMember({ ...member, maritalStatus: e.target.value })}>
              <option value="">غير محدد</option>
              {(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const).map((status) => (
                <option key={status} value={status}>{maritalStatusLabel(status, member.gender)}</option>
              ))}
            </Select>
          </div>
          <Field label="واتساب" value={member.whatsapp} onChange={(v) => setMember({ ...member, whatsapp: v })} ltr />
          <Field label="الدولة" value={member.country} onChange={(v) => setMember({ ...member, country: v })} />
          <Field label="المنطقة" value={member.districtRegion} onChange={(v) => setMember({ ...member, districtRegion: v })} />
          <Field label="المحافظة" value={member.governorate} onChange={(v) => setMember({ ...member, governorate: v })} />
          <Field label="المدينة" value={member.city} onChange={(v) => setMember({ ...member, city: v })} />
          <Field label="الحي" value={member.neighborhood} onChange={(v) => setMember({ ...member, neighborhood: v })} />
          <div>
            <Label htmlFor="memberEducation">آخر شهادة</Label>
            <Select id="memberEducation" className="min-h-11 text-base" value={member.educationLevel} onChange={(e) => setMember({ ...member, educationLevel: e.target.value })}>
              <option value="">غير محدد</option>
              {EDUCATION_LEVELS.map((level) => (
                <option key={level} value={level}>{EDUCATION_LABELS[level]}</option>
              ))}
            </Select>
          </div>
          <Field label="التخصص" value={member.universitySpecialization} onChange={(v) => setMember({ ...member, universitySpecialization: v })} />
          <Field label="المهارات" value={member.skills} onChange={(v) => setMember({ ...member, skills: v })} />
          <Field label="الهوايات" value={member.hobbies} onChange={(v) => setMember({ ...member, hobbies: v })} />
          {error && <p className="text-sm text-red-600">{error}</p>}
        </section>
      )}

      {step === "form" && view && (
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">بياناتك تراجع من مسؤول العائلة قبل اعتمادها. أرسل الحقول التي تغيّرت فقط.</p>
          <section className="space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
            <h2 className="font-semibold">بياناتي</h2>
            <p className="text-sm text-[var(--text-muted)]">الهوية: <span className="num-ltr">{view.self.nationalIdMasked}</span></p>
            <Field label="الاسم" value={self.firstName ?? ""} onChange={(v) => setSelf({ ...self, firstName: v })} />
            <Field label="اسم الأب" value={self.fatherName ?? ""} onChange={(v) => setSelf({ ...self, fatherName: v })} />
            <Field label="اسم الجد" value={self.grandfatherName ?? ""} onChange={(v) => setSelf({ ...self, grandfatherName: v })} />
            <Field label="اسم العائلة" value={self.familyName ?? ""} onChange={(v) => setSelf({ ...self, familyName: v })} />
            <Field label="اسم الأم" value={self.motherName ?? ""} onChange={(v) => setSelf({ ...self, motherName: v })} />
            <DateParts id="self-birth" legend="تاريخ الميلاد" value={self.birthDate ?? ""} onChange={(v) => setSelf({ ...self, birthDate: v })} />
            <StatusFields id="self" life={self.lifeStatus ?? "ALIVE"} death={self.deathDate ?? ""} onLife={(v) => setSelf({ ...self, lifeStatus: v })} onDeath={(v) => setSelf({ ...self, deathDate: v })} />
            <div>
              <Label htmlFor="selfMarital">الحالة الاجتماعية</Label>
              <Select id="selfMarital" className="min-h-11 text-base" value={self.maritalStatus ?? ""} onChange={(e) => setSelf({ ...self, maritalStatus: e.target.value || null })}>
                <option value="">غير محدد</option>
                {(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const).map((status) => (
                  <option key={status} value={status}>{maritalStatusLabel(status, view?.self.gender)}</option>
                ))}
              </Select>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
            <h2 className="font-semibold">التواصل والسكن</h2>
            <Field label="الهاتف" id="phone" value={self.phone ?? ""} onChange={(v) => setSelf({ ...self, phone: v })} ltr />
            <Field label="واتساب" value={self.whatsapp ?? ""} onChange={(v) => setSelf({ ...self, whatsapp: v })} ltr />
            <Field label="الدولة" value={self.country ?? ""} onChange={(v) => setSelf({ ...self, country: v })} />
            <Field label="المنطقة" value={self.districtRegion ?? ""} onChange={(v) => setSelf({ ...self, districtRegion: v })} />
            <Field label="المحافظة" value={self.governorate ?? ""} onChange={(v) => setSelf({ ...self, governorate: v })} />
            <Field label="المدينة" value={self.city ?? ""} onChange={(v) => setSelf({ ...self, city: v })} />
            <Field label="الحي" value={self.neighborhood ?? ""} onChange={(v) => setSelf({ ...self, neighborhood: v })} />
          </section>

          <section className="space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
            <h2 className="font-semibold">التعليم والاهتمامات</h2>
            <div>
              <Label htmlFor="educationLevel">آخر شهادة</Label>
              <Select id="educationLevel" className="min-h-11 text-base" value={self.educationLevel ?? ""} onChange={(e) => setSelf({ ...self, educationLevel: e.target.value || null })}>
                <option value="">غير محدد</option>
                {EDUCATION_LEVELS.map((level) => (
                  <option key={level} value={level}>{EDUCATION_LABELS[level]}</option>
                ))}
              </Select>
            </div>
            <Field label="التخصص" value={self.universitySpecialization ?? ""} onChange={(v) => setSelf({ ...self, universitySpecialization: v })} />
            <Field label="المهارات" value={self.skills ?? ""} onChange={(v) => setSelf({ ...self, skills: v })} />
            <Field label="الهوايات" value={self.hobbies ?? ""} onChange={(v) => setSelf({ ...self, hobbies: v })} />
          </section>

          <section className="space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
            <h2 className="font-semibold">الصورة</h2>
            <label className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed px-3 py-3 text-sm">
              {photoName ? `تم اختيار ${photoName}` : "اختيار صورة"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={(e) => void onPhoto(e.target.files?.[0])} />
            </label>
          </section>

          <section className="space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
            <h2 className="font-semibold">أفراد أسرتي</h2>
            {[...view.spouses, ...view.children].map((card) => (
              <article key={card.id} className="rounded-xl border p-3">
                <p className="font-medium">{card.fullName}</p>
                <p className="text-sm text-[var(--text-muted)]">
                  {card.birthYear ?? "بلا سنة"}
                  {card.phoneMasked ? ` · ${card.phoneMasked}` : ""}
                  {card.nationalIdMasked ? ` · ${card.nationalIdMasked}` : ""}
                </p>
                <button type="button" className="mt-2 min-h-11 text-sm font-medium text-brand-800 dark:text-brand-200" onClick={() => {
                  setOpenRelative(openRelative === card.id ? null : card.id);
                  setRelatives((prev) => prev[card.id] ? prev : { ...prev, [card.id]: { ...card.prefill, phone: "", whatsapp: "", nationalId: "", birthDate: "", motherName: "" } });
                }}>
                  اقتراح تعديل
                </button>
                {openRelative === card.id && relatives[card.id] && (
                  <div className="mt-3 space-y-3">
                    <Field label="الاسم" value={relatives[card.id]!.firstName ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, firstName: v } })} />
                    <Field label="اسم الأب" value={relatives[card.id]!.fatherName ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, fatherName: v } })} />
                    <Field label="اسم الجد" value={relatives[card.id]!.grandfatherName ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, grandfatherName: v } })} />
                    <Field label="العائلة" value={relatives[card.id]!.familyName ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, familyName: v } })} />
                    <Field label="اسم الأم" value={relatives[card.id]!.motherName ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, motherName: v } })} />
                    <DateParts id={`rel-${card.id}`} legend="تاريخ الميلاد" value={relatives[card.id]!.birthDate ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, birthDate: v } })} />
                    <StatusFields id={`rel-${card.id}`} life={relatives[card.id]!.lifeStatus ?? "ALIVE"} death={relatives[card.id]!.deathDate ?? ""} onLife={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, lifeStatus: v } })} onDeath={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, deathDate: v } })} />
                    <Field label="هاتف جديد" value={relatives[card.id]!.phone ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, phone: v } })} ltr />
                    <Field label="واتساب" value={relatives[card.id]!.whatsapp ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, whatsapp: v } })} ltr />
                    <Field label="الدولة" value={relatives[card.id]!.country ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, country: v } })} />
                    <Field label="المنطقة" value={relatives[card.id]!.districtRegion ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, districtRegion: v } })} />
                    <Field label="المحافظة" value={relatives[card.id]!.governorate ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, governorate: v } })} />
                    <Field label="المدينة" value={relatives[card.id]!.city ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, city: v } })} />
                    <Field label="الحي" value={relatives[card.id]!.neighborhood ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, neighborhood: v } })} />
                    <div>
                      <Label htmlFor={`rel-edu-${card.id}`}>آخر شهادة</Label>
                      <Select id={`rel-edu-${card.id}`} className="min-h-11 text-base" value={relatives[card.id]!.educationLevel ?? ""} onChange={(e) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, educationLevel: e.target.value || null } })}>
                        <option value="">غير محدد</option>
                        {EDUCATION_LEVELS.map((level) => (
                          <option key={level} value={level}>{EDUCATION_LABELS[level]}</option>
                        ))}
                      </Select>
                    </div>
                    <Field label="التخصص" value={relatives[card.id]!.universitySpecialization ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, universitySpecialization: v } })} />
                    <Field label="المهارات" value={relatives[card.id]!.skills ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, skills: v } })} />
                    <Field label="الهوايات" value={relatives[card.id]!.hobbies ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, hobbies: v } })} />
                    {card.nationalIdEmpty && (
                      <Field label="رقم الهوية" value={relatives[card.id]!.nationalId ?? ""} onChange={(v) => setRelatives({ ...relatives, [card.id]: { ...relatives[card.id]!, nationalId: v } })} ltr />
                    )}
                  </div>
                )}
              </article>
            ))}
            {view.spouses.length + view.children.length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">لا أبناء أو أزواج مسجّلون بعد. يمكنك إضافتهم أدناه.</p>
            )}

            {children.map((child, index) => (
              <div key={child.key} className="space-y-3 rounded-xl bg-[var(--surface-2)] p-3">
                <Field id={index === 0 ? "childFirstName" : undefined} label="اسم الابن أو الابنة" value={child.firstName} onChange={(v) => setChildren(children.map((c) => c.key === child.key ? { ...c, firstName: v } : c))} />
                <div>
                  <Label>الجنس</Label>
                  <Select aria-label="جنس الابن" className="min-h-11 text-base" value={child.gender} onChange={(e) => setChildren(children.map((c) => c.key === child.key ? { ...c, gender: e.target.value as "MALE" | "FEMALE" } : c))}>
                    <option value="MALE">ذكر</option>
                    <option value="FEMALE">أنثى</option>
                  </Select>
                </div>
                <DateParts id={`child-${child.key}`} legend="تاريخ الميلاد" value={child.birthDate} onChange={(v) => setChildren(children.map((c) => c.key === child.key ? { ...c, birthDate: v } : c))} />
                <StatusFields id={`child-${child.key}`} life={child.lifeStatus} death={child.deathDate} onLife={(v) => setChildren(children.map((c) => c.key === child.key ? { ...c, lifeStatus: v as "ALIVE" | "DECEASED" } : c))} onDeath={(v) => setChildren(children.map((c) => c.key === child.key ? { ...c, deathDate: v } : c))} />
                <Field label="الهاتف" value={child.phone} onChange={(v) => setChildren(children.map((c) => c.key === child.key ? { ...c, phone: v } : c))} ltr />
                <Field label="رقم الهوية" value={child.nationalId} onChange={(v) => setChildren(children.map((c) => c.key === child.key ? { ...c, nationalId: v } : c))} ltr />
                {view.mothers.length > 1 && (
                  <div>
                    <Label>الأم</Label>
                    <Select aria-label="اختيار الأم" className="min-h-11 text-base" value={child.secondaryParentId} onChange={(e) => setChildren(children.map((c) => c.key === child.key ? { ...c, secondaryParentId: e.target.value } : c))}>
                      <option value="">بدون تحديد</option>
                      {view.mothers.map((m) => (
                        <option key={m.id} value={m.id}>{m.fullName}</option>
                      ))}
                    </Select>
                  </div>
                )}
              </div>
            ))}
            <button type="button" className="min-h-11 w-full rounded-xl border text-sm font-medium" onClick={() => setChildren([...children, { key: draftKey(), firstName: "", gender: "MALE", birthDate: "", lifeStatus: "ALIVE", deathDate: "", nationalId: "", phone: "", secondaryParentId: view.mothers.length === 1 ? view.mothers[0]!.id : "" }])}>
              إضافة ابن أو ابنة
            </button>

            {spouses.map((spouse) => (
              <div key={spouse.key} className="space-y-3 rounded-xl bg-[var(--surface-2)] p-3">
                <Field label={view.self.gender === "MALE" ? "اسم الزوجة" : "اسم الزوج"} value={spouse.firstName} onChange={(v) => setSpouses(spouses.map((s) => s.key === spouse.key ? { ...s, firstName: v } : s))} />
                <DateParts id={`spouse-${spouse.key}`} legend="تاريخ الميلاد" value={spouse.birthDate} onChange={(v) => setSpouses(spouses.map((s) => s.key === spouse.key ? { ...s, birthDate: v } : s))} />
                <StatusFields id={`spouse-${spouse.key}`} life={spouse.lifeStatus} death={spouse.deathDate} onLife={(v) => setSpouses(spouses.map((s) => s.key === spouse.key ? { ...s, lifeStatus: v as "ALIVE" | "DECEASED" } : s))} onDeath={(v) => setSpouses(spouses.map((s) => s.key === spouse.key ? { ...s, deathDate: v } : s))} />
                <Field label="الهاتف" value={spouse.phone} onChange={(v) => setSpouses(spouses.map((s) => s.key === spouse.key ? { ...s, phone: v } : s))} ltr />
                <Field label="رقم الهوية" value={spouse.nationalId} onChange={(v) => setSpouses(spouses.map((s) => s.key === spouse.key ? { ...s, nationalId: v } : s))} ltr />
              </div>
            ))}
            <button type="button" className="min-h-11 w-full rounded-xl border text-sm font-medium" onClick={() => setSpouses([...spouses, { key: draftKey(), firstName: "", birthDate: "", lifeStatus: "ALIVE", deathDate: "", nationalId: "", phone: "" }])}>
              إضافة زوج أو زوجة
            </button>
          </section>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}

      {step === "review" && (
        <section className="space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
          <h2 className="font-semibold">راجع التغييرات</h2>
          {reviewRows.length === 0 && <p className="text-sm text-[var(--text-muted)]">لا تغييرات بعد. ارجع وعدّل حقلًا واحدًا على الأقل.</p>}
          {reviewRows.map((group) => (
            <div key={group.title}>
              <h3 className="text-sm font-semibold">{group.title}</h3>
              <ul className="mt-1 space-y-1 text-sm">
                {group.lines.map((line, i) => (
                  <li key={`${group.title}-${i}`}>{line.from ? `${line.label}: ${line.from} ← ${line.to}` : `${line.label}: ${line.to}`}</li>
                ))}
              </ul>
            </div>
          ))}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </section>
      )}

      {step === "done" && (
        <section className="rounded-2xl border bg-[var(--surface)] p-5 text-center">
          <h2 className="text-lg font-bold">وصل طلبك</h2>
          <p className="mt-2 text-sm leading-6">سيراجعه مسؤول العائلة قبل أن يظهر في الشجرة.</p>
          <p className="mt-4 text-sm text-[var(--text-muted)]">رقم الطلب</p>
          <p className="mt-1 text-2xl font-bold num-ltr">{reference}</p>
        </section>
      )}

      {step !== "done" && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-[var(--surface)] px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-lg gap-2">
            {step === "review" && (
              <Button type="button" variant="secondary" className="min-h-11 flex-1" onClick={() => { setStep("form"); setError(""); }}>رجوع</Button>
            )}
            {step === "verify" && (
              <Button type="button" className="min-h-11 w-full text-base" loading={busy} onClick={() => void verify()}>تحقق</Button>
            )}
            {step === "register" && (
              <Button type="button" variant="secondary" className="min-h-11 flex-1" onClick={() => { setStep("verify"); setError(""); }}>رجوع</Button>
            )}
            {step === "register" && (
              <Button type="button" className="min-h-11 flex-1 text-base" loading={busy} onClick={() => void submitRegistration()}>إرسال الطلب</Button>
            )}
            {step === "form" && (
              <Button type="button" className="min-h-11 w-full text-base" onClick={() => { setError(""); setStep("review"); }}>مراجعة التغييرات</Button>
            )}
            {step === "review" && (
              <Button type="button" className="min-h-11 flex-1 text-base" loading={busy} disabled={reviewRows.length === 0} onClick={() => void submit()}>إرسال الطلب</Button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  id,
  ltr,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  ltr?: boolean;
}) {
  const inputId = id ?? label;
  return (
    <div>
      <Label htmlFor={inputId}>{label}</Label>
      <Input id={inputId} className={ltr ? "min-h-11 ltr-nums" : "min-h-11"} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function StatusFields({
  id,
  life,
  death,
  onLife,
  onDeath,
}: {
  id: string;
  life: string;
  death: string;
  onLife: (value: string) => void;
  onDeath: (value: string) => void;
}) {
  return (
    <>
      <div>
        <Label htmlFor={`${id}-life`}>الحالة</Label>
        <Select id={`${id}-life`} aria-label="الحالة" className="min-h-11 text-base" value={life} onChange={(e) => onLife(e.target.value)}>
          <option value="ALIVE">حي</option>
          <option value="DECEASED">متوفى</option>
        </Select>
      </div>
      {life === "DECEASED" && <DateParts id={`${id}-death`} legend="تاريخ الوفاة" value={death} onChange={onDeath} />}
    </>
  );
}
