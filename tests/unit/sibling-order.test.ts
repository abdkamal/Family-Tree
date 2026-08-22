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
    const byParent = new Map<string, string[]>();
    for (const edge of edges) byParent.set(edge.source, [...(byParent.get(edge.source) ?? []), edge.target]);
    const ordered = [...byParent.entries()].flatMap(([source, targets]) =>
      targets.sort((a, b) => compareSiblingsByAge(people.get(a)!, people.get(b)!)).map((target) => ({ source, target })));
    expect(ordered.filter((edge) => edge.source === "father").map((edge) => edge.target))
      .toEqual(["old", "young"]);
  });
});
