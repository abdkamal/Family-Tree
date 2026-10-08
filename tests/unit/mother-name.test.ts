import { describe, expect, it } from "vitest";
import { shownMotherName } from "@/lib/names";
import { toPayload, type PersonFormValues } from "@/components/PersonForm";

const values = {
  firstName: "ولد",
  fatherName: "",
  grandfatherName: "",
  motherName: "فاطمة علي",
  familyName: "",
  gender: "MALE",
  nationalId: "",
  birthDate: "",
  lifeStatus: "ALIVE",
  maritalStatus: "",
  deathDate: "",
  phone: "",
  whatsapp: "",
  residence: "",
  country: "",
  districtRegion: "",
  governorate: "",
  city: "",
  neighborhood: "",
  kunya: "",
  kunyaMode: "AUTO",
  educationLevel: "",
  universitySpecialization: "",
  skills: "",
  hobbies: "",
  notes: "",
} satisfies PersonFormValues;

describe("اسم الأم المرتبطة", () => {
  it("يعرض النص المخزّن وإلا اسم الأم المرتبطة", () => {
    expect(shownMotherName("هند", "فاطمة")).toBe("هند");
    expect(shownMotherName("  ", "فاطمة علي")).toBe("فاطمة علي");
    expect(shownMotherName(null, null)).toBeNull();
  });

  it("لا يرسل اسم الأم التلقائي إن لم يُمس", () => {
    const payload = toPayload(values, { omitKeys: ["motherName"] });
    expect(payload.motherName).toBeUndefined();
    expect(toPayload(values).motherName).toBe("فاطمة علي");
  });
});
