import { describe, expect, it } from "vitest";
import {
  diffFields,
  firstArabicWord,
  maskSensitive,
  motherNameMatches,
  nationalIdsEqual,
  newMemberSchema,
  newPersonLines,
  typedFatherMismatch,
} from "@/lib/public-form-match";

describe("مطابقة نموذج العائلة", () => {
  it("يطابق اسم الأم بعد تطبيع الهمزة والتاء المربوطة، بالكلمة الأولى أو بالأم المرتبطة", () => {
    expect(firstArabicWord("فاطمة علي")).toBe(firstArabicWord("فاطمه"));
    expect(motherNameMatches("فاطمة", "فاطمة علي", null)).toBe(true);
    expect(motherNameMatches("آمنة", "امنه", null)).toBe(true);
    expect(motherNameMatches("خديجة", null, "خديجة")).toBe(true);
    expect(motherNameMatches("سارة", "فاطمة", "خديجة")).toBe(false);
    expect(motherNameMatches("  ", "فاطمة", null)).toBe(false);
  });

  it("يوحّد أرقام الهوية العربية الهندية", () => {
    expect(nationalIdsEqual("١٢٣٤٥", "12345")).toBe(true);
    expect(nationalIdsEqual("۱۲۳", "123")).toBe(true);
    expect(nationalIdsEqual("123", "124")).toBe(false);
    expect(nationalIdsEqual("", "123")).toBe(false);
  });

  it("يخفي الهوية والهاتف ويبقي آخر أربعة", () => {
    expect(maskSensitive("123456789")).toBe("•••• 6789");
    expect(maskSensitive("059 123 4821")).toBe("•••• 4821");
    expect(maskSensitive(null)).toBeNull();
    expect(maskSensitive("")).toBeNull();
  });

  it("يحفظ فرق الحقول المتغيرة فقط مع القيمة السابقة", () => {
    const diff = diffFields(
      { phone: "0590000000", city: "غزة", nationalId: "1" },
      { phone: "0591111111", city: "غزة", notes: "سر" },
      ["phone", "city", "nationalId"],
    );
    expect(diff.changes).toEqual({ phone: "0591111111" });
    expect(diff.before).toEqual({ phone: "0590000000" });
  });
});

describe("تفاصيل الأشخاص الجدد في المراجعة", () => {
  it("تعرض الجنس والميلاد والأم لا الاسم وحده", () => {
    const lines = newPersonLines(
      { gender: "FEMALE", birthDate: "2022-08-08", lifeStatus: "ALIVE", deathDate: "", phone: "", nationalId: "" },
      "مريم",
    );
    expect(lines).toEqual([
      { label: "الجنس", value: "أنثى" },
      { label: "تاريخ الميلاد", value: "2022-08-08" },
      { label: "الحالة", value: "حي" },
      { label: "الأم", value: "مريم" },
    ]);
  });

  it("تُظهر تاريخ الوفاة للمتوفى فقط", () => {
    expect(newPersonLines({ lifeStatus: "DECEASED", deathDate: "2001-01-01" })).toContainEqual({ label: "تاريخ الوفاة", value: "2001-01-01" });
    expect(newPersonLines({ lifeStatus: "ALIVE", deathDate: "2001-01-01" }).map((l) => l.label)).not.toContain("تاريخ الوفاة");
  });
});

describe("تسجيل فرد جديد", () => {
  const valid = {
    firstName: "أحمد",
    gender: "MALE" as const,
    birthDate: "2000-01-02",
    fatherName: "محمد",
    grandfatherName: "علي",
    nationalId: "123456789",
    motherName: "فاطمة علي",
    fatherNationalId: "987654321",
    phone: "0591111111",
    lifeStatus: "ALIVE" as const,
  };

  it("يرفض غياب أي حقل أساسي ويطلب تاريخ الوفاة للمتوفى", () => {
    expect(newMemberSchema.safeParse(valid).success).toBe(true);
    for (const key of Object.keys(valid) as (keyof typeof valid)[]) {
      const missing = { ...valid };
      delete missing[key];
      expect(newMemberSchema.safeParse(missing).success, key).toBe(false);
    }
    expect(newMemberSchema.safeParse({ ...valid, firstName: "  " }).success).toBe(false);
    expect(newMemberSchema.safeParse({ ...valid, lifeStatus: "DECEASED" }).success).toBe(false);
    expect(newMemberSchema.safeParse({ ...valid, lifeStatus: "DECEASED", deathDate: "2020-05-05" }).success).toBe(true);
    expect(newMemberSchema.parse({ ...valid, nationalId: "١٢٣٤٥٦٧٨٩", phone: "٠٥٩١١١١١١١" })).toMatchObject({
      nationalId: "123456789",
      phone: "0591111111",
    });
    expect(newMemberSchema.safeParse({ ...valid, nationalId: "12345" }).success).toBe(false);
    expect(newMemberSchema.safeParse({ ...valid, fatherNationalId: "abc" }).success).toBe(false);
    expect(newMemberSchema.safeParse({ ...valid, phone: "هاتف" }).success).toBe(false);
    expect(newMemberSchema.safeParse({ ...valid, birthDate: "2999-01-01" }).success).toBe(false);
    expect(newMemberSchema.safeParse({ ...valid, lifeStatus: "DECEASED", deathDate: "2999-01-01" }).success).toBe(false);
  });

  it("يقارن اسم الأب والجد المكتوبين بسجل الأب بعد التطبيع", () => {
    const record = { firstName: "أحمد", fatherName: "علي" };
    expect(typedFatherMismatch("احمد", "على", record)).toBe(false);
    expect(typedFatherMismatch("سعيد", "علي", record)).toBe(true);
    expect(typedFatherMismatch("أحمد", "حسن", record)).toBe(true);
  });
});
