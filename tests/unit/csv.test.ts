import { describe, it, expect } from "vitest";
import { csvCell, neutralizeFormula } from "@/lib/csv";

describe("neutralizeFormula", () => {
  it("يسبق رموز الصيغ بـ '", () => {
    for (const s of ["=1+1", "+cmd|calc", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd", "+1+1", "=970599"]) {
      expect(neutralizeFormula(s)).toBe(`'${s}`);
    }
  });
  it("أرقام الهاتف تبقى كما هي", () => {
    for (const s of ["+970599123456", "+970 59 123 4567", "(059) 123-456", "-5", "00970599123456"]) {
      expect(neutralizeFormula(s)).toBe(s);
    }
  });
  it("لا يمسّ النص العادي ولا الأرقام", () => {
    expect(neutralizeFormula("أحمد")).toBe("أحمد");
    expect(neutralizeFormula(-3)).toBe("-3");
  });
});

describe("csvCell", () => {
  it("يقتبس الفواصل والأسطر وCR", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("a\rb")).toBe('"a\rb"');
  });
  it("يحيّد الصيغة ثم يقتبس عند الحاجة", () => {
    expect(csvCell("=HYPERLINK(\"x\",\"y\")")).toBe('"\'=HYPERLINK(""x"",""y"")"');
  });
});
