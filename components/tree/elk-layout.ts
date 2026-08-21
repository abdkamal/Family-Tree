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
    // Tidy layout per subtree: children are packed as complete bounding boxes,
    // never as a global generation grid. That keeps family locality intact.
    const children = new Map<string, string[]>(); const childIds = new Set<string>();
    for (const e of input.edges) { (children.get(e.source) ?? children.set(e.source, []).get(e.source)!).push(e.target); childIds.add(e.target); }
    const vw=Math.max(320,input.viewport?.width??1024), vh=Math.max(480,input.viewport?.height??720), target=vw/vh;
    const gapX=28, gapY=36, branchGap=56, maxCols=vw<600?1:vw<960?2:3;
    type Box={width:number;height:number;rootX:number;positions:Map<string,{x:number;y:number}>};
    const build=(id:string):Box=>{
      const kids=(children.get(id)??[]).map(build); if(!kids.length)return{width:nodeWidth,height:nodeHeight,rootX:0,positions:new Map([[id,{x:0,y:0}]])};
      let best:{cols:number;width:number;height:number;colWidths:number[];rowHeights:number[]}|null=null;
      for(let cols=1;cols<=Math.min(maxCols,kids.length);cols++){
        const rows=Math.ceil(kids.length/cols), colWidths=Array(cols).fill(0), rowHeights=Array(rows).fill(0);
        kids.forEach((b,i)=>{const c=i%cols,r=Math.floor(i/cols);colWidths[c]=Math.max(colWidths[c],b.width);rowHeights[r]=Math.max(rowHeights[r],b.height)});
        const width=colWidths.reduce((a,b)=>a+b,0)+gapX*(cols-1), height=nodeHeight+gapY+rowHeights.reduce((a,b)=>a+b,0)+gapY*(rows-1);
        const score=Math.abs(width/height-target)+(width>vw*1.7?(width-vw*1.7)/vw:0);
        if(!best || score<Math.abs(best.width/best.height-target)+(best.width>vw*1.7?(best.width-vw*1.7)/vw:0))best={cols,width,height,colWidths,rowHeights};
      }
      const grid=best!; const width=Math.max(nodeWidth,grid.width), positions=new Map<string,{x:number;y:number}>(); positions.set(id,{x:(width-nodeWidth)/2,y:0});
      const colX:number[]=[]; let x=0;for(const w of grid.colWidths){colX.push(x);x+=w+gapX} const rowY:number[]=[];let y=nodeHeight+gapY;for(const h of grid.rowHeights){rowY.push(y);y+=h+gapY}
      kids.forEach((b,i)=>{const c=i%grid.cols,r=Math.floor(i/grid.cols),ox=colX[c]!+(grid.colWidths[c]!-b.width)/2,oy=rowY[r]!;for(const [key,p]of b.positions)positions.set(key,{x:p.x+ox,y:p.y+oy})});
      return{width,height:grid.height,rootX:(width-nodeWidth)/2,positions};
    };
    const roots=input.nodeIds.filter(id=>!childIds.has(id)); const boxes=roots.map(build); const positions=new Map<string,{x:number;y:number}>(); let x=0,y=0,rowHeight=0,maxWidth=0;
    for(const box of boxes){if(x>0&&x+box.width>vw){x=0;y+=rowHeight+branchGap;rowHeight=0;}for(const [id,p]of box.positions)positions.set(id,{x:p.x+x,y:p.y+y});x+=box.width+branchGap;rowHeight=Math.max(rowHeight,box.height);maxWidth=Math.max(maxWidth,x-branchGap)}
    return {positions,width:Math.max(maxWidth,nodeWidth),height:Math.max(y+rowHeight,nodeHeight)};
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
