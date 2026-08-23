import { describe, it, expect } from "vitest";
import {
  normalizeArabicName,
  compactArabicSearch,
  normalizePhone,
  normalizeNationalId,
} from "@/lib/arabic";

describe("normalizeArabicName", () => {
  it("يوحّد أشكال الألف", () => {
    expect(normalizeArabicName("أحمد")).toBe(normalizeArabicName("احمد"));
    expect(normalizeArabicName("إبراهيم")).toBe(normalizeArabicName("ابراهيم"));
    expect(normalizeArabicName("آمنة")).toBe(normalizeArabicName("امنه"));
  });

  it("يزيل التشكيل", () => {
    expect(normalizeArabicName("مُحَمَّد")).toBe("محمد");
  });

  it("يزيل التطويل", () => {
    expect(normalizeArabicName("محـــمد")).toBe("محمد");
  });

  it("يوحّد التاء المربوطة والياء", () => {
    expect(normalizeArabicName("فاطمة")).toBe("فاطمه");
    expect(normalizeArabicName("يحيى")).toBe("يحيي");
  });

  it("يدمج المسافات ويقصّها", () => {
    expect(normalizeArabicName("  محمد   علي  ")).toBe("محمد علي");
  });

  it("يحوّل الأرقام العربية-الهندية", () => {
    expect(normalizeArabicName("عمر ٢")).toBe("عمر 2");
  });
});

describe("compactArabicSearch", () => {
  it("يطابق الاسم المركب مع المسافة وبدونها", () => {
    expect(compactArabicSearch("عبد الله")).toBe(compactArabicSearch("عبدالله"));
    expect(compactArabicSearch("سعد الدّين")).toBe(compactArabicSearch("سعدالدين"));
  });

  it("يتجاوز الهمزات والفواصل", () => {
    expect(compactArabicSearch("أحمد، إبراهيم")).toBe(compactArabicSearch("احمدابراهيم"));
  });
});

describe("normalizePhone", () => {
  it("يستخرج الأرقام فقط", () => {
    expect(normalizePhone("059-123 4567")).toBe("0591234567");
  });
  it("يحوّل الأرقام العربية", () => {
    expect(normalizePhone("٠٥٩١٢٣")).toBe("059123");
  });
  it("null للفارغ", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
});

describe("normalizeNationalId", () => {
  it("يقصّ المسافات", () => {
    expect(normalizeNationalId("  400123456 ")).toBe("400123456");
  });
  it("null للفارغ", () => {
    expect(normalizeNationalId("")).toBeNull();
    expect(normalizeNationalId(null)).toBeNull();
  });
});
