import type { ElkNode } from "elkjs/lib/elk.bundled.js";

// ELK (~1.5MB) لا يُحمَّل إلا إذا استُخدم فعلًا؛ العرض المتوازن الافتراضي لا يحتاجه.
let elkPromise: Promise<{ layout: (g: ElkNode) => Promise<ElkNode> }> | null = null;
function getElk() {
  elkPromise ??= import("elkjs/lib/elk.bundled.js").then((m) => new m.default());
  return elkPromise;
}

export const NODE_WIDTH = 196;
// بطاقة العرض الكامل تتضمن صورة وحقولًا اختيارية (الكنية/العمر/عدد الأبناء).
// يجب أن يطابق ارتفاع الـlayout ارتفاع DOM الثابت؛ القيمة السابقة 138 كانت
// أصغر من البطاقة الفعلية، فكانت الفروع المتجاورة تتداخل.
export const NODE_HEIGHT = 176;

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
  /** نقاط وصل متعامدة خاصة بكل أسرة في العرض المتوازن. */
  routes?: Map<string, { x: number; y: number }[][]>;
}

export interface LayoutVerification {
  nodeOverlaps: number;
  edgeNodeIntersections: number;
  edgeCrossings: number;
}

type Point = { x: number; y: number };

function segments(points: Point[]) {
  return points.slice(1).map((point, index) => [points[index]!, point] as const);
}

function pointOnSegment(point: Point, a: Point, b: Point) {
  return Math.min(a.x, b.x) <= point.x && point.x <= Math.max(a.x, b.x)
    && Math.min(a.y, b.y) <= point.y && point.y <= Math.max(a.y, b.y);
}

function segmentsMeet(a: Point, b: Point, c: Point, d: Point) {
  // المسارات المتوازنة orthogonal، لذا يكفي اختبار أفقي/رأسي واضح.
  const aHorizontal = a.y === b.y;
  const cHorizontal = c.y === d.y;
  if (aHorizontal === cHorizontal) return false;
  const h1: [Point, Point] = aHorizontal ? [a, b] : [c, d];
  const v1: [Point, Point] = aHorizontal ? [c, d] : [a, b];
  return Math.min(h1[0].x, h1[1].x) <= v1[0].x && v1[0].x <= Math.max(h1[0].x, h1[1].x)
    && Math.min(v1[0].y, v1[1].y) <= h1[0].y && h1[0].y <= Math.max(v1[0].y, v1[1].y);
}

/** مدقّق تطوير للعرض المتوازن؛ لا يغير البيانات أو الـlayout. */
export function verifyBalancedLayout(input: LayoutInput, layout: Positioned): LayoutVerification {
  const nodeWidth = input.simple ? 92 : NODE_WIDTH;
  const nodeHeight = input.simple ? 32 : NODE_HEIGHT;
  const rects = input.nodeIds.map((id) => ({ id, ...layout.positions.get(id)! }));
  let nodeOverlaps = 0, edgeNodeIntersections = 0, edgeCrossings = 0;
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i]!, b = rects[j]!;
    if (a.x < b.x + nodeWidth && a.x + nodeWidth > b.x && a.y < b.y + nodeHeight && a.y + nodeHeight > b.y) nodeOverlaps++;
  }
  const routed = input.edges.map((edge) => ({ ...edge, paths: layout.routes?.get(`${edge.source}>${edge.target}`) ?? [] }));
  for (const edge of routed) for (const [a, b] of edge.paths.flatMap(segments)) for (const rect of rects) {
    if (rect.id === edge.source || rect.id === edge.target) continue;
    // وجود نقطة داخل البطاقة، أو قطع ضلعها، يعد تقاطعًا غير مسموح.
    const inside = (p: Point) => p.x > rect.x && p.x < rect.x + nodeWidth && p.y > rect.y && p.y < rect.y + nodeHeight;
    const borders: [Point, Point][] = [
      [{ x: rect.x, y: rect.y }, { x: rect.x + nodeWidth, y: rect.y }],
      [{ x: rect.x, y: rect.y + nodeHeight }, { x: rect.x + nodeWidth, y: rect.y + nodeHeight }],
      [{ x: rect.x, y: rect.y }, { x: rect.x, y: rect.y + nodeHeight }],
      [{ x: rect.x + nodeWidth, y: rect.y }, { x: rect.x + nodeWidth, y: rect.y + nodeHeight }],
    ];
    if (inside(a) || inside(b) || borders.some(([c, d]) => segmentsMeet(a, b, c, d))) edgeNodeIntersections++;
  }
  for (let i = 0; i < routed.length; i++) for (let j = i + 1; j < routed.length; j++) {
    const a = routed[i]!, b = routed[j]!;
    // أجزاء الـbus المشتركة للأب نفسه مقصودة وليست crossing.
    if (a.source === b.source) continue;
    if (a.paths.flatMap(segments).some(([p, q]) => b.paths.flatMap(segments).some(([r, s]) => {
      if (!segmentsMeet(p, q, r, s)) return false;
      return ![p, q].some((point) => pointOnSegment(point, r, s) && (point.x === r.x || point.x === s.x) && (point.y === r.y || point.y === s.y));
    }))) edgeCrossings++;
  }
  return { nodeOverlaps, edgeNodeIntersections, edgeCrossings };
}

