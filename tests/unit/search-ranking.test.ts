import { describe, expect, it } from "vitest";
import { nameSearchPriority } from "@/lib/search";

describe("أولوية نتائج البحث", () => {
  it("يقدّم الاسم المطابق أو الذي يبدأ بعبارة البحث على الاسم الذي يحتويها", () => {
    const query = "حسن احمد";
    const names = ["خالد حسن احمد", "حسن أحمد محمد", "حسن احمد"];

    expect([...names].sort((a, b) => nameSearchPriority(a, query) - nameSearchPriority(b, query)))
      .toEqual(["حسن احمد", "حسن أحمد محمد", "خالد حسن احمد"]);
  });

  it("يعامل المسافات والهمزات بصيغة البحث العربية نفسها", () => {
    expect(nameSearchPriority("حسن أحمد", "حسناحمد")).toBe(0);
    expect(nameSearchPriority("خالد حسن أحمد", "حسن احمد")).toBeGreaterThan(1);
  });
});
