import { describe, it, expect } from "vitest";
import { computeAge, yearsBetween, formatDateAr, toISODate, todayInTimezone } from "@/lib/age";

const NOW = new Date("2026-08-18T12:00:00.000Z");

describe("yearsBetween", () => {
  it("عيد الميلاد مرّ هذا العام", () => {
    expect(yearsBetween("1980-03-15", NOW)).toBe(46);
  });
  it("عيد الميلاد لم يأتِ بعد", () => {
    expect(yearsBetween("1980-12-31", NOW)).toBe(45);
  });
  it("نفس يوم الميلاد يُحتسب سنة كاملة", () => {
    expect(yearsBetween("2000-08-18", NOW)).toBe(26);
  });
  it("يتعامل مع 29 فبراير", () => {
    // مولود 2000-02-29: في السنة غير الكبيسة عيده 28/2 (نفس قاعدة أعياد الميلاد)
    expect(yearsBetween("2000-02-29", new Date("2026-02-27T00:00:00Z"))).toBe(25);
    expect(yearsBetween("2000-02-29", new Date("2026-02-28T00:00:00Z"))).toBe(26);
    expect(yearsBetween("2000-02-29", new Date("2026-03-01T00:00:00Z"))).toBe(26);
    // سنة كبيسة: يبقى 29/2
    expect(yearsBetween("2000-02-29", new Date("2028-02-28T00:00:00Z"))).toBe(27);
    expect(yearsBetween("2000-02-29", new Date("2028-02-29T00:00:00Z"))).toBe(28);
  });
});

describe("todayInTimezone", () => {
  it("يحسب اليوم المحلي لا اليوم بتوقيت UTC", () => {
    const late = new Date("2026-08-18T22:30:00Z"); // بعد منتصف الليل في غزة (UTC+3 صيفًا)
    expect(todayInTimezone("Asia/Gaza", late).toISOString().slice(0, 10)).toBe("2026-08-19");
    expect(todayInTimezone("UTC", late).toISOString().slice(0, 10)).toBe("2026-08-18");
  });
  it("منطقة غير صالحة ترجع إلى UTC", () => {
    expect(todayInTimezone("Not/AZone", new Date("2026-08-18T22:30:00Z")).toISOString().slice(0, 10)).toBe("2026-08-18");
  });
});

describe("computeAge", () => {
  it("حيّ بميلاد معروف", () => {
    const r = computeAge({
      birthDate: "1980-03-15",
      lifeStatus: "ALIVE",
      deathDate: null,
      now: NOW,
    });
    expect(r.years).toBe(46);
    expect(r.label).toBe("46 سنة");
  });

  it("حيّ بميلاد مجهول", () => {
    const r = computeAge({
      birthDate: null,
      lifeStatus: "ALIVE",
      deathDate: null,
      now: NOW,
    });
    expect(r.years).toBeNull();
    expect(r.label).toBe("غير معروف");
  });

  it("متوفى بميلاد ووفاة معروفين => عمر الوفاة", () => {
    const r = computeAge({
      birthDate: "1900-01-01",
      lifeStatus: "DECEASED",
      deathDate: "1975-06-01",
      now: NOW,
    });
    expect(r.years).toBe(75);
    expect(r.label).toBe("توفي عن عمر 75 سنة");
  });

  it("متوفى بوفاة مجهولة => 'متوفى' بلا عمر حالي", () => {
    const r = computeAge({
      birthDate: "1900-01-01",
      lifeStatus: "DECEASED",
      deathDate: null,
      now: NOW,
    });
    expect(r.years).toBeNull();
    expect(r.label).toBe("متوفى");
  });
});

describe("formatDateAr / toISODate", () => {
  it("يعرض dd/mm/yyyy", () => {
    expect(formatDateAr("1980-03-15")).toBe("15/03/1980");
  });
  it("يعيد ISO", () => {
    expect(toISODate("1980-03-15")).toBe("1980-03-15");
  });
  it("null للقيم الفارغة", () => {
    expect(formatDateAr(null)).toBeNull();
    expect(toISODate(null)).toBeNull();
  });
});
