import { describe, it, expect } from "vitest";
import { isReachableInMap, type TreePosition } from "@/lib/tree-attach";
import { planOrphanRepair, type RepairPerson } from "@/lib/tree-repair";

const pos = (o: Partial<TreePosition>): TreePosition => ({
  isBranchRoot: false,
  treeParentId: null,
  isArchived: false,
  ...o,
});

describe("isReachableInMap", () => {
  const map: Record<string, TreePosition> = {
    root: pos({ isBranchRoot: true }),
    kid: pos({ treeParentId: "root" }),
    wife: pos({}),
    archivedDad: pos({ isBranchRoot: true, isArchived: true }),
    underArchived: pos({ treeParentId: "archivedDad" }),
    a: pos({ treeParentId: "b" }),
    b: pos({ treeParentId: "a" }),
  };
  const get = (id: string) => map[id];

  it("جذر الفرع والأبناء تحته مرئيون", () => {
    expect(isReachableInMap("root", get)).toBe(true);
    expect(isReachableInMap("kid", get)).toBe(true);
  });
  it("من بلا أب شجري وليس جذرًا غير مرئي", () => {
    expect(isReachableInMap("wife", get)).toBe(false);
  });
  it("المؤرشف وما تحته غير مرئي", () => {
    expect(isReachableInMap("archivedDad", get)).toBe(false);
    expect(isReachableInMap("underArchived", get)).toBe(false);
  });
  it("الدائرة وغير الموجود غير مرئيين", () => {
    expect(isReachableInMap("a", get)).toBe(false);
    expect(isReachableInMap("ghost", get)).toBe(false);
  });
});

describe("planOrphanRepair", () => {
  const p = (id: string, o: Partial<RepairPerson> = {}): RepairPerson => ({
    id,
    fullName: id,
    isArchived: false,
    isBranchRoot: false,
    treeParentId: null,
    ...o,
  });

  it("يرقّي الفرع اليتيم وابن الأب المؤرشف ولا يمسّ الزوجات", () => {
    const people = [
      p("root", { isBranchRoot: true }),
      p("ok", { treeParentId: "root" }),
      p("wife"), // خارج الشجرة بلا أبناء
      p("orphanTop"), // له ابن شجري ولا يظهر
      p("orphanKid", { treeParentId: "orphanTop" }),
      p("oldDad", { isArchived: true }),
      p("sonOfArchived", { treeParentId: "oldDad" }),
    ];
    const plan = planOrphanRepair(people);
    expect(plan.promote.map((x) => x.id).sort()).toEqual(["orphanTop", "sonOfArchived"]);
    expect(plan.unattached.map((x) => x.id)).toEqual(["wife"]);
    expect(plan.cycles).toEqual([]);
  });

  it("includeUnattached يرقّي غير المرتبطين أيضًا", () => {
    const plan = planOrphanRepair([p("wife")], { includeUnattached: true });
    expect(plan.promote.map((x) => x.id)).toEqual(["wife"]);
  });

  it("يبلّغ عن الدوائر ولا يرقّيها", () => {
    const plan = planOrphanRepair([
      p("a", { treeParentId: "b" }),
      p("b", { treeParentId: "a" }),
    ]);
    expect(plan.cycles.map((x) => x.id).sort()).toEqual(["a", "b"]);
    expect(plan.promote).toEqual([]);
  });

  it("متكرر: لا شيء بعد الإصلاح", () => {
    const people = [p("top", { isBranchRoot: true }), p("kid", { treeParentId: "top" })];
    const plan = planOrphanRepair(people);
    expect(plan.promote).toEqual([]);
  });
});
