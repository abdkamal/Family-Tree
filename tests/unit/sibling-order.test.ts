import { describe, expect, it } from "vitest";
import { compareSiblingsByAge } from "@/lib/sibling-order";

describe("ترتيب الإخوة", () => {
  it("يضع الأكبر ميلادًا أولًا ويؤخر مجهول الميلاد", () => {
    const siblings = [
      { fullName: "الأصغر", birthDate: "2012-05-01" },
      { fullName: "مجهول", birthDate: null },
      { fullName: "الأكبر", birthDate: "1980-01-01" },
      { fullName: "الأوسط", birthDate: "2000-03-10" },
    ];
    expect(siblings.sort(compareSiblingsByAge).map((person) => person.fullName))
      .toEqual(["الأكبر", "الأوسط", "الأصغر", "مجهول"]);
  });

  it("يعيد ترتيب الوصلات عند دمج أبناء آباء مختلفين", () => {
    const people = new Map([
      ["young", { fullName: "الأصغر", birthDate: "2010-01-01" }],
      ["old", { fullName: "الأكبر", birthDate: "1980-01-01" }],
      ["other", { fullName: "فرع آخر", birthDate: "1990-01-01" }],
    ]);
    const edges = [
      { source: "father", target: "young" },
      { source: "other-father", target: "other" },
      { source: "father", target: "old" },
    ];
    edges.sort((a, b) => a.source === b.source
      ? compareSiblingsByAge(people.get(a.target)!, people.get(b.target)!)
      : 0);
    expect(edges.filter((edge) => edge.source === "father").map((edge) => edge.target))
      .toEqual(["old", "young"]);
  });
});