/**
 * ترتيب شجري باستخدام ELK (layered, اتجاه للأسفل).
 * غير متزامن حتى لا تتجمّد الواجهة أثناء الحساب.
 */
export async function layoutTree(input: LayoutInput): Promise<Positioned> {
  const nodeWidth = input.simple ? 92 : NODE_WIDTH;
  const nodeHeight = input.simple ? 32 : NODE_HEIGHT;
  if (input.mode === "balanced") {
    // كل أسرة هي container غير مرئي: يكتمل subtree بكل عقده ومساراته قبل
    // أن يُدمج داخل والده. لا توجد طبقة generations أو bus عالمي مشترك.
    const children = new Map<string, string[]>(); const childIds = new Set<string>();
    for (const e of input.edges) { (children.get(e.source) ?? children.set(e.source, []).get(e.source)!).push(e.target); childIds.add(e.target); }
    const vw=Math.max(320,input.viewport?.width??1024);
    const siblingGap=20, rowGap=64, familyTopGap=42, routeGutter=34, branchGap=72;
    type Box={width:number;height:number;positions:Map<string,Point>;routes:Map<string,Point[][]>};
    const build=(id:string):Box=>{
      const childIds = children.get(id) ?? [];
      const kids=childIds.map(build);
      if(!kids.length) return {width:nodeWidth,height:nodeHeight,positions:new Map([[id,{x:0,y:0}]]),routes:new Map()};
      // الاستثناء المقصود: إذا كانت مجموعة الإخوة كلها بلا ذرية، نعرضها
      // كعمود متراص محليًا لتقليل العرض. المجموعات المختلطة/ذات الفروع
      // تتابع إلى صف الإخوة الواحد أدناه.
      if(kids.length>=2 && kids.every(kid=>kid.height===nodeHeight)){
        const leafGap=14, leafX=routeGutter, parentX=leafX, parentCenter=parentX+nodeWidth/2;
        const firstTop=nodeHeight+familyTopGap, spineX=leafX-18;
        const positions=new Map<string,Point>([[id,{x:parentX,y:0}]]),routes=new Map<string,Point[][]>();
        const lastCenter=firstTop+(kids.length-1)*(nodeHeight+leafGap)+nodeHeight/2;
        childIds.forEach((childId,index)=>{
          const top=firstTop+index*(nodeHeight+leafGap), centerY=top+nodeHeight/2;
          positions.set(childId,{x:leafX,y:top});
          const branch:[Point,Point]=[{x:spineX,y:centerY},{x:leafX,y:centerY}];
          if(index===0) routes.set(`${id}>${childId}`,[
            [{x:parentCenter,y:nodeHeight},{x:parentCenter,y:nodeHeight+14},{x:spineX,y:nodeHeight+14},{x:spineX,y:lastCenter}],
            branch,
          ]);
          else routes.set(`${id}>${childId}`,[branch]);
        });
        return {width:nodeWidth+routeGutter*2,height:firstTop+(kids.length-1)*(nodeHeight+leafGap)+nodeHeight,positions,routes};
      }
      // قاعدة العرض المتوازن: جميع الأبناء المباشرين، مهما بلغ عددهم أو كان
      // لديهم ذرية، يشتركون في مستوى رأسي واحد. لا يوجد التفاف أو stack
      // يجعل محمد (ابن مصطفى) يبدو كأنه من جيل تالٍ.
      const rows=[{
        start:0,
        entries:kids,
        width:kids.reduce((sum,box)=>sum+box.width,0)+siblingGap*(kids.length-1),
        height:Math.max(...kids.map(box=>box.height)),
      }];
      const innerWidth=Math.max(...rows.map(row=>row.width));
      const width=Math.max(nodeWidth,innerWidth+routeGutter*2);
      const positions=new Map<string,Point>(); const routes=new Map<string,Point[][]>();
      // مركز الأب هو مركز مجموعة الأبناء المباشرين، لا مركز subtree البعيد.
      const parentX=routeGutter+(innerWidth-nodeWidth)/2, parentCenter=parentX+nodeWidth/2;
      positions.set(id,{x:parentX,y:0});
      let rowTop=nodeHeight+familyTopGap;
      let previousBusY=nodeHeight+18, previousLaneX=parentCenter;
      rows.forEach((row,rowIndex)=>{
        // كل صف يتمركز تحت نفس محور الأب؛ لا يؤثر عرض ذرية ابن بعيد على
        // توسيط إخوته أو على طول الـbus.
        let childX=routeGutter+(innerWidth-row.width)/2;
        const busY=rowTop-22;
        const placements=row.entries.map((box,offset)=>{
          const childId=childIds[row.start+offset]!;
          const ox=childX, oy=rowTop;
          for(const [key,p] of box.positions) positions.set(key,{x:p.x+ox,y:p.y+oy});
          for(const [key,paths] of box.routes) routes.set(key,paths.map(points=>points.map(point=>({x:point.x+ox,y:point.y+oy}))));
          const child=box.positions.get(childId)!;
          const childCenter=child.x+ox+nodeWidth/2;
          childX+=box.width+siblingGap;
          return {childId,childCenter};
        });
        const busStart=Math.min(...placements.map(placement=>placement.childCenter));
        const busEnd=Math.max(...placements.map(placement=>placement.childCenter));
        const centers=placements.map(placement=>placement.childCenter).sort((a,b)=>a-b);
        // ممر الصف التالي يقع بين أخوين، لا فوق بطاقة ابن. في الصف الأخير
        // لا يُستخدم هذا الممر أصلًا، لكنه يبقى عند مركز الطفل الوحيد.
        const laneX=centers.length<2 ? centers[0]! : centers.slice(1).map((center,index)=>({x:(centers[index]!+center)/2,distance:Math.abs((centers[index]!+center)/2-parentCenter)})).sort((a,b)=>a.distance-b.distance)[0]!.x;
        const linkX=Math.max(busStart,Math.min(busEnd,previousLaneX));
        placements.forEach((placement,index)=>{
          const branch:[Point,Point]=[{x:placement.childCenter,y:busY},{x:placement.childCenter,y:rowTop}];
          if(index===0){
            // مسار واحد فقط يمتلك trunk وbus هذه الأسرة. الـbus يبدأ وينتهي
            // عند مراكز أول وآخر ابن فعليين، لذلك لا يذهب بعيدًا ثم يعود.
            const trunk=rowIndex===0
              ? [{x:parentCenter,y:nodeHeight},{x:parentCenter,y:busY}]
              : [{x:previousLaneX,y:previousBusY},{x:previousLaneX,y:busY}];
            const bus=busStart===busEnd ? [] : [{x:busStart,y:busY},{x:busEnd,y:busY}];
            const join=linkX===trunk[trunk.length-1]!.x ? [] : [[trunk[trunk.length-1]!,{x:linkX,y:busY}]];
            routes.set(`${id}>${placement.childId}`,[trunk,...join,...(bus.length?[bus]:[]),branch]);
          } else routes.set(`${id}>${placement.childId}`,[branch]);
        });
        previousBusY=busY;
        previousLaneX=laneX;
        rowTop+=row.height+rowGap;
      });
      return {width,height:rowTop-rowGap,positions,routes};
    };
    const roots=input.nodeIds.filter(id=>!childIds.has(id)); const boxes=roots.map(build); const positions=new Map<string,Point>(), routes=new Map<string,Point[][]>(); let x=0,y=0,rowHeight=0,maxWidth=0;
    for(const box of boxes){if(x>0&&x+box.width>vw){x=0;y+=rowHeight+branchGap;rowHeight=0;}for(const [id,p]of box.positions)positions.set(id,{x:p.x+x,y:p.y+y});for(const [key,paths] of box.routes)routes.set(key,paths.map(points=>points.map(point=>({x:point.x+x,y:point.y+y}))));x+=box.width+branchGap;rowHeight=Math.max(rowHeight,box.height);maxWidth=Math.max(maxWidth,x-branchGap)}
    return {positions,routes,width:Math.max(maxWidth,nodeWidth),height:Math.max(y+rowHeight,nodeHeight)};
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

  const res = await (await getElk()).layout(graph);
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
