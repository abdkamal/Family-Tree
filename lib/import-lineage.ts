// اقتراح الأب عند الاستيراد — دالة نقية قابلة للاختبار (بلا قاعدة بيانات).
//
// الخطوات (حسب طريقة العائلة في الأسماء الرباعية):
// 1) تجميع الإخوة: نفس اسم الأب + الجد + العائلة + اسم الأم.
// 2) المرشحون للأبوة: ذكر اسمه الأول = اسم الأب، واسم أبيه = اسم الجد، ونفس العائلة.
// 3) العمر: يجب أن يكون المرشح أكبر من كل الأبناء المعروفة أعمارهم بمدة معقولة.
// 4) المكان: تطابق الحي/المدينة يؤكد المرشح أو يرجّحه عند التعدد.
// لا يُحفظ أي ربط تلقائيًا: النتيجة اقتراح يعتمده المدير في شاشة المراجعة.

export const MIN_FATHER_AGE_GAP_YEARS = 15;
export const MAX_FATHER_AGE_GAP_YEARS = 75;

export interface LineagePerson {
  /** "row:<رقم الصف>" لسجل من الملف، أو "person:<uuid>" لشخص موجود في النظام. */
  key: string;
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
  motherName?: string | null;
  gender: "MALE" | "FEMALE";
  /** YYYY-MM-DD أو null */
  birthDate: string | null;
  neighborhood?: string | null;
  city?: string | null;
  label: string;
}

export type AgeCheck = "ok" | "fail" | "unknown";
export type PlaceCheck = "match" | "differ" | "unknown";

export interface FatherCandidate {
  ref: string;
  label: string;
  age: AgeCheck;
  place: PlaceCheck;
}

export interface FatherSuggestion {
  status: "suggested" | "ambiguous" | "none";
  /** وصف مفهوم لسبب الاقتراح أو غيابه. */
  reason: string;
  /** هل يُحدَّد الاقتراح مسبقًا في المراجعة (له تأكيد بالعمر أو المكان). */
  preselect: boolean;
  ref: string | null;
  candidates: FatherCandidate[];
}

