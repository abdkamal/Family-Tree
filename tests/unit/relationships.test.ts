import { describe, it, expect } from "vitest";
import {
  orderedPair,
  wouldCreateAncestryCycle,
  wouldCreateTreeCycle,
  inferSiblingIds,
} from "@/lib/relationships";

describe("orderedPair", () => {
  it("يرتّب المعرّفين ترتيبًا ثابتًا", () => {
    expect(orderedPair("b", "a")).toEqual(["a", "b"]);
    expect(orderedPair("a", "b")).toEqual(["a", "b"]);
  });
});

describe("wouldCreateAncestryCycle", () => {
  // شجرة: grand -> dad -> me
  const parents: Record<string, string[]> = {
    me: ["dad"],
    dad: ["grand"],
    grand: [],
  };
  const getParents = (id: string) => parents[id] ?? [];

  it("يمنع أن يكون الشخص والد نفسه", () => {
    expect(wouldCreateAncestryCycle("me", "me", getParents)).toBe(true);
  });
  it("يكتشف الدائرة (جعل الحفيد جدًّا)", () => {
    // إضافة me كوالد لـ grand => دائرة
    expect(wouldCreateAncestryCycle("me", "grand", getParents)).toBe(true);
  });
  it("يسمح بعلاقة صحيحة", () => {
    expect(wouldCreateAncestryCycle("dad", "newchild", getParents)).toBe(false);
  });
});

describe("wouldCreateTreeCycle", () => {
  const tp: Record<string, string | null> = {
    me: "dad",
    dad: "grand",
    grand: null,
  };
  const getTreeParent = (id: string) => tp[id] ?? null;

  it("يمنع الدائرة الشجرية", () => {
    expect(wouldCreateTreeCycle("grand", "me", getTreeParent)).toBe(true);
  });
  it("يسمح بأب شجري صالح", () => {
    expect(wouldCreateTreeCycle("newnode", "dad", getTreeParent)).toBe(false);
  });
});

describe("inferSiblingIds", () => {
  const edges = [
    { parentId: "dad", childId: "a" },
    { parentId: "dad", childId: "b" },
    { parentId: "mom", childId: "b" },
    { parentId: "mom", childId: "c" },
  ];
  it("يستنتج الإخوة من الآباء المشتركين", () => {
    // a يشارك dad مع b
    expect(inferSiblingIds("a", edges).sort()).toEqual(["b"]);
    // b يشارك dad مع a و mom مع c
    expect(inferSiblingIds("b", edges).sort()).toEqual(["a", "c"]);
  });
  it("لا يشمل الشخص نفسه", () => {
    expect(inferSiblingIds("a", edges)).not.toContain("a");
  });
});
