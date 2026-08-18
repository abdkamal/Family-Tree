// منطق الفلاتر النقي (يُستخدم في الاختبارات وكمرجع للدلالة).
// الدمج بدلالة AND. الأشخاص مجهولو العمر يُستبعدون من فلتر العمر افتراضيًا.

import { yearsBetween } from "./age";

export interface FilterablePerson {
  gender: "MALE" | "FEMALE";
  birthDate: Date | string | null;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: Date | string | null;
  residence: string | null;
}

export interface FilterCriteria {
  gender?: "MALE" | "FEMALE" | null;
  minAge?: number | null;
  maxAge?: number | null;
  lifeStatus?: "ALIVE" | "DECEASED" | null;
  residence?: string | null;
  /** تضمين مجهولي العمر رغم وجود فلتر عمر (افتراضيًا false = استبعادهم). */
  includeUnknownAge?: boolean;
  now?: Date;
}

/** العمر الفعّال المستخدم في الفلترة (عمر الوفاة للمتوفى إن توفّر). */
function effectiveAge(p: FilterablePerson, now: Date): number | null {
  if (!p.birthDate) return null;
  if (p.lifeStatus === "DECEASED") {
    if (!p.deathDate) return null;
    return yearsBetween(p.birthDate, p.deathDate);
  }
  return yearsBetween(p.birthDate, now);
}

export function matchesFilters(
  p: FilterablePerson,
  c: FilterCriteria,
): boolean {
  const now = c.now ?? new Date();

  if (c.gender && p.gender !== c.gender) return false;
  if (c.lifeStatus && p.lifeStatus !== c.lifeStatus) return false;

  if (c.residence && c.residence.trim() !== "") {
    const needle = c.residence.trim();
    if (!p.residence || !p.residence.includes(needle)) return false;
  }

  const hasAgeFilter =
    (c.minAge != null && c.minAge >= 0) || (c.maxAge != null && c.maxAge >= 0);
  if (hasAgeFilter) {
    const age = effectiveAge(p, now);
    if (age == null) {
      // مجهول العمر: يُستبعد ما لم يُطلب تضمينه صراحة
      return c.includeUnknownAge === true;
    }
    if (c.minAge != null && age < c.minAge) return false;
    if (c.maxAge != null && age > c.maxAge) return false;
  }

  return true;
}
