// تهريب خلايا CSV: تحييد حقن الصيغ (Excel/Sheets) والاقتباس الصحيح.

/** الخلية التي تبدأ بهذه الرموز تُفسَّر صيغةً عند فتحها في Excel. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** يضيف ' قبل النص الذي قد يُنفَّذ كصيغة. الأرقام الحقيقية لا تُمسّ. */
export function neutralizeFormula(v: string | number): string {
  if (typeof v === "number") return String(v);
  const s = String(v ?? "");
  return FORMULA_START.test(s) ? `'${s}` : s;
}

export function csvCell(v: string | number): string {
  const s = neutralizeFormula(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
