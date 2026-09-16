import { describe, expect, it } from "vitest";
import { personAuditChanges } from "@/lib/audit";

const person = {
  firstName: "أحمد", fatherName: "محمد", grandfatherName: null, motherName: null, familyName: "أبوعون",
  gender: "MALE" as const, birthDate: new Date("1990-01-01T00:00:00.000Z"), lifeStatus: "ALIVE" as const,
  deathDate: null, country: "فلسطين", districtRegion: null, governorate: null, city: null, neighborhood: null,
  kunya: null, educationLevel: null, universitySpecialization: null, skills: null, hobbies: null, notes: null,
  nationalId: null, phone: null, whatsapp: null,
};

describe("تفاصيل سجل التدقيق للشخص", () => {
  it("يعرض الحقول المتغيرة وقيمها غير الحساسة", () => {
    const changes = personAuditChanges(person, { ...person, city: "غزة", country: "قطر" });
    expect(changes).toEqual(expect.arrayContaining([
      { field: "الدولة", from: "فلسطين", to: "قطر", sensitive: false },
      { field: "المدينة", from: "فارغ", to: "غزة", sensitive: false },
    ]));
  });

  it("لا يخزن نص قيمة رقم الواتساب", () => {
    const changes = personAuditChanges(person, { ...person, whatsapp: "+970591234567" });
    expect(changes).toContainEqual({ field: "رقم الواتساب", from: "فارغ", to: "تمت القيمة", sensitive: true });
  });
});
