"use client";

import {
  useCallback as useCb,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  useReactFlow,
  type Node,
  type Edge,
  type OnNodeDrag,
} from "@xyflow/react";
import {
  SlidersHorizontal,
  Maximize2,
  ChevronsDownUp,
  ChevronsUpDown,
  Plus,
  Download,
  GitBranch,
} from "lucide-react";
import { PersonNode, type PersonNodeData } from "./PersonNode";
import {
  DEFAULT_CARD_COLORS,
  resolveCardColors,
  pickCardCategory,
  categoryColor,
  categoryBadge,
  type CardColorConfig,
} from "@/lib/card-colors";
import { layoutTree, NODE_WIDTH, NODE_HEIGHT, verifyBalancedLayout } from "./elk-layout";
import { FamilyBusEdge, type FamilyBusEdgeData } from "./FamilyBusEdge";
import { SearchBox } from "@/components/SearchBox";
import {
  FiltersPanel,
  emptyFilters,
  filtersActive,
  type TreeFilters,
} from "@/components/FiltersPanel";
import { PersonDrawer } from "@/components/PersonDrawer";
import { RelationDialog, type RelationAnchor } from "@/components/RelationDialog";
import { ExportDialog } from "@/components/ExportDialog";
import { BulkAddDialog } from "@/components/BulkAddDialog";
import { Modal } from "@/components/ui/Modal";
import { PersonForm, type PersonPayload } from "@/components/PersonForm";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/components/UserProvider";
import { api } from "@/lib/client-api";
import { yearsBetween } from "@/lib/age";
import type { TreePayload, TreeNode } from "@/lib/tree-service";

const nodeTypes = { person: PersonNode };
const edgeTypes = { familyBus: FamilyBusEdge };

/** العمر الفعّال عند التاريخ المرجعي (أو اليوم)، من تواريخ العقدة. */
function effectiveAgeAt(n: TreeNode, asOf: string): number | null {
  if (!n.birthDate) return null;
  const ref = asOf ? new Date(asOf + "T00:00:00.000Z") : new Date();
  if (n.lifeStatus === "DECEASED") {
    if (!n.deathDate) return null;
    return yearsBetween(n.birthDate, n.deathDate);
  }
  return yearsBetween(n.birthDate, ref);
}

function matchesNode(n: TreeNode, f: TreeFilters): boolean {
  if (f.gender && n.gender !== f.gender) return false;
  if (f.lifeStatus && n.lifeStatus !== f.lifeStatus) return false;
  if (f.residence && n.residence !== f.residence) return false;
  if (f.country.length && !f.country.includes(n.country ?? "")) return false;
  if (f.districtRegion.length && !f.districtRegion.includes(n.districtRegion ?? "")) return false;
  if (f.governorate.length && !f.governorate.includes(n.governorate ?? "")) return false;
  if (f.city.length && !f.city.includes(n.city ?? "")) return false;
  if (f.neighborhood.length && !f.neighborhood.includes(n.neighborhood ?? "")) return false;
  if (f.countryScope === "unknown" && n.country) return false;
  if (f.countryScope === "inside" && n.country !== f.baseCountry) return false;
  if (f.countryScope === "outside" && (!n.country || n.country === f.baseCountry)) return false;
  const min = f.minAge === "" ? null : Number(f.minAge);
  const max = f.maxAge === "" ? null : Number(f.maxAge);
  if (min != null || max != null) {
    const age = effectiveAgeAt(n, f.asOf);
    if (age == null) return f.includeUnknownAge;
    if (min != null && age < min) return false;
    if (max != null && age > max) return false;
  }
  return true;
}

interface Visibility {
  order: string[];
  edges: { source: string; target: string }[];
  matchSet: Set<string>;
  hasChildren: Set<string>;
  byId: Map<string, TreeNode>;
}

