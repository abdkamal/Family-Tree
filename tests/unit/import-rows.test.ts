import { describe, expect, it } from "vitest";
import { buildRowInput, normalizeImportDate } from "@/lib/import-service";

const base = { "الاسم": "أحمد", "الأب": "محمود", "الجد": "علان", "العائلة": "جحجوح", "الجنس": "ذكر" };

describe("تواريخ الاستيراد", () => {
  it("يقبل YYYY-MM-DD ويوحّد الفواصل", () => {
    expect(normalizeImportDate("1985-08-19").value).toBe("1985-08-19");
    expect(normalizeImportDate("1985/8/9").value).toBe("1985-08-09");
  });
  it("يقبل يوم/شهر غير الملتبس ولا يقلبه", () => {
    expect(normalizeImportDate("19/08/1985").value).toBe("1985-08-19");
    expect(normalizeImportDate("08/19/1985").value).toBe("1985-08-19");
  });
  it("يرفض التاريخ الملتبس والسنة وحدها برسالة واضحة", () => {
    expect(normalizeImportDate("03/04/1990").error).toContain("ملتبس");
    expect(normalizeImportDate("1950").error).toContain("سنة فقط");
    expect(normalizeImportDate("31/02/1990").error).toContain("غير صالح");
  });
});

describe("بناء صف الاستيراد", () => {
  it("صف صحيح بتاريخ وحالة متوفي (بالياء) يصبح متوفى", () => {
    const { input, errors } = buildRowInput({ ...base, "تاريخ الميلاد": "1901-01-01", "الحالة": "متوفي", "اسم الأم": "امنه" });
    expect(errors).toEqual([]);
    expect(input?.lifeStatus).toBe("DECEASED");
    expect(input?.birthDate).toBe("1901-01-01");
    expect(input?.motherName).toBe("امنه");
  });
  it("يقبل أنثى/انثى وحي/حية", () => {
    expect(buildRowInput({ ...base, "الجنس": "انثى", "الحالة": "حية" }).input?.gender).toBe("FEMALE");
  });
  it("لا يفترض الجنس عند غيابه ويذكر السبب", () => {
    const { input, errors } = buildRowInput({ ...base, "الجنس": "" });
    expect(input).toBeNull();
    expect(errors.join()).toContain("الجنس مطلوب");
  });
  it("يرفض حالة غير معروفة بدل اعتبارها حيًا بصمت", () => {
    const { input, errors } = buildRowInput({ ...base, "الحالة": "مسافر" });
    expect(input).toBeNull();
    expect(errors.join()).toContain("الحالة");
  });
  it("يُبقي رقم الهوية والجوال نصًا مع الأصفار البادئة", () => {
    const { input } = buildRowInput({ ...base, "رقم الهوية": "012345678", "رقم الجوال": "00970591234567" });
    expect(input?.nationalId).toBe("012345678");
    expect(input?.phone).toBe("00970591234567");
  });
  it("الكنية المكتوبة في الملف تُثبَّت يدويًا", () => {
    expect(buildRowInput({ ...base, "الكنية": "أبو محمد" }).input?.kunyaMode).toBe("MANUAL");
  });
});
