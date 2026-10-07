import { describe, it, expect } from "vitest";
import { csvCell, neutralizeFormula } from "@/lib/csv";

describe("neutralizeFormula", () => {
  it("يسبق رموز الصيغ بـ '", () => {
    for (const s of ["=1+1", "+970599", "-5", "@SUM(A1)", "\tcmd", "\rcmd"]) {
      expect(neutralizeFormula(s)).toBe(`'${s}`);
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