function computeVisibility(
  data: TreePayload,
  collapsed: Set<string>,
  focusRootId: string | null,
  filters: TreeFilters,
): Visibility {
  const byId = new Map<string, TreeNode>();
  const childrenByParent = new Map<string, string[]>();
  for (const n of data.nodes) {
    byId.set(n.id, n);
    if (n.treeParentId) {
      const arr = childrenByParent.get(n.treeParentId) ?? [];
      arr.push(n.id);
      childrenByParent.set(n.treeParentId, arr);
    }
  }

  // نطاق العرض
  let scope: Set<string>;
  if (focusRootId && byId.has(focusRootId)) {
    scope = new Set<string>();
    const stack = [focusRootId];
    while (stack.length) {
      const cur = stack.pop()!;
      if (scope.has(cur)) continue;
      scope.add(cur);
      for (const c of childrenByParent.get(cur) ?? []) stack.push(c);
    }
  } else {
    scope = new Set(byId.keys());
  }

  // الإخفاء بالطي: أحفاد أي عقدة مطويّة
  const hidden = new Set<string>();
  for (const cid of collapsed) {
    if (!scope.has(cid)) continue;
    const stack = [...(childrenByParent.get(cid) ?? [])];
    while (stack.length) {
      const cur = stack.pop()!;
      if (hidden.has(cur)) continue;
      hidden.add(cur);
      for (const c of childrenByParent.get(cur) ?? []) stack.push(c);
    }
  }

  const active = filtersActive(filters);
  const visibleBase: string[] = [];
  for (const n of data.nodes) {
    if (!scope.has(n.id) || hidden.has(n.id)) continue;
    visibleBase.push(n.id);
  }

  const matchSet = new Set<string>();
  for (const id of visibleBase) {
    const n = byId.get(id)!;
    if (!active || matchesNode(n, filters)) matchSet.add(id);
  }

  const visible =
    active && filters.mode === "matches"
      ? new Set(matchSet)
      : new Set(visibleBase);

  const order = visibleBase.filter((id) => visible.has(id));

  const edges: { source: string; target: string }[] = [];
  for (const id of order) {
    const n = byId.get(id)!;
    if (n.treeParentId && visible.has(n.treeParentId)) {
      edges.push({ source: n.treeParentId, target: id });
    }
  }

  const hasChildren = new Set<string>();
  for (const id of scope) {
    if ((childrenByParent.get(id)?.length ?? 0) > 0) hasChildren.add(id);
  }

  return { order, edges, matchSet, hasChildren, byId };
}

