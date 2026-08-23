import { describe, expect, it } from "vitest";
import { birthdayDateLabel, calculateUpcomingBirthdays, daysUntilLabel } from "@/lib/birthdays";

describe("calculateUpcomingBirthdays", () => {
  it("returns the next 30 days sorted by nearest birthday", () => {
    const result = calculateUpcomingBirthdays([
      { id: "later", fullName: "لاحق", birthDate: new Date("2000-09-10T00:00:00Z") },
      { id: "today", fullName: "اليوم", birthDate: new Date("1990-08-23T00:00:00Z") },
      { id: "soon", fullName: "قريب", birthDate: new Date("2005-08-25T00:00:00Z") },
      { id: "outside", fullName: "بعيد", birthDate: new Date("2001-10-01T00:00:00Z") },
    ], new Date("2026-08-23T18:00:00Z"), 30);

    expect(result.map((person) => person.id)).toEqual(["today", "soon", "later"]);
    expect(result.map((person) => person.daysUntil)).toEqual([0, 2, 18]);
    expect(result.map((person) => person.turningAge)).toEqual([36, 21, 26]);
  });

  it("moves a passed birthday to next year", () => {
    const [result] = calculateUpcomingBirthdays([
      { id: "new-year", fullName: "بداية العام", birthDate: new Date("2000-01-02T00:00:00Z") },
    ], new Date("2026-12-20T00:00:00Z"), 30);

    expect(result!.nextBirthday.toISOString().slice(0, 10)).toBe("2027-01-02");
    expect(result!.daysUntil).toBe(13);
    expect(result!.turningAge).toBe(27);
  });

  it("uses February 28 for leap-day birthdays in non-leap years", () => {
    const [result] = calculateUpcomingBirthdays([
      { id: "leap", fullName: "كبيس", birthDate: new Date("2000-02-29T00:00:00Z") },
    ], new Date("2026-02-20T00:00:00Z"), 10);

    expect(result!.nextBirthday.toISOString().slice(0, 10)).toBe("2026-02-28");
  });
});

describe("daysUntilLabel", () => {
  it("uses friendly labels for nearest days", () => {
    expect(daysUntilLabel(0)).toBe("اليوم");
    expect(daysUntilLabel(1)).toBe("غدًا");
    expect(daysUntilLabel(2)).toBe("بعد يومين");
  });
});

describe("birthdayDateLabel", () => {
  it("uses the commonly understood Arabic month names", () => {
    expect(birthdayDateLabel(new Date("2026-08-25T00:00:00Z"))).toContain("أغسطس");
    expect(birthdayDateLabel(new Date("2026-09-03T00:00:00Z"))).toContain("سبتمبر");
  });
});