/** مفتاح مقارنة للأسماء: يوحّد الألف/الياء/التاء المربوطة ويزيل التشكيل والمسافات. */
export function nameKey(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKC")
    .replace(/[ً-ْٰـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, "")
    .trim();
}

function yearsBetween(olderIso: string, youngerIso: string): number {
  const ms = Date.parse(youngerIso + "T00:00:00Z") - Date.parse(olderIso + "T00:00:00Z");
  return ms / (365.2425 * 24 * 3600 * 1000);
}

function checkAge(candidate: LineagePerson, children: LineagePerson[]): AgeCheck {
  const births = children.map((c) => c.birthDate).filter((d): d is string => !!d);
  if (!candidate.birthDate || births.length === 0) return "unknown";
  for (const b of births) {
    const gap = yearsBetween(candidate.birthDate, b);
    if (gap < MIN_FATHER_AGE_GAP_YEARS || gap > MAX_FATHER_AGE_GAP_YEARS) return "fail";
  }
  return "ok";
}

function checkPlace(candidate: LineagePerson, children: LineagePerson[]): PlaceCheck {
  const hoods = new Set(children.map((c) => nameKey(c.neighborhood)).filter(Boolean));
  const cities = new Set(children.map((c) => nameKey(c.city)).filter(Boolean));
  const hood = nameKey(candidate.neighborhood);
  const city = nameKey(candidate.city);
  if (hood && hoods.size) return hoods.has(hood) ? "match" : "differ";
  if (city && cities.size) return cities.has(city) ? "match" : "differ";
  return "unknown";
}

function describe(c: FatherCandidate): string {
  const parts = ["الاسم"];
  if (c.age === "ok") parts.push("العمر");
  if (c.place === "match") parts.push("المكان");
  return `مطابق بـ: ${parts.join(" + ")}`;
}

/**
 * يقترح أبًا لكل شخص في children من بين pool (سجلات الملف + أشخاص النظام).
 * المفتاح في الخريطة الناتجة هو key الطفل.
 */
export function suggestFathers(
  children: LineagePerson[],
  pool: LineagePerson[],
): Map<string, FatherSuggestion> {
  const result = new Map<string, FatherSuggestion>();

  // فهرس الآباء المحتملين: الاسم الأول + اسم الأب (ذكور فقط)
  const index = new Map<string, LineagePerson[]>();
  for (const p of pool) {
    if (p.gender !== "MALE") continue;
    const first = nameKey(p.firstName);
    const father = nameKey(p.fatherName);
    if (!first || !father) continue;
    const k = `${first}|${father}`;
    index.set(k, [...(index.get(k) ?? []), p]);
  }

  // 1) تجميع الإخوة
  const groups = new Map<string, LineagePerson[]>();
  for (const child of children) {
    const father = nameKey(child.fatherName);
    const grand = nameKey(child.grandfatherName);
    if (!father || !grand) {
      result.set(child.key, {
        status: "none",
        reason: "اسم الأب أو الجد غير مكتمل",
        preselect: false,
        ref: null,
        candidates: [],
      });
      continue;
    }
    const g = [father, grand, nameKey(child.familyName), nameKey(child.motherName)].join("|");
    groups.set(g, [...(groups.get(g) ?? []), child]);
  }

  for (const members of groups.values()) {
    const sample = members[0]!;
    const memberKeys = new Set(members.map((m) => m.key));
    const family = nameKey(sample.familyName);

    // 2) المرشحون بسلسلة الاسم (مع استبعاد أفراد المجموعة نفسها)
    const byName = (index.get(`${nameKey(sample.fatherName)}|${nameKey(sample.grandfatherName)}`) ?? [])
      .filter((p) => !memberKeys.has(p.key))
      .filter((p) => !family || !nameKey(p.familyName) || nameKey(p.familyName) === family);

    // 3) و 4) العمر والمكان
    const assessed: FatherCandidate[] = byName.map((p) => ({
      ref: p.key,
      label: p.label,
      age: checkAge(p, members),
      place: checkPlace(p, members),
    }));
    const plausible = assessed.filter((c) => c.age !== "fail");

    let chosen: FatherCandidate | null = null;
    if (plausible.length === 1) {
      chosen = plausible[0]!;
    } else if (plausible.length > 1) {
      const ageOk = plausible.filter((c) => c.age === "ok");
      if (ageOk.length === 1) chosen = ageOk[0]!;
      else {
        const narrowed = ageOk.length > 1 ? ageOk : plausible;
        const placeOk = narrowed.filter((c) => c.place === "match");
        if (placeOk.length === 1) chosen = placeOk[0]!;
      }
    }

    const ordered = [...plausible].sort(
      (a, b) =>
        Number(b.age === "ok") - Number(a.age === "ok") ||
        Number(b.place === "match") - Number(a.place === "match"),
    );

    let suggestion: FatherSuggestion;
    if (chosen) {
      suggestion = {
        status: "suggested",
        reason: describe(chosen),
        preselect: chosen.age === "ok" || chosen.place === "match",
        ref: chosen.ref,
        candidates: ordered.slice(0, 10),
      };
    } else if (plausible.length > 1) {
      suggestion = {
        status: "ambiguous",
        reason: `عدة آباء محتملين (${plausible.length}) — اختر يدويًا`,
        preselect: false,
        ref: null,
        candidates: ordered.slice(0, 10),
      };
    } else {
      suggestion = {
        status: "none",
        reason: byName.length > 0 ? "المرشحون بالاسم لا يتوافق عمرهم مع الأبناء" : "لا يوجد أب مطابق في الملف أو النظام",
        preselect: false,
        ref: null,
        candidates: [],
      };
    }
    for (const m of members) result.set(m.key, suggestion);
  }

  return result;
}