function InnerTree() {
  const user = useUser();
  const isAdmin = user.role === "ADMIN";
  const toast = useToast();
  const rf = useReactFlow();

  const [data, setData] = useState<TreePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [focusRootId, setFocusRootId] = useState<string | null>(null);
  const [filters, setFilters] = useState<TreeFilters>(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [anchor, setAnchor] = useState<RelationAnchor | null>(null);
  const [relationOpen, setRelationOpen] = useState(false);
  const [createRootOpen, setCreateRootOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [bulkAnchor, setBulkAnchor] = useState<RelationAnchor | null>(null);
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(
    new Map(),
  );
  const [familyRoutes, setFamilyRoutes] = useState<Map<string, { x: number; y: number }[][]>>(new Map());
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [cardColors, setCardColors] = useState<CardColorConfig>(DEFAULT_CARD_COLORS);
  const [layoutMode, setLayoutMode] = useState<"vertical" | "simple">("vertical");
  const [simpleDirection, setSimpleDirection] = useState<"balanced" | "horizontal" | "stacked">("balanced");
  const [viewport, setViewport] = useState({ width: 1024, height: 720 });
  const [manualLayout, setManualLayout] = useState(false);
  const [baseCountry, setBaseCountry] = useState("فلسطين");

  const layoutToken = useRef(0);
  const firstFit = useRef(false);
  const pendingFocus = useRef<string | null>(null);
  const urlNavigationDone = useRef(false);

  useEffect(() => {
    if (localStorage.getItem("family-tree-view") === "simple") setLayoutMode("simple");
    const update=()=>setViewport({width:window.innerWidth,height:window.innerHeight}); update(); let timer:ReturnType<typeof setTimeout>; const resize=()=>{clearTimeout(timer);timer=setTimeout(update,250)}; window.addEventListener("resize",resize); return()=>window.removeEventListener("resize",resize);
  }, []);

  const reload = useCb(async () => {
    try {
      const payload = await api.get<TreePayload>("/api/v1/tree");
      setData(payload);
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    reload();
  }, [reload]);

  // روابط إدارة البيانات ونتائج البحث تستعمل نفس مسار التنقل ولا تغيّر أي بيانات.
  useEffect(() => {
    if (!data || urlNavigationDone.current) return;
    const id = new URLSearchParams(window.location.search).get("person");
    if (id) { urlNavigationDone.current = true; focusOn(id, true); }
  // focusOn يعتمد على البيانات المحمّلة؛ نريد التنفيذ مرة واحدة فقط للرابط الأولي.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // إعدادات ألوان البطاقات (من AppSettings)
  useEffect(() => {
    api
      .get<{ cardColors?: Partial<CardColorConfig> | null; baseCountry?: string }>("/api/v1/settings")
      .then((s) => { const base=s.baseCountry || "فلسطين"; setCardColors(resolveCardColors(s.cardColors)); setBaseCountry(base); setFilters((f) => ({...f, baseCountry:base})); })
      .catch(() => {});
  }, [reloadKey]);

  const vis = useMemo(
    () =>
      data
        ? computeVisibility(data, collapsed, focusRootId, filters)
        : null,
    [data, collapsed, focusRootId, filters],
  );

  const layoutKey = useMemo(() => {
    if (!vis) return "";
    return (
      vis.order.join(",") +
      "|" +
      vis.edges.map((e) => e.source + ">" + e.target).join(",")
    );
  }, [vis]);

  // ترتيب غير متزامن حتى لا تتجمّد الواجهة
  useEffect(() => {
    if (!vis) return;
    const token = ++layoutToken.current;
    (async () => {
      const persisted = layoutMode === "vertical" ? new Map(vis.order.filter(id => vis.byId.get(id)?.posX != null && vis.byId.get(id)?.posY != null).map(id => [id, { x: vis.byId.get(id)!.posX!, y: vis.byId.get(id)!.posY! }])) : new Map<string,{x:number;y:number}>();
      const mode = layoutMode !== "simple" ? "vertical" : simpleDirection === "stacked" ? "stacked" : simpleDirection === "balanced" ? "balanced" : "horizontal";
      const auto = await layoutTree({ nodeIds: vis.order, edges: vis.edges, mode, simple: layoutMode === "simple", viewport });
      // المواضع اليدوية جزئية: دمجها فوق auto-layout ولا تسقط عند إضافة عقد جديدة.
      const res = { ...auto, positions: new Map([...auto.positions, ...persisted]) };
      if (token !== layoutToken.current) return; // تجاهل النتائج القديمة
      setPositions(res.positions);
      setFamilyRoutes(mode === "balanced" ? auto.routes ?? new Map() : new Map());
    })();
  }, [layoutKey, layoutMode, simpleDirection, viewport, manualLayout, vis]);

  // مدقق Live Development: يعيد أرقام الاصطدام إلى DevTools فقط، بعد أن تصل
  // المواضع والمسارات إلى React state. لا يعمل في صفحة الإنتاج ولا يغير بيانات.
  useEffect(() => {
    if (!vis || layoutMode !== "simple" || simpleDirection !== "balanced" || window.location.port !== "8090" || familyRoutes.size === 0) return;
    try {
      const verification = verifyBalancedLayout(
        { nodeIds: vis.order, edges: vis.edges, mode: "balanced", simple: true, viewport },
        { positions, routes: familyRoutes, width: 0, height: 0 },
      );
      (window as Window & { __familyTreeLayoutVerification?: unknown }).__familyTreeLayoutVerification = verification;
      console.info("[family-tree] balanced layout verification", verification);
    } catch (error) {
      (window as Window & { __familyTreeLayoutVerification?: unknown }).__familyTreeLayoutVerification = { error: String(error) };
    }
  }, [vis, layoutMode, simpleDirection, viewport, positions, familyRoutes]);

  const onNodeDragStop: OnNodeDrag<Node<PersonNodeData>> = useCb((_event, node) => {
    if (!isAdmin || layoutMode === "simple") return;
    setManualLayout(true);
    setPositions(prev => { const next = new Map(prev); next.set(node.id, node.position); return next; });
    void api.patch(`/api/v1/people/${node.id}/position`, { x: node.position.x, y: node.position.y }).catch((e) => toast.show((e as Error).message, "error"));
  }, [isAdmin, layoutMode, toast]);

  // بعد تحديث المواضع: أول ملاءمة أو التركيز المعلّق
  useEffect(() => {
    if (positions.size === 0) return;
    if (pendingFocus.current && positions.has(pendingFocus.current)) {
      const p = positions.get(pendingFocus.current)!;
      rf.setCenter(p.x + NODE_WIDTH / 2, p.y + NODE_HEIGHT / 2, {
        zoom: 1.1,
        duration: 600,
      });
      pendingFocus.current = null;
    } else if (!firstFit.current) {
      firstFit.current = true;
      setTimeout(() => rf.fitView({ padding: 0.2, duration: 400 }), 50);
    }
  }, [positions, rf]);

  const onSelect = useCb((id: string) => setSelectedId(id), []);
  const onAdd = useCb((id: string) => {
    const n = vis?.byId.get(id);
    if (!n) return;
    setAnchor({ id: n.id, fullName: n.fullName, gender: n.gender });
    setRelationOpen(true);
  }, [vis]);
  const onToggleCollapse = useCb((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const nodes: Node<PersonNodeData>[] = useMemo(() => {
    if (!vis) return [];
    const active = filtersActive(filters);
    return vis.order
      .filter((id) => positions.has(id))
      .map((id) => {
        const n = vis.byId.get(id)!;
        const pos = positions.get(id)!;
        const matched = vis.matchSet.has(id);
        const cat = pickCardCategory(
          { gender: n.gender, lifeStatus: n.lifeStatus, age: n.age },
          cardColors,
        );
        return {
          id,
          type: "person",
          position: pos,
          // الأبعاد ثابتة في كل نمط؛ تمريرها يمنع React Flow من إبقاء العقد
          // مخفية بانتظار قياس DOM عند تصغير شجرة كبيرة بـFit View.
          width: layoutMode === "simple" ? 92 : NODE_WIDTH,
          height: layoutMode === "simple" ? 32 : NODE_HEIGHT,
          selected: id === selectedId,
          data: {
            person: n,
            matched: active ? matched : false,
            dimmed: active && filters.mode === "lineage" && !matched,
            collapsed: collapsed.has(id),
            hasChildren: vis.hasChildren.has(id),
            isAdmin,
            // الفئة الافتراضية تبقى بلون الثيم (--surface) لتفادي كسر الوضع الداكن
            cardColor: layoutMode === "simple" || cat === "default" ? undefined : categoryColor(cat, cardColors),
            cardBadge: layoutMode === "simple" ? null : categoryBadge(cat),
            simple: layoutMode === "simple",
            stacked: layoutMode === "simple" && simpleDirection === "stacked",
            onSelect,
            onAdd,
            onToggleCollapse,
          },
          className: highlightId === id ? "node-highlight" : undefined,
        } as Node<PersonNodeData>;
      });
  }, [
    vis,
    positions,
    selectedId,
    collapsed,
    filters,
    isAdmin,
    highlightId,
    cardColors, layoutMode, simpleDirection,
    onSelect,
    onAdd,
    onToggleCollapse,
  ]);

  const edges: Edge[] = useMemo(() => {
    if (!vis) return [];
    return vis.edges.map((e) => ({
      id: `${e.source}-${e.target}`,
      source: e.source,
      target: e.target,
      type: layoutMode === "simple" && simpleDirection === "balanced" ? "familyBus" : "smoothstep",
      data: layoutMode === "simple" && simpleDirection === "balanced" ? { paths: familyRoutes.get(`${e.source}>${e.target}`) } satisfies FamilyBusEdgeData : undefined,
    }));
  }, [vis, layoutMode, simpleDirection, familyRoutes]);

  // يركّز على شخص في الشجرة. openDrawer=true يفتح التفاصيل (عند التنقّل/البحث)،
  // بينما بعد الإضافة نبقي التفاصيل مغلقة حتى لا تعترض تدفّق زر +.
  function focusOn(id: string, openDrawer = false) {
    // وسّع أي أسلاف مطويّين حتى يظهر الهدف
    setCollapsed((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      let cur: string | null = id;
      const byId = new Map(data?.nodes.map((n) => [n.id, n] as const));
      while (cur) {
        next.delete(cur);
        cur = byId.get(cur)?.treeParentId ?? null;
      }
      return next;
    });
    setFocusRootId(null);
    if (openDrawer) setSelectedId(id);
    pendingFocus.current = id;
    setHighlightId(id);
    setTimeout(() => setHighlightId(null), 3400);
  }

  function onChanged() {
    setReloadKey((k) => k + 1);
    reload();
  }

  // إنشاء شخص مستقل (الجد الأكبر أو فرع مستقل) — كلاهما يستدعي POST /api/v1/people
  async function createStandalone(payload: PersonPayload, isBranch: boolean) {
    const res = await api.post<{ id: string }>("/api/v1/people", payload);
    toast.show(isBranch ? "تمت إضافة الفرع" : "تمت إضافة الجد الأكبر", "success");
    setCreateRootOpen(false);
    setBranchOpen(false);
    await reload();
    firstFit.current = false;
    setFocusRootId(null);
    // نركّز على الجذر الجديد دون فتح التفاصيل (يظهر زر + مباشرة)
    pendingFocus.current = res.id;
    setHighlightId(res.id);
    setTimeout(() => setHighlightId(null), 3400);
  }

  const residences = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const n of data.nodes) if (n.residence) set.add(n.residence);
    return [...set].sort((a, b) => a.localeCompare(b, "ar"));
  }, [data]);

  const locations = useMemo(() => {
    const fields = ["country", "districtRegion", "governorate", "city", "neighborhood"] as const;
    const out = Object.fromEntries(fields.map((k) => [k, [] as string[]])) as Record<(typeof fields)[number], string[]>;
    if (!data) return out;
    // Cascading: options come only from records still satisfying other selected location fields.
    for (const key of fields) {
      const values = new Set<string>();
      for (const n of data.nodes) {
        const other = { ...filters, [key]: [] };
        if (!matchesNode(n, other)) continue;
        const value = n[key];
        if (value?.trim()) values.add(value.trim());
      }
      out[key] = [...values].sort((a, b) => a.localeCompare(b, "ar"));
    }
    return out;
  }, [data, filters]);

  const allWithChildren = useMemo(
    () => (vis ? [...vis.hasChildren] : []),
    [vis],
  );

  const isEmpty = !loading && data && data.nodes.length === 0;

  return (
    <div className="relative h-full w-full">
      {/* شريط الأدوات */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-2 p-3">
        <div className="pointer-events-auto">
          <SearchBox onPick={(id) => focusOn(id, true)} />
        </div>
        {focusRootId && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl border bg-[var(--surface)] px-3 py-1.5 text-sm shadow-card">
            <button
              onClick={() => {
                setFocusRootId(null);
                firstFit.current = false;
              }}
              className="font-medium text-brand-700 hover:underline"
            >
              الشجرة الكاملة
            </button>
            <span className="text-[var(--text-muted)]">←</span>
            <span className="text-[var(--text-muted)]">
              ذرية{" "}
              {data?.nodes.find((n) => n.id === focusRootId)?.fullName ?? ""}
            </span>
            <button
              onClick={() => {
                setFocusRootId(null);
                firstFit.current = false;
              }}
              className="rounded-lg bg-brand-600 px-2 py-1 text-xs text-white hover:bg-brand-700"
            >
              العودة إلى الشجرة الكاملة
            </button>
          </div>
        )}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {data && data.roots.length > 1 && (
            <select
              aria-label="الفروع"
              value={focusRootId ?? ""}
              onChange={(e) => {
                setFocusRootId(e.target.value || null);
                firstFit.current = false;
              }}
              className="h-9 rounded-xl border bg-[var(--surface)] px-2 text-sm outline-none focus:border-brand-500"
            >
              <option value="">جميع الفروع</option>
              {data.roots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.isPrimary ? "الفرع الرئيسي — " : "فرع — "}
                  {r.fullName}
                </option>
              ))}
            </select>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setFiltersOpen(true)}
            className={filtersActive(filters) ? "ring-2 ring-brand-500" : ""}
          >
            <SlidersHorizontal className="h-4 w-4" />
            الفلاتر
          </Button>
          {isAdmin && (
            <Button size="sm" variant="secondary" onClick={() => setExportOpen(true)}>
              <Download className="h-4 w-4" />
              تصدير النتائج
            </Button>
          )}
          {isAdmin && data && data.nodes.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setBranchOpen(true)}>
              <GitBranch className="h-4 w-4" />
              إضافة فرع مستقل
            </Button>
          )}
          <select aria-label="طريقة العرض" value={layoutMode} onChange={(e) => { const next=e.target.value as typeof layoutMode; if (next === "vertical" && manualLayout && !confirm("سيعاد استخدام المواقع اليدوية الحالية.")) return; setLayoutMode(next); localStorage.setItem("family-tree-view",next); firstFit.current=false; }} className="h-9 rounded-xl border bg-[var(--surface)] px-2 text-sm">
            <option value="vertical">العرض الكامل</option><option value="simple">الشجرة المبسطة</option>
          </select>
          {layoutMode === "simple" && <div className="flex items-center gap-1 rounded-xl border bg-[var(--surface)] px-2 py-1 text-xs"><span>الاتجاه:</span><button onClick={()=>setSimpleDirection("balanced")} className={simpleDirection==="balanced"?"rounded bg-brand-600 px-2 py-1 text-white":"px-2 py-1"}>متوازن</button><button onClick={()=>setSimpleDirection("horizontal")} className={simpleDirection==="horizontal"?"rounded bg-brand-600 px-2 py-1 text-white":"px-2 py-1"}>أفقي</button><button onClick={()=>setSimpleDirection("stacked")} className={simpleDirection==="stacked"?"rounded bg-brand-600 px-2 py-1 text-white":"px-2 py-1"}>عمودي</button></div>}
          {layoutMode === "simple" && <Button size="sm" variant="secondary" onClick={()=>{setViewport({width:window.innerWidth,height:window.innerHeight});setTimeout(()=>rf.fitView({padding:0.15,duration:350}),30)}}>ملاءمة للشاشة</Button>}
          {layoutMode === "vertical" && <Button size="sm" variant="secondary" onClick={() => { if (!manualLayout || confirm("سيتم إلغاء المواقع اليدوية الحالية وإعادة ترتيب الشجرة.")) { void api.patch("/api/v1/tree/positions", { clear: true }).then(() => { setManualLayout(false); onChanged(); }).catch((e) => toast.show((e as Error).message, "error")); } }}>إعادة الترتيب تلقائيًا</Button>}
          <Button
            size="icon"
            variant="secondary"
            aria-label="ملاءمة العرض"
            onClick={() => rf.fitView({ padding: 0.2, duration: 400 })}
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            aria-label="طي الكل"
            onClick={() => setCollapsed(new Set(allWithChildren))}
          >
            <ChevronsDownUp className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            aria-label="توسيع الكل"
            onClick={() => setCollapsed(new Set())}
          >
            <ChevronsUpDown className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* عدّاد النتائج دائمًا مرئي بجانب الفلاتر */}
      <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex justify-center">
        <span
          className={
            "pointer-events-auto rounded-full px-3 py-1 text-xs shadow-card " +
            (filtersActive(filters)
              ? "bg-brand-600 text-white"
              : "border bg-[var(--surface)]")
          }
        >
          {filtersActive(filters)
            ? `${filters.mode === "matches" ? "المطابقون فقط" : "إبراز المطابقين"} • ${vis?.matchSet.size ?? 0} مطابق`
            : `${vis?.matchSet.size ?? 0} شخص`}
        </span>
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={isAdmin && layoutMode === "vertical"}
        onNodeDragStop={onNodeDragStop}
        nodesConnectable={false}
        elementsSelectable
        minZoom={0.1}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
        fitView
      >
        <Background gap={20} color="var(--border)" />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>

      {/* Onboarding */}
      {isEmpty && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-6">
          <div className="w-full max-w-sm rounded-2xl border bg-[var(--surface)] p-8 text-center shadow-soft">
            <h2 className="text-lg font-bold">ابدأ شجرة العائلة</h2>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              أضف الجد الأكبر لتبدأ، ثم أضف أبناءه بالضغط على زر +.
            </p>
            {isAdmin ? (
              <Button className="mt-5 w-full" onClick={() => setCreateRootOpen(true)}>
                <Plus className="h-4 w-4" />
                إضافة الجد الأكبر
              </Button>
            ) : (
              <p className="mt-5 text-sm text-[var(--text-muted)]">
                لا توجد بيانات بعد.
              </p>
            )}
          </div>
        </div>
      )}

      {loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center text-[var(--text-muted)]">
          جارٍ التحميل...
        </div>
      )}

      {/* لوحة الفلاتر */}
      {filtersOpen && (
        <div className="absolute inset-0 z-40">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setFiltersOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-full max-w-xs bg-[var(--surface)] shadow-soft">
            <FiltersPanel
              value={filters}
              onChange={setFilters}
              residences={residences}
              locations={locations}
              baseCountry={baseCountry}
              onClose={() => setFiltersOpen(false)}
              matchCount={vis?.matchSet.size ?? 0}
            />
          </div>
        </div>
      )}

      <PersonDrawer
        personId={selectedId}
        isAdmin={isAdmin}
        reloadKey={reloadKey}
        onClose={() => setSelectedId(null)}
        onNavigate={(id) => focusOn(id, true)}
        onAdd={(a) => {
          setAnchor(a);
          setRelationOpen(true);
        }}
        onFocusDescendants={(id) => {
          setFocusRootId(id);
          firstFit.current = false;
        }}
        onChanged={onChanged}
      />

      <RelationDialog
        open={relationOpen}
        anchor={anchor}
        onClose={() => setRelationOpen(false)}
        onBulk={(a) => {
          setRelationOpen(false);
          setBulkAnchor(a);
        }}
        onDone={(focusId) => {
          setRelationOpen(false);
          onChanged();
          if (focusId) {
            setTimeout(() => focusOn(focusId), 300);
          }
        }}
      />

      <BulkAddDialog
        anchor={bulkAnchor}
        onClose={() => setBulkAnchor(null)}
        onDone={(focusId) => {
          setBulkAnchor(null);
          onChanged();
          if (focusId) setTimeout(() => focusOn(focusId), 300);
        }}
      />

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        filters={filters}
        count={vis?.matchSet.size ?? 0}
      />

      <Modal
        open={createRootOpen}
        onClose={() => setCreateRootOpen(false)}
        title="إضافة الجد الأكبر"
      >
        <PersonForm
          submitLabel="إضافة"
          onSubmit={(p) => createStandalone(p, false)}
        />
      </Modal>

      <Modal
        open={branchOpen}
        onClose={() => setBranchOpen(false)}
        title="إضافة فرع مستقل"
      >
        <PersonForm
          submitLabel="إضافة الفرع"
          hint="سيظهر هذا الشخص كبداية فرع مستقل، دون ربطه بالجد الأكبر."
          onSubmit={(p) => createStandalone(p, true)}
        />
      </Modal>
    </div>
  );
}

export function TreeExplorer() {
  return (
    <ReactFlowProvider>
      <InnerTree />
    </ReactFlowProvider>
  );
}
