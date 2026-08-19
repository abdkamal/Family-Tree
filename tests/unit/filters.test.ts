import { describe, it, expect } from "vitest";
import { matchesFilters, type FilterablePerson } from "@/lib/filters";

const NOW = new Date("2026-08-18T12:00:00.000Z");

const male18: FilterablePerson = {
  gender: "MALE",
  birthDate: "2000-01-01",
  lifeStatus: "ALIVE",
  deathDate: null,
  residence: "غزة",
};
const femaleChild: FilterablePerson = {
  gender: "FEMALE",
  birthDate: "2020-01-01",
  lifeStatus: "ALIVE",
  deathDate: null,
  residence: "رفح",
};
const deceased: FilterablePerson = {
  gender: "MALE",
  birthDate: "1900-01-01",
  lifeStatus: "DECEASED",
  deathDate: "1980-01-01",
  residence: "غزة",
};
const unknownAge: FilterablePerson = {
  gender: "MALE",
  birthDate: null,
  lifeStatus: "ALIVE",
  deathDate: null,
  residence: "غزة",
};

describe("matchesFilters", () => {
  it("فلتر الجنس", () => {
    expect(matchesFilters(male18, { gender: "MALE", now: NOW })).toBe(true);
    expect(matchesFilters(femaleChild, { gender: "MALE", now: NOW })).toBe(false);
  });

  it("العمر >= 18", () => {
    expect(matchesFilters(male18, { minAge: 18, now: NOW })).toBe(true);
    expect(matchesFilters(femaleChild, { minAge: 18, now: NOW })).toBe(false);
  });

  it("العمر الأقصى", () => {
    expect(matchesFilters(femaleChild, { maxAge: 10, now: NOW })).toBe(true);
    expect(matchesFilters(male18, { maxAge: 10, now: NOW })).toBe(false);
  });

  it("الحالة حي/متوفى", () => {
    expect(matchesFilters(deceased, { lifeStatus: "DECEASED", now: NOW })).toBe(true);
    expect(matchesFilters(deceased, { lifeStatus: "ALIVE", now: NOW })).toBe(false);
  });

  it("الإقامة (تطابق جزئي)", () => {
    expect(matchesFilters(male18, { residence: "غزة", now: NOW })).toBe(true);
    expect(matchesFilters(femaleChild, { residence: "غزة", now: NOW })).toBe(false);
  });

  it("مجهول العمر يُستبعد افتراضيًا من فلتر العمر", () => {
    expect(matchesFilters(unknownAge, { minAge: 18, now: NOW })).toBe(false);
    expect(
      matchesFilters(unknownAge, { minAge: 18, includeUnknownAge: true, now: NOW }),
    ).toBe(true);
  });

  it("دمج AND: ذكر + حي + >=18 + غزة", () => {
    const crit = {
      gender: "MALE" as const,
      lifeStatus: "ALIVE" as const,
      minAge: 18,
      residence: "غزة",
      now: NOW,
    };
    expect(matchesFilters(male18, crit)).toBe(true);
    expect(matchesFilters(femaleChild, crit)).toBe(false);
    expect(matchesFilters(deceased, crit)).toBe(false);
  });

  it("عمر الوفاة يُستخدم للمتوفى في فلتر العمر", () => {
    // توفي عن 80 => يطابق >=70
    expect(matchesFilters(deceased, { minAge: 70, now: NOW })).toBe(true);
    expect(matchesFilters(deceased, { maxAge: 50, now: NOW })).toBe(false);
  });

  it("حدود العمر عند تاريخ مرجعي (18+ في 01/01/2027)", () => {
    const ref = new Date("2027-01-01T00:00:00.000Z");
    const bornJan1: FilterablePerson = {
      gender: "MALE",
      birthDate: "2009-01-01",
      lifeStatus: "ALIVE",
      deathDate: null,
      residence: null,
    };
    const bornJan2: FilterablePerson = {
      gender: "MALE",
      birthDate: "2009-01-02",
      lifeStatus: "ALIVE",
      deathDate: null,
      residence: null,
    };
    // في 2027-01-01: مواليد 01/01/2009 عمره 18 بالضبط => يدخل
    expect(matchesFilters(bornJan1, { minAge: 18, now: ref })).toBe(true);
    // مواليد 02/01/2009 ما زال 17 => لا يدخل
    expect(matchesFilters(bornJan2, { minAge: 18, now: ref })).toBe(false);
  });
});
