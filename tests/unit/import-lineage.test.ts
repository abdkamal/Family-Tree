import { describe, expect, it } from "vitest";
import { nameKey, suggestFathers, type LineagePerson } from "@/lib/import-lineage";

let seq = 0;
function person(p: Partial<LineagePerson> & { first: string; father?: string; grand?: string }): LineagePerson {
  const key = p.key ?? `row:${++seq}`;
  return {
    key,
    firstName: p.first,
    fatherName: p.father ?? null,
    grandfatherName: p.grand ?? null,
    familyName: p.familyName ?? "جحجوح",
    motherName: p.motherName ?? null,
    gender: p.gender ?? "MALE",
    birthDate: p.birthDate ?? null,
    neighborhood: p.neighborhood ?? null,
    city: p.city ?? null,
    label: key,
  };
}

describe("مفتاح الأسماء", () => {
  it("يوحّد الهمزات والياء والتاء المربوطة والمسافات", () => {
    expect(nameKey("عبد الله")).toBe(nameKey("عبدالله"));
    expect(nameKey("أحمد")).toBe(nameKey("احمد"));
    expect(nameKey("متوفى")).toBe(nameKey("متوفي"));
    expect(nameKey("فاطمة")).toBe(nameKey("فاطمه"));
  });
});

describe("اقتراح الأب عند الاستيراد", () => {
  it("يقترح الأب الوحيد المطابق بسلسلة الاسم ويؤكده بالعمر", () => {
    const father = person({ first: "محمود", father: "علان", grand: "سالم", birthDate: "1950-01-01" });
    const son = person({ first: "أحمد", father: "محمود", grand: "علان", motherName: "آمنة", birthDate: "1980-05-01" });
    const s = suggestFathers([father, son], [father, son]).get(son.key)!;
    expect(s.status).toBe("suggested");
    expect(s.ref).toBe(father.key);
    expect(s.preselect).toBe(true);
  });

  it("يرفض مرشحًا لا يتوافق عمره (أصغر من 15 سنة فرقًا) ولا يقترحه", () => {
    const tooYoung = person({ first: "محمود", father: "علان", grand: "سالم", birthDate: "1975-01-01" });
    const son = person({ first: "أحمد", father: "محمود", grand: "علان", birthDate: "1980-05-01" });
    const s = suggestFathers([son], [tooYoung, son]).get(son.key)!;
    expect(s.status).toBe("none");
    expect(s.reason).toContain("عمرهم");
  });

  it("عند تعدد المرشحين يختار الوحيد المتوافق عمره", () => {
    const oldEnough = person({ first: "محمد", father: "أحمد", grand: "سالم", birthDate: "1940-01-01" });
    const cousinTooYoung = person({ first: "محمد", father: "أحمد", grand: "خليل", birthDate: "1990-01-01" });
    const son = person({ first: "علي", father: "محمد", grand: "أحمد", birthDate: "1970-01-01" });
    const s = suggestFathers([son], [oldEnough, cousinTooYoung, son]).get(son.key)!;
    expect(s.status).toBe("suggested");
    expect(s.ref).toBe(oldEnough.key);
  });

  it("المكان يحسم التعادل عندما يتوافق عمر أكثر من مرشح", () => {
    const inRimal = person({ first: "محمد", father: "أحمد", birthDate: "1945-01-01", neighborhood: "الرمال" });
    const inShati = person({ first: "محمد", father: "أحمد", birthDate: "1946-01-01", neighborhood: "الشاطئ" });
    const son = person({ first: "علي", father: "محمد", grand: "أحمد", birthDate: "1975-01-01", neighborhood: "الرمال" });
    const s = suggestFathers([son], [inRimal, inShati, son]).get(son.key)!;
    expect(s.status).toBe("suggested");
    expect(s.ref).toBe(inRimal.key);
    expect(s.reason).toContain("المكان");
  });

  it("لا يختار عشوائيًا عند بقاء عدة آباء محتملين", () => {
    const a = person({ first: "محمد", father: "أحمد", birthDate: "1945-01-01" });
    const b = person({ first: "محمد", father: "أحمد", birthDate: "1946-01-01" });
    const son = person({ first: "علي", father: "محمد", grand: "أحمد", birthDate: "1975-01-01" });
    const s = suggestFathers([son], [a, b, son]).get(son.key)!;
    expect(s.status).toBe("ambiguous");
    expect(s.ref).toBeNull();
    expect(s.candidates.map((c) => c.ref).sort()).toEqual([a.key, b.key].sort());
  });

  it("اقتراح بالاسم فقط (بلا عمر ولا مكان) لا يُحدَّد مسبقًا", () => {
    const father = person({ first: "محمود", father: "علان" });
    const son = person({ first: "أحمد", father: "محمود", grand: "علان" });
    const s = suggestFathers([son], [father, son]).get(son.key)!;
    expect(s.status).toBe("suggested");
    expect(s.preselect).toBe(false);
  });

  it("الإخوة من أمّين مختلفتين مجموعتان، ويُقيَّم العمر لكل مجموعة على حدة", () => {
    const father = person({ first: "محمد", father: "أحمد", birthDate: "1940-01-01" });
    const fromAmna = person({ first: "علي", father: "محمد", grand: "أحمد", motherName: "آمنة", birthDate: "1965-01-01" });
    // ابن من أم أخرى وُلد حين كان الأب في الثامنة — يجب ألا يُفسد اقتراح إخوته من الأم الأولى
    const badDate = person({ first: "سعيد", father: "محمد", grand: "أحمد", motherName: "سلمى", birthDate: "1948-01-01" });
    const all = [father, fromAmna, badDate];
    const out = suggestFathers([fromAmna, badDate], all);
    expect(out.get(fromAmna.key)!.ref).toBe(father.key);
    expect(out.get(badDate.key)!.status).toBe("none");
  });

  it("لا يرشح أنثى ولا أحد أفراد مجموعة الإخوة نفسها", () => {
    const woman = person({ first: "محمد", father: "محمد", gender: "FEMALE", birthDate: "1940-01-01" });
    const brother = person({ first: "محمد", father: "محمد", grand: "محمد", birthDate: "1970-01-01" });
    const s = suggestFathers([brother], [woman, brother]).get(brother.key)!;
    expect(s.status).toBe("none");
  });

  it("لا يقترح شيئًا عند نقص اسم الأب أو الجد", () => {
    const son = person({ first: "أحمد", father: "محمود" });
    expect(suggestFathers([son], [son]).get(son.key)!.status).toBe("none");
  });
});
