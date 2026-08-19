import { describe, it, expect } from "vitest";
import { matchesFilters, type FilterablePerson } from "@/lib/filters";

const base: FilterablePerson = {
  gender: "MALE",
  birthDate: null,
  lifeStatus: "ALIVE",
  deathDate: null,
  residence: null,
  country: null,
  governorate: null,
  city: null,
  neighborhood: null,
};

describe("فلاتر المكان المنظّم", () => {
  it("فلتر المحافظة", () => {
    const p = { ...base, governorate: "غزة" };
    expect(matchesFilters(p, { governorate: "غزة" })).toBe(true);
    expect(matchesFilters(p, { governorate: "خانيونس" })).toBe(false);
  });

  it("فلتر المدينة والحي معًا (AND)", () => {
    const p = { ...base, city: "غزة", neighborhood: "الرمال" };
    expect(matchesFilters(p, { city: "غزة", neighborhood: "الرمال" })).toBe(true);
    expect(matchesFilters(p, { city: "غزة", neighborhood: "الزيتون" })).toBe(false);
  });
});

describe("داخل/خارج الدولة الأساسية", () => {
  const inside = { ...base, country: "فلسطين" };
  const outside = { ...base, country: "مصر" };
  const unknown = { ...base, country: null };
  const c = (scope: "inside" | "outside" | "unknown") => ({
    countryScope: scope,
    baseCountry: "فلسطين",
  });

  it("داخل", () => {
    expect(matchesFilters(inside, c("inside"))).toBe(true);
    expect(matchesFilters(outside, c("inside"))).toBe(false);
    expect(matchesFilters(unknown, c("inside"))).toBe(false);
  });
  it("خارج", () => {
    expect(matchesFilters(outside, c("outside"))).toBe(true);
    expect(matchesFilters(inside, c("outside"))).toBe(false);
    expect(matchesFilters(unknown, c("outside"))).toBe(false);
  });
  it("غير معروف", () => {
    expect(matchesFilters(unknown, c("unknown"))).toBe(true);
    expect(matchesFilters(inside, c("unknown"))).toBe(false);
  });
});
