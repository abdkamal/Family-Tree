import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";

const elk = new ELK();

export const NODE_WIDTH = 196;
export const NODE_HEIGHT = 138;

export interface LayoutInput {
  nodeIds: string[];
  edges: { source: string; target: string }[];
  mode?: "vertical" | "horizontal" | "compact" | "radial" | "stacked" | "balanced";
  simple?: boolean;
  viewport?: { width: number; height: number };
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
  if (input.mode === "balanced") {
    const children = new Map<string, string[]>(); const childIds = new Set<string>();
    for (const e of input.edges) { (children.get(e.source) ?? children.set(e.source, []).get(e.source)!).push(e.target); childIds.add(e.target); }
    const roots = input.nodeIds.filter(id => !childIds.has(id)); const levels = new Map<number,string[]>(); const queue=roots.map(id=>({id,depth:0})); const seen=new Set<string>();
    while(queue.length){const {id,depth}=queue.shift()!;if(seen.has(id))continue;seen.add(id);(levels.get(depth)??levels.set(depth,[]).get(depth)!).push(id);for(const child of children.get(id)??[])queue.push({id:child,depth:depth+1});}
    const vw=Math.max(320,input.viewport?.width??1024), vh=Math.max(480,input.viewport?.height??720), aspect=vw/vh, maxCols=Math.max(1,Math.floor((vw-80)/(nodeWidth+28))); const positions=new Map<string,{x:number;y:number}>(); let y=0;
    for(const [,ids] of [...levels.entries()].sort((a,b)=>a[0]-b[0])) { const cols=Math.max(1,Math.min(ids.length,maxCols,Math.round(Math.sqrt(ids.length*Math.max(1,aspect))))); const rows=Math.ceil(ids.length/cols); ids.forEach((id,i)=>positions.set(id,{x:(i%cols)*(nodeWidth+28),y:Math.floor(i/cols)*58+y})); y+=Math.max(92,rows*58+42); }
    return {positions,width:Math.max(vw,[...positions.values()].reduce((m,p)=>Math.max(m,p.x+nodeWidth),0)),height:Math.max(y,nodeHeight)};
  }
  if (input.mode === "stacked") {
    const children = new Map<string, string[]>(); const childIds = new Set<string>();
    for (const e of input.edges) { (children.get(e.source) ?? children.set(e.source, []).get(e.source)!).push(e.target); childIds.add(e.target); }
    const roots = input.nodeIds.filter(id => !childIds.has(id)); const positions = new Map<string,{x:number;y:number}>();
    let rootX = 0;
    const place = (id:string, depth:number, cursor:{y:number}) => { positions.set(id,{x:rootX+depth*132,y:cursor.y}); cursor.y+=58; for(const child of children.get(id)??[]) place(child,depth+1,cursor); };
    for (const root of roots) { const cursor={y:0}; place(root,0,cursor); rootX += Math.max(260, (Math.max(...[...positions.values()].filter(p=>p.x>=rootX).map(p=>p.x-rootX),0)+1)*132+80); }
    return { positions, width: Math.max(rootX,nodeWidth), height: Math.max(...[...positions.values()].map(p=>p.y+nodeHeight),nodeHeight) };
  }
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
