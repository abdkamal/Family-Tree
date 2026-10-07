import { describe, expect, it } from "vitest";
import { isReachableInMap, reachabilityMap } from "@/lib/tree-attach";
import {
  planHealthRepair,
  scanDataHealth,
  type HealthInput,
  type HealthPerson,
} from "@/lib/data-health";
import { planOrphanRepair, type RepairPerson } from "@/lib/tree-repair";

function person(partial: Partial<HealthPerson> & { id: string }): HealthPerson {
  return {
    fullName: partial.fullName ?? partial.id,
    gender: "MALE",
    lifeStatus: "ALIVE",
    isArchived: false,
    isBranchRoot: false,
    treeParentId: null,
    firstName: partial.firstName ?? partial.fullName ?? partial.id,
    fatherName: null,
    grandfatherName: null,
    familyName: null,
    birthDate: "1990-01-01",
    nationalId: partial.id,
    motherName: "أم",
    ...partial,
  };
}

function scan(partial: Partial<HealthInput> & { people: HealthPerson[] }) {
  return scanDataHealth({
    parentLinks: [],
    spouses: [],
    rootPersonId: null,
    ...partial,
  });
}

describe("data health detector", () => {
  it("يطابق reachabilityMap مع isReachableInMap بما فيه الدائرة", () => {
    const people = [
      person({ id: "root", isBranchRoot: true, treeParentId: null }),
      person({ id: "child", treeParentId: "root" }),
      person({ id: "a", treeParentId: "b" }),
      person({ id: "b", treeParentId: "a" }),
      person({ id: "orphan", treeParentId: "missing" }),
    ];
    const get = (id: string) => {
      const found = people.find((item) => item.id === id);
      return found
        ? { isBranchRoot: found.isBranchRoot, treeParentId: found.treeParentId, isArchived: found.isArchived }
        : undefined;
    };
    const map = reachabilityMap(people.map((item) => item.id), get, "root");
    for (const item of people) {
      expect(map.get(item.id)).toBe(isReachableInMap(item.id, get, "root"));
    }
    expect(map.get("child")).toBe(true);
    expect(map.get("a")).toBe(false);
    expect(map.get("orphan")).toBe(false);
  });

  it("الفرع الذي أبوه غير موجود خطأ، والزوج خارج الرسم معلومة", () => {
    const hidden = scan({
      people: [
        person({ id: "root", isBranchRoot: true }),
        person({ id: "hidden", fullName: "فرع مخفي", treeParentId: "gone" }),
        person({ id: "wife", fullName: "زوجة", gender: "FEMALE" }),
      ],
      spouses: [{ personAId: "root", personBId: "wife" }],
    });
    const branch = hidden.issues.find((issue) => issue.code === "UNREACHABLE_BRANCH");
    expect(branch?.severity).toBe("ERROR");
    expect(branch?.personIds).toEqual(["hidden"]);
    expect(branch?.repairable).toBe(true);
    const outside = hidden.issues.find((issue) => issue.code === "SPOUSE_OUTSIDE");
    expect(outside?.severity).toBe("INFO");
    expect(outside?.message).toContain("خارج الرسم عمدًا");
    expect(hidden.issues.some((issue) => issue.code === "UNREACHABLE_BRANCH" && issue.personIds.includes("wife"))).toBe(false);
  });

  it("من بلا موضع ولا أبناء خارج الرسم ولو لم يكن زوجًا", () => {
    const report = scan({
      people: [
        person({ id: "root", isBranchRoot: true }),
        person({ id: "inlaw", fullName: "نسيب", gender: "FEMALE" }),
      ],
    });
    const outside = report.issues.find((issue) => issue.code === "SPOUSE_OUTSIDE");
    expect(outside?.severity).toBe("INFO");
    expect(outside?.repairable).toBe(false);
    expect(outside?.message).toContain("خارج الرسم عمدًا");
    expect(outside?.personIds).toEqual(["inlaw"]);
    expect(report.issues.some((issue) => issue.code === "UNREACHABLE_BRANCH")).toBe(false);
  });

  it("رأس السلسلة المكسور يُصلح ولو كان متزوجًا، لا ابنه", () => {
    const input: HealthInput = {
      rootPersonId: null,
      parentLinks: [],
      spouses: [{ personAId: "head", personBId: "root" }],
      people: [
        person({ id: "root", isBranchRoot: true }),
        person({ id: "head", fullName: "الزوج", treeParentId: "gone" }),
        person({ id: "child", fullName: "الابن", treeParentId: "head" }),
      ],
    };
    const report = scan(input);
    const branch = report.issues.find((issue) => issue.code === "UNREACHABLE_BRANCH");
    expect(branch?.personIds[0]).toBe("head");
    expect(branch?.personIds).toContain("child");
    expect(report.issues.some((issue) => issue.code === "SPOUSE_OUTSIDE" && issue.personIds.includes("head"))).toBe(false);
    const plan = planHealthRepair(input, { code: "UNREACHABLE_BRANCH", all: true });
    expect(plan.promoteIds).toEqual(["head"]);
    expect(plan.clearTreeParent).toBe(true);
  });

  it("بلا جذور فروع: من لا أب شجري له بذرة، والإصلاح يعلّمهم كلهم", () => {
    const input: HealthInput = {
      rootPersonId: null,
      parentLinks: [],
      spouses: [],
      people: [
        person({ id: "seed", fullName: "بذرة" }),
        person({ id: "other", fullName: "أخرى" }),
        person({ id: "head", fullName: "مخفي", treeParentId: "gone" }),
        person({ id: "child", fullName: "ابن المخفي", treeParentId: "head" }),
      ],
    };
    const report = scan(input);
    const branch = report.issues.find((issue) => issue.code === "UNREACHABLE_BRANCH");
    expect(branch?.personIds).toEqual(["head", "child"]);
    expect(report.issues.some((issue) => issue.personIds.includes("seed") && issue.code === "UNREACHABLE_BRANCH")).toBe(false);
    const plan = planHealthRepair(input, { code: "UNREACHABLE_BRANCH", personId: "head" });
    expect(plan.promoteIds.sort()).toEqual(["head", "other", "seed"]);
    expect(plan.note).toContain("لا توجد جذور");
    expect(plan.clearTreeParent).toBe(true);
  });

  it("تصنيف الفحص يطابق planOrphanRepair", () => {
    const rows = [
      person({ id: "root", isBranchRoot: true }),
      person({ id: "wife", fullName: "زوجة" }),
      person({ id: "top", fullName: "يتيم" }),
      person({ id: "kid", treeParentId: "top" }),
      person({ id: "lost", treeParentId: "missing" }),
    ];
    const repairPeople: RepairPerson[] = rows.map((item) => ({
      id: item.id,
      fullName: item.fullName,
      isArchived: item.isArchived,
      isBranchRoot: item.isBranchRoot,
      treeParentId: item.treeParentId,
    }));
    const repair = planOrphanRepair(repairPeople);
    const report = scan({ people: rows });
    const heads = report.issues.filter((issue) => issue.code === "UNREACHABLE_BRANCH").map((issue) => issue.personIds[0]).sort();
    expect(heads).toEqual(repair.promote.map((item) => item.id).sort());
    expect(report.issues.find((issue) => issue.code === "SPOUSE_OUTSIDE")?.personIds).toEqual(
      repair.unattached.map((item) => item.id),
    );
  });

  it("إصلاح الجذر يعلّمه دون مسح أبيه الشجري", () => {
    const input: HealthInput = {
      rootPersonId: "root",
      parentLinks: [],
      spouses: [],
      people: [
        person({ id: "dad", isBranchRoot: true }),
        person({ id: "root", treeParentId: "dad" }),
      ],
    };
    const plan = planHealthRepair(input, { code: "ROOT_INVALID" });
    expect(plan.promoteIds).toEqual(["root"]);
    expect(plan.clearTreeParent).toBe(false);
    expect(plan.note).toContain("أبوه الشجري");
  });

  it("زوج له رابط ابن ويبقى مخفيًا يُعد خطأ لا معلومة", () => {
    const report = scan({
      people: [person({ id: "wife", gender: "FEMALE", treeParentId: "gone" })],
      spouses: [{ personAId: "wife", personBId: "other" }],
      parentLinks: [{ parentId: "gone", childId: "wife", parentRole: "MOTHER" }],
    });
    expect(report.issues.some((issue) => issue.code === "UNREACHABLE_BRANCH")).toBe(true);
    expect(report.issues.some((issue) => issue.code === "SPOUSE_OUTSIDE")).toBe(false);
  });

  it("يرصد دائرة الشجرة ودائرة النسب وتعارض الجنس", () => {
    const report = scan({
      people: [
        person({ id: "a", isBranchRoot: true, treeParentId: "b", gender: "FEMALE" }),
        person({ id: "b", isBranchRoot: true, treeParentId: "a" }),
      ],
      parentLinks: [
        { parentId: "a", childId: "b", parentRole: "FATHER" },
        { parentId: "b", childId: "a", parentRole: "MOTHER" },
      ],
    });
    expect(report.issues.some((issue) => issue.code === "TREE_CYCLE")).toBe(true);
    expect(report.issues.some((issue) => issue.code === "LINEAGE_CYCLE")).toBe(true);
    expect(report.issues.some((issue) => issue.code === "ROLE_GENDER_MISMATCH")).toBe(true);
    expect(report.issues.some((issue) => issue.code === "UNREACHABLE_BRANCH")).toBe(false);
  });

  it("الجذر المفقود أو غير المعلَّم خطأ، والأب الشجري بلا نسب تنبيه", () => {
    const missing = scan({ people: [person({ id: "root", isBranchRoot: true })], rootPersonId: "absent" });
    expect(missing.issues.find((issue) => issue.code === "ROOT_INVALID")?.repairable).toBe(false);

    const unmarked = scan({
      people: [person({ id: "root", isBranchRoot: false })],
      rootPersonId: "root",
    });
    expect(unmarked.issues.find((issue) => issue.code === "ROOT_INVALID")?.repairable).toBe(true);

    const mismatch = scan({
      people: [
        person({ id: "dad", isBranchRoot: true }),
        person({ id: "son", treeParentId: "dad" }),
      ],
    });
    expect(mismatch.issues.some((issue) => issue.code === "TREE_LINEAGE_MISMATCH" && issue.personIds.includes("son"))).toBe(true);
    expect(mismatch.issues.some((issue) => issue.code === "UNREACHABLE_BRANCH")).toBe(false);
  });

  it("التطابق بالاسم الرباعي وتاريخ الميلاد تنبيه، والهوية لا تُفحص لأنها فريدة", () => {
    const report = scan({
      people: [
        person({
          id: "1",
          isBranchRoot: true,
          firstName: "علي",
          fatherName: "محمد",
          grandfatherName: "أحمد",
          familyName: "أبو عقول",
          birthDate: "1990-02-02",
        }),
        person({
          id: "2",
          isBranchRoot: true,
          firstName: "علي",
          fatherName: "محمد",
          grandfatherName: "أحمد",
          familyName: "أبو عقول",
          birthDate: "1990-02-02",
        }),
        person({
          id: "3",
          isBranchRoot: true,
          firstName: "علي",
          fatherName: "محمد",
          grandfatherName: "أحمد",
          familyName: "أبو عقول",
          birthDate: "1991-02-02",
        }),
      ],
    });
    const duplicates = report.issues.filter((issue) => issue.code === "DUPLICATE_CANDIDATE");
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]?.personIds.sort()).toEqual(["1", "2"]);
  });

  it("نواقص النموذج معلومة بعدد الأحياء فقط", () => {
    const report = scan({
      people: [
        person({ id: "alive", isBranchRoot: true, nationalId: null, motherName: null }),
        person({ id: "dead", isBranchRoot: true, lifeStatus: "DECEASED", nationalId: null, birthDate: null, motherName: null }),
        person({ id: "complete", isBranchRoot: true }),
      ],
    });
    const missing = report.issues.find((issue) => issue.code === "MISSING_FORM_KEYS");
    expect(missing?.severity).toBe("INFO");
    expect(missing?.personIds).toEqual(["alive"]);
  });

  it("المعاينة ترقّي رأس الفرع فقط وتذكر من سيظهر", () => {
    const input: HealthInput = {
      rootPersonId: null,
      parentLinks: [],
      spouses: [],
      people: [
        person({ id: "anchor", isBranchRoot: true, fullName: "أصل" }),
        person({ id: "head", fullName: "الرأس", treeParentId: "gone" }),
        person({ id: "child", fullName: "الابن", treeParentId: "head" }),
        person({ id: "wife", fullName: "الزوجة", gender: "FEMALE" }),
      ],
    };
    input.spouses = [{ personAId: "wife", personBId: "other" }];
    const plan = planHealthRepair(input, { code: "UNREACHABLE_BRANCH", all: true });
    expect(plan.promoteIds).toEqual(["head"]);
    expect(plan.people.map((item) => item.id).sort()).toEqual(["child", "head"]);
  });

  it("يفحص 20 ألف شخص في أقل من ثانيتين", () => {
    const people: HealthPerson[] = [person({ id: "p0", isBranchRoot: true, fullName: "جذر" })];
    for (let index = 1; index < 20_000; index++) {
      people.push(
        person({
          id: `p${index}`,
          fullName: `شخص ${index}`,
          firstName: "شخص",
          fatherName: "أب",
          grandfatherName: "جد",
          familyName: `ع${index}`,
          treeParentId: `p${index - 1}`,
          birthDate: "2001-03-04",
          nationalId: `id-${index}`,
          motherName: "أم",
        }),
      );
    }
    const started = performance.now();
    const report = scan({ people });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(report.errors).toBe(0);
  });
});
