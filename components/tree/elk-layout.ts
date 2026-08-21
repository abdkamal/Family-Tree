import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";

const elk = new ELK();

export const NODE_WIDTH = 196;
export const NODE_HEIGHT = 138;

export interface LayoutInput {
  nodeIds: string[];
  edges: { source: string; target: string }[];
  mode?: "vertical" | "horizontal" | "compact" | "radial";
  simple?: boolean;
}

export interface Positioned {
  positions: Map<string, { x: number; y: number }>;
  width: number;
  height: number;
}

/**
 * ترتيب شجري باستخدام ELK (layered, اتجاه للأسفل).
 * غير متزامن حتى لا تتجمّد الواجهة أثناء الحساب.
 */
export async function layoutTree(input: LayoutInput): Promise<Positioned> {
  const nodeWidth = input.simple ? 92 : NODE_WIDTH;
  const nodeHeight = input.simple ? 32 : NODE_HEIGHT;
  // الدائري يوزّع العقد حول المركز؛ الروابط نفسها لا تتغير.
  if (input.mode === "radial") {
    const positions = new Map<string, { x: number; y: number }>();
    const radius = Math.max(180, input.nodeIds.length * 24);
    input.nodeIds.forEach((id, i) => { const a=(Math.PI*2*i)/Math.max(input.nodeIds.length,1); positions.set(id,{x:radius+Math.cos(a)*radius,y:radius+Math.sin(a)*radius}); });
    return { positions, width: radius*2+nodeWidth, height: radius*2+nodeHeight };
  }
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": input.mode === "horizontal" ? "RIGHT" : "DOWN",
      "elk.layered.spacing.nodeNodeBetweenLayers": input.simple ? "46" : input.mode === "compact" ? "32" : "64",
      "elk.spacing.nodeNode": input.simple ? "18" : input.mode === "compact" ? "16" : "36",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    },
    children: input.nodeIds.map((id) => ({
      id,
      width: nodeWidth,
      height: nodeHeight,
    })),
    edges: input.edges.map((e, i) => ({
      id: `e${i}`,
      sources: [e.source],
      targets: [e.target],
    })),
  };

  const res = await elk.layout(graph);
  const positions = new Map<string, { x: number; y: number }>();
  for (const child of res.children ?? []) {
    positions.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
  }
  return {
    positions,
    width: res.width ?? 0,
    height: res.height ?? 0,
  };
}
