export const EDUCATION_LEVELS = [
  "PREPARATORY",
  "SECONDARY",
  "DIPLOMA",
  "BACHELOR",
  "MASTER",
  "DOCTORATE",
] as const;

export type EducationLevelValue = (typeof EDUCATION_LEVELS)[number];

export const EDUCATION_LABELS: Record<EducationLevelValue, string> = {
  PREPARATORY: "إعدادية",
  SECONDARY: "ثانوية",
  DIPLOMA: "دبلوم",
  BACHELOR: "بكالوريوس",
  MASTER: "ماجستير",
  DOCTORATE: "دكتوراة",
};

export function educationLabel(value: EducationLevelValue | null | undefined) {
  return value ? EDUCATION_LABELS[value] : null;
}

export function matchingEducationLevels(query: string): EducationLevelValue[] {
  const q = query.trim();
  if (!q) return [];
  return EDUCATION_LEVELS.filter((level) =>
    EDUCATION_LABELS[level].includes(q) || q.includes(EDUCATION_LABELS[level]),
  );
}
