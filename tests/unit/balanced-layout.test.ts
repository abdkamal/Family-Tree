import { describe, expect, it } from "vitest";
import { layoutTree, verifyBalancedLayout } from "@/components/tree/elk-layout";

describe("balanced family layout", () => {
  it("keeps each family connector outside unrelated cards", async () => {
    const nodeIds = ["root", "a", "b", "c", "d", "a1", "a2", "b1", "b2", "c1", "d1", "d2"];
    const edges = [
      ["root", "a"], ["root", "b"], ["root", "c"], ["root", "d"],
      ["a", "a1"], ["a", "a2"], ["b", "b1"], ["b", "b2"], ["c", "c1"], ["d", "d1"], ["d", "d2"],
    ].map(([source, target]) => ({ source: source!, target: target! }));
    const input = { nodeIds, edges, mode: "balanced" as const, simple: true, viewport: { width: 1024, height: 720 } };
    const result = await layoutTree(input);
    const verification = verifyBalancedLayout(input, result);

    expect(result.routes).toHaveLength(edges.length);
    // الإخوة المباشرون لا يلتفون إلى صف تالٍ مهما اتسع الفرع.
    expect(new Set(["a", "b", "c", "d"].map((id) => result.positions.get(id)!.y))).toHaveLength(1);
    expect(verification).toEqual({ nodeOverlaps: 0, edgeNodeIntersections: 0, edgeCrossings: 0 });
  });

  it("stacks a leaf-only sibling group compactly", async () => {
    const input = {
      nodeIds: ["parent", "one", "two", "three"],
      edges: [{ source: "parent", target: "one" }, { source: "parent", target: "two" }, { source: "parent", target: "three" }],
      mode: "balanced" as const,
      simple: true,
    };
    const result = await layoutTree(input);
    const ys = ["one", "two", "three"].map((id) => result.positions.get(id)!.y);
    expect(new Set(ys).size).toBe(3);
    expect(result.positions.get("one")!.x).toBe(result.positions.get("two")!.x);
  });

  it("reserves the full card height so full-view cards never overlap", async () => {
    const input = {
      nodeIds: ["parent", "one", "two", "three"],
      edges: [{ source: "parent", target: "one" }, { source: "parent", target: "two" }, { source: "parent", target: "three" }],
      mode: "balanced" as const,
      simple: false,
    };
    const result = await layoutTree(input);
    expect(verifyBalancedLayout(input, result).nodeOverlaps).toBe(0);
  });
});
