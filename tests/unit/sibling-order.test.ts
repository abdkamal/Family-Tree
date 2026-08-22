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
});
