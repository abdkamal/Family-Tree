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
} from "@xyflow/react";
import {
  SlidersHorizontal,
  Maximize2,
  ChevronsDownUp,
  ChevronsUpDown,
  Plus,
  Download,
  GitBranch,
  MoreHorizontal,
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
import { ExportImageButton } from "./ExportImageButton";
import { Modal } from "@/components/ui/Modal";
import { PersonForm, type PersonPayload } from "@/components/PersonForm";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/components/UserProvider";
import { api } from "@/lib/client-api";
import { yearsBetween } from "@/lib/age";
import { compareSiblingsByAge } from "@/lib/sibling-order";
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
  if (f.maritalStatus && n.maritalStatus !== f.maritalStatus) return false;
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
  // ترتيب كل مجموعة إخوة مستقلًا: الأقدم ميلادًا يظهر أولًا. ترتيب edges هو
  // الذي يتبعه الـ balanced layout عند وضع البطاقات أفقيًا أو رأسيًا.
  for (const childIds of childrenByParent.values()) {
    childIds.sort((a, b) => compareSiblingsByAge(byId.get(a)!, byId.get(b)!));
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

  const edgesByParent = new Map<string, string[]>();
  for (const id of order) {
    const n = byId.get(id)!;
    if (n.treeParentId && visible.has(n.treeParentId)) {
      const childIds = edgesByParent.get(n.treeParentId) ?? [];
      childIds.push(id);
      edgesByParent.set(n.treeParentId, childIds);
    }
  }
  // الـlayout يقرأ تسلسل edges، لا childrenByParent؛ لذلك نبني قائمة مستقلة
  // لكل أب ثم ندمجها بعد ترتيبها. لا نستخدم Array.sort بمقارنة جزئية بين آباء
  // مختلفين، لأنها قد تترك الإخوة في ترتيبهم الأصلي.
  const edges = [...edgesByParent.entries()].flatMap(([source, childIds]) =>
    childIds
      .sort((a, b) => compareSiblingsByAge(byId.get(a)!, byId.get(b)!))
      .map((target) => ({ source, target })),
  );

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
  const [layoutMode, setLayoutMode] = useState<"full" | "simple">("full");
  const [viewport, setViewport] = useState({ width: 1024, height: 720 });
  const [baseCountry, setBaseCountry] = useState("فلسطين");

  const [exportingImage, setExportingImage] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [maxUploadMb, setMaxUploadMb] = useState(5);

  const layoutToken = useRef(0);
  const reloadSeq = useRef(0);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstFit = useRef(false);
  const pendingFocus = useRef<string | null>(null);
  const urlNavigationDone = useRef(false);
  const [cameraTick, setCameraTick] = useState(0);
  const [flowReady, setFlowReady] = useState(false);

  useEffect(() => {
    if (localStorage.getItem("family-tree-view") === "simple") setLayoutMode("simple");
    const update=()=>{const w=window.innerWidth;setViewport(prev=>prev.width===w?prev:{width:w,height:window.innerHeight})}; update(); let timer:ReturnType<typeof setTimeout>; const resize=()=>{clearTimeout(timer);timer=setTimeout(update,250)}; window.addEventListener("resize",resize); return()=>{clearTimeout(timer);window.removeEventListener("resize",resize)};
  }, []);

  // نلغي مؤقّت إبراز الشخص عند إلغاء المكوّن
  useEffect(() => () => { if (highlightTimer.current) clearTimeout(highlightTimer.current); }, []);

  /** يبرز عقدة مدة قصيرة، ويلغي أي مؤقّت إبراز سابق. */
  function flashHighlight(id: string) {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    setHighlightId(id);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 3400);
  }

  const reload = useCb(async () => {
    // استجابة أقدم من طلب أحدث تُهمل (تحديثات متتالية سريعة)
    const seq = ++reloadSeq.current;
    try {
      const payload = await api.get<TreePayload>("/api/v1/tree");
      if (seq !== reloadSeq.current) return;
      setData(payload);
    } catch (err) {
      if (seq !== reloadSeq.current) return;
      toast.show((err as Error).message, "error");
    } finally {
      if (seq === reloadSeq.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    reload();
  }, [reload]);

  // روابط إدارة البيانات ونتائج البحث تستعمل نفس مسار التنقل ولا تغيّر أي بيانات.
  useEffect(() => {
    if (!data || urlNavigationDone.current) return;
    const params = new URLSearchParams(window.location.search);
    const drawerId = params.get("drawer");
    const id = params.get("person");
    if (drawerId) {
      urlNavigationDone.current = true;
      setSelectedId(drawerId);
    } else if (id) {
      urlNavigationDone.current = true;
      focusOn(id, true);
    }
  // focusOn يعتمد على البيانات المحمّلة؛ نريد التنفيذ مرة واحدة فقط للرابط الأولي.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // إعدادات ألوان البطاقات (من AppSettings)
  useEffect(() => {
    let cancelled = false;
    api
      .get<{ cardColors?: Partial<CardColorConfig> | null; baseCountry?: string; maxUploadMb?: number }>("/api/v1/settings")
      .then((s) => { if (cancelled) return; if (s.maxUploadMb) setMaxUploadMb(s.maxUploadMb); const base=s.baseCountry || "فلسطين"; setCardColors(resolveCardColors(s.cardColors)); setBaseCountry(base); setFilters((f) => ({...f, baseCountry:base})); })
      .catch(() => { if (!cancelled) toast.show("تعذّر تحميل إعدادات العرض (الألوان والدولة الأساسية)", "error"); });
    return () => { cancelled = true; };
  }, [reloadKey, toast]);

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

  // آخر vis بلا جعله اعتمادًا للـlayout: تغيّر الفلاتر دون تغيّر الشكل لا يعيد الترتيب
  const visRef = useRef(vis);
  useEffect(() => {
    visRef.current = vis;
  });

  // ترتيب غير متزامن حتى لا تتجمّد الواجهة
  useEffect(() => {
    const current = visRef.current;
    if (!current) return;
    const token = ++layoutToken.current;
    (async () => {
      // العرضان يستخدمان Family-first balanced layout نفسه؛ الفرق فقط في
      // حجم البطاقة ومحتواها، لا في اتجاه أو ترتيب الشجرة.
      const mode = "balanced" as const;
      const auto = await layoutTree({ nodeIds: current.order, edges: current.edges, mode, simple: layoutMode === "simple", viewport });
      if (token !== layoutToken.current) return; // تجاهل النتائج القديمة
      setPositions(auto.positions);
      setFamilyRoutes(auto.routes ?? new Map());
    })();
  }, [layoutKey, layoutMode, viewport]);

  // مدقق Live Development: يعيد أرقام الاصطدام إلى DevTools فقط، بعد أن تصل
  // المواضع والمسارات إلى React state. لا يعمل في الإنتاج، ويحتاج ?debugLayout=1،
  // ويُتخطّى للأشجار الكبيرة (التحقق O(N²)). لا يغير بيانات.
  useEffect(() => {
    if (
      !vis ||
      process.env.NODE_ENV === "production" ||
      new URLSearchParams(window.location.search).get("debugLayout") !== "1" ||
      vis.order.length > 500 ||
      familyRoutes.size === 0
    ) return;
    try {
      const verification = verifyBalancedLayout(
        { nodeIds: vis.order, edges: vis.edges, mode: "balanced", simple: layoutMode === "simple", viewport },
        { positions, routes: familyRoutes, width: 0, height: 0 },
      );
      (window as Window & { __familyTreeLayoutVerification?: unknown }).__familyTreeLayoutVerification = verification;
      console.info("[family-tree] balanced layout verification", verification);
    } catch (error) {
      (window as Window & { __familyTreeLayoutVerification?: unknown }).__familyTreeLayoutVerification = { error: String(error) };
    }
  }, [vis, layoutMode, viewport, positions, familyRoutes]);

  // بعد تحديث المواضع: أول ملاءمة أو التركيز المعلّق.
  // لا نستهلك التركيز قبل أن تُقاس لوحة React Flow، وإلا تبقى العقدة خارج الإطار
  // (onlyRenderVisibleElements) ويعلق النقر على «ملاءمة العرض» تحت لوحة الشخص.
  useEffect(() => {
    if (!flowReady || positions.size === 0) return;
    let cancelled = false;
    let tries = 0;
    const apply = () => {
      if (cancelled) return;
      const pane = document.querySelector(".react-flow");
      if (!(pane instanceof HTMLElement) || pane.clientWidth < 10) {
        if (tries++ < 20) setTimeout(apply, 50);
        return;
      }
      const narrow = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
      const cardW = layoutMode === "simple" ? 92 : NODE_WIDTH;
      const cardH = layoutMode === "simple" ? 32 : NODE_HEIGHT;
      const focusId = pendingFocus.current;
      if (focusId && positions.has(focusId)) {
        const p = positions.get(focusId)!;
        rf.setCenter(p.x + cardW / 2, p.y + cardH / 2, {
          zoom: narrow ? 0.85 : 1.1,
          duration: 0,
        });
        pendingFocus.current = null;
        firstFit.current = true;
        return;
      }
      if (focusId) return;
      if (firstFit.current) return;
      firstFit.current = true;
      const rootId = focusRootId && positions.has(focusRootId)
        ? focusRootId
        : data?.roots.find((root) => positions.has(root.id))?.id;
      const initialId = selectedId && positions.has(selectedId) ? selectedId : rootId;
      const point = initialId ? positions.get(initialId) : undefined;
      if (narrow && point) {
        rf.setCenter(point.x + cardW / 2, point.y + cardH / 2, { zoom: 0.85, duration: 0 });
      } else {
        void rf.fitView({ padding: 0.2, duration: 0 });
      }
    };
    const timer = setTimeout(apply, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // لا نعتمد على data وحدها: وصول الحمولة يسبق المواضع، وملاءمة المواضع القديمة
    // تقفل firstFit قبل رسم العقد الجديدة فتُستبعد خارج الإطار.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions, rf, selectedId, focusRootId, layoutMode, flowReady, cameraTick]);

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

  // العقد الأساسية لا تعتمد على التحديد/الإبراز؛ تغيّرهما يلمس عقدتين فقط
  // فتبقى بقية الكائنات (وبالتالي memo(PersonNode)) كما هي.
  const baseNodes: Node<PersonNodeData>[] = useMemo(() => {
    if (!vis) return [];
    const active = filtersActive(filters);
    return vis.order
      .filter((id) => positions.has(id))
      .map((id) => {
        const n = vis.byId.get(id)!;
        const pos = positions.get(id)!;
        const matched = vis.matchSet.has(id);
        const cat = pickCardCategory(
          { gender: n.gender, lifeStatus: n.lifeStatus, age: n.age, country: n.country },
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
          data: {
            person: n,
            matched: active ? matched : false,
            dimmed: active && filters.mode === "lineage" && !matched,
            collapsed: collapsed.has(id),
            hasChildren: vis.hasChildren.has(id),
            isAdmin,
            // الفئة الافتراضية تبقى بلون الثيم (--surface) لتفادي كسر الوضع الداكن
            cardColor: cat === "default" ? undefined : categoryColor(cat, cardColors),
            cardBadge: layoutMode === "full" ? categoryBadge(cat) : null,
            simple: layoutMode === "simple",
            stacked: false,
            onSelect,
            onAdd,
            onToggleCollapse,
          },
        } as Node<PersonNodeData>;
      });
  }, [
    vis,
    positions,
    collapsed,
    filters,
    isAdmin,
    cardColors, layoutMode,
    onSelect,
    onAdd,
    onToggleCollapse,
  ]);

  const nodes: Node<PersonNodeData>[] = useMemo(
    () =>
      baseNodes.map((n) =>
        n.id === selectedId || n.id === highlightId
          ? {
              ...n,
              selected: n.id === selectedId,
              className: n.id === highlightId ? "node-highlight" : undefined,
            }
          : n,
      ),
    [baseNodes, selectedId, highlightId],
  );

  const edges: Edge[] = useMemo(() => {
    if (!vis) return [];
    return vis.edges.map((e) => ({
      id: `${e.source}-${e.target}`,
      source: e.source,
      target: e.target,
      type: "familyBus",
      data: { paths: familyRoutes.get(`${e.source}>${e.target}`) } satisfies FamilyBusEdgeData,
    }));
  }, [vis, familyRoutes]);

  // يركّز على شخص في الشجرة. openDrawer=true يفتح التفاصيل (عند التنقّل/البحث)،
  // بينما بعد الإضافة نبقي التفاصيل مغلقة حتى لا تعترض تدفّق زر +.
  function focusOn(id: string, openDrawer = false) {
    // وسّع أي أسلاف مطويّين حتى يظهر الهدف
    setCollapsed((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      let cur: string | null = id;
      const byId = new Map(data?.nodes.map((n) => [n.id, n] as const));
      // مجموعة زيارة: دائرة في treeParentId لا تُسبب حلقة لا نهائية
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        next.delete(cur);
        cur = byId.get(cur)?.treeParentId ?? null;
      }
      return next;
    });
    setFocusRootId(null);
    // التأثير يعيد الملاءمة بعد أن تُرسم المواضع الجديدة. استدعاؤه قبل تغيّر
    // المواضع (بحث أو ?person=) يُجدول عبر cameraTick حتى لا يُنسى التركيز.
    pendingFocus.current = id;
    if (openDrawer) setSelectedId(id);
    setCameraTick((n) => n + 1);
    flashHighlight(id);
  }

  function onChanged() {
    setReloadKey((k) => k + 1);
    // إعادة التحميل تغيّر مجموعة العقد. لولا إعادة الملاءمة تبقى العقد الجديدة
    // خارج الإطار ولا تُرسم (onlyRenderVisibleElements).
    firstFit.current = false;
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
    setCameraTick((n) => n + 1);
    flashHighlight(res.id);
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
      // نسخة الفلاتر بدون هذا الحقل تُبنى مرة لكل حقل لا لكل عقدة
      const other = { ...filters, [key]: [] };
      for (const n of data.nodes) {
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

  // عدد ما سيصدّره الخادم فعلًا: الشجرة كلها مطابقةً للفلاتر، بغض النظر عن الفرع
  // المعروض أو الطيّ أو وضع الإبراز (الخادم لا يعرفها).
  const exportCount = useMemo(
    () => (data ? data.nodes.filter((n) => matchesNode(n, filters)).length : 0),
    [data, filters],
  );

  const isEmpty = !loading && data && data.nodes.length === 0;

  return (
    <div className="relative h-full w-full">
      {/* شريط الأدوات */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-1.5 p-2 sm:gap-2 sm:p-3">
        <div className="pointer-events-auto min-w-0 flex-1 sm:w-80 sm:flex-none">
          <SearchBox onPick={(id) => focusOn(id, true)} />
        </div>
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setFiltersOpen(true)}
            className={"h-11 sm:h-9" + (filtersActive(filters) ? " ring-2 ring-brand-500" : "")}
          >
            <SlidersHorizontal className="h-4 w-4" />
            الفلاتر
          </Button>
          {focusRootId && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFocusRootId(null);
                firstFit.current = false;
              }}
            >
              العودة إلى الشجرة الكاملة
            </Button>
          )}
          {/* الهاتف: بقية الأدوات في قائمة «المزيد» بدل 4–5 أسطر تغطي الشجرة */}
          <Button
            size="sm"
            variant="secondary"
            className="h-11 sm:hidden"
            onClick={() => setMoreOpen(true)}
            aria-label="المزيد من الأدوات"
          >
            <MoreHorizontal className="h-4 w-4" />
            المزيد
          </Button>
          <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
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
                  فرع - {r.fullName}
                </option>
              ))}
            </select>
          )}
          {isAdmin && (
            <Button size="sm" variant="secondary" onClick={() => setExportOpen(true)}>
              <Download className="h-4 w-4" />
              تصدير النتائج
            </Button>
          )}
          <ExportImageButton onBusyChange={setExportingImage} />
          {isAdmin && data && data.nodes.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setBranchOpen(true)}>
              <GitBranch className="h-4 w-4" />
              إضافة فرع مستقل
            </Button>
          )}
          <select aria-label="طريقة العرض" value={layoutMode} onChange={(e) => { const next=e.target.value as typeof layoutMode; setLayoutMode(next); localStorage.setItem("family-tree-view",next); firstFit.current=false; }} className="h-9 rounded-xl border bg-[var(--surface)] px-2 text-sm">
            <option value="full">العرض الكامل</option><option value="simple">الشجرة المبسطة</option>
          </select>
          <Button size="sm" variant="secondary" onClick={()=>{setViewport({width:window.innerWidth,height:window.innerHeight});setTimeout(()=>rf.fitView({padding:0.15,duration:350}),30)}}>ملاءمة للشاشة</Button>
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
      </div>

      {/* الهاتف: ورقة «المزيد» بأزرار كبيرة (≥44px) لبقية أدوات الشجرة */}
      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="المزيد من الأدوات">
        <div className="grid grid-cols-1 gap-2">
          {data && data.roots.length > 1 && (
            <select
              aria-label="الفروع"
              value={focusRootId ?? ""}
              onChange={(e) => {
                setFocusRootId(e.target.value || null);
                firstFit.current = false;
                setMoreOpen(false);
              }}
              className="h-11 rounded-xl border bg-[var(--surface)] px-3 text-base outline-none focus:border-brand-500"
            >
              <option value="">جميع الفروع</option>
              {data.roots.map((r) => (
                <option key={r.id} value={r.id}>
                  فرع - {r.fullName}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="طريقة العرض"
            value={layoutMode}
            onChange={(e) => { const next=e.target.value as typeof layoutMode; setLayoutMode(next); localStorage.setItem("family-tree-view",next); firstFit.current=false; }}
            className="h-11 rounded-xl border bg-[var(--surface)] px-3 text-base"
          >
            <option value="full">العرض الكامل</option><option value="simple">الشجرة المبسطة</option>
          </select>
          <Button className="h-11 justify-start" variant="secondary" onClick={() => { setMoreOpen(false); rf.fitView({ padding: 0.2, duration: 400 }); }}>
            <Maximize2 className="h-4 w-4" />
            ملاءمة العرض
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-11" variant="secondary" onClick={() => { setMoreOpen(false); setCollapsed(new Set(allWithChildren)); }}>
              <ChevronsDownUp className="h-4 w-4" />
              طي الكل
            </Button>
            <Button className="h-11" variant="secondary" onClick={() => { setMoreOpen(false); setCollapsed(new Set()); }}>
              <ChevronsUpDown className="h-4 w-4" />
              توسيع الكل
            </Button>
          </div>
          {isAdmin && (
            <Button className="h-11 justify-start" variant="secondary" onClick={() => { setMoreOpen(false); setExportOpen(true); }}>
              <Download className="h-4 w-4" />
              تصدير النتائج
            </Button>
          )}
          {isAdmin && data && data.nodes.length > 0 && (
            <Button className="h-11 justify-start" variant="secondary" onClick={() => { setMoreOpen(false); setBranchOpen(true); }}>
              <GitBranch className="h-4 w-4" />
              إضافة فرع مستقل
            </Button>
          )}
          <div className="[&_button]:h-11 [&_button]:w-full [&_button]:justify-start">
            <ExportImageButton onBusyChange={setExportingImage} />
          </div>
        </div>
      </Modal>

      {/* عدّاد النتائج: أسفل الشاشة على الهاتف (لا يختبئ تحت الشريط) وأعلاها في غيره */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 flex justify-center sm:bottom-auto sm:top-16">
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
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        minZoom={0.1}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
        // الأشجار الكبيرة: نرسم المرئي فقط، ونعطّله أثناء حفظ الصورة لتظهر كل العقد
        onlyRenderVisibleElements={!exportingImage}
        fitView={false}
        onInit={() => setFlowReady(true)}
        ariaLabelConfig={{
          "controls.ariaLabel": "تحكم بالتكبير",
          "controls.zoomIn.ariaLabel": "تكبير",
          "controls.zoomOut.ariaLabel": "تصغير",
          "controls.fitView.ariaLabel": "ملاءمة",
        }}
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
              branches={data?.roots ?? []}
              branchId={focusRootId}
              onBranchChange={(id) => {
                setFocusRootId(id);
                firstFit.current = false;
              }}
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
        maxUploadMb={maxUploadMb}
        onToggleCollapse={onToggleCollapse}
        collapsed={selectedId ? collapsed.has(selectedId) : false}
        canCollapse={selectedId ? !!vis?.hasChildren.has(selectedId) : false}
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
        count={exportCount}
      />

      <Modal
        open={createRootOpen}
        onClose={() => setCreateRootOpen(false)}
        title="إضافة الجد الأكبر"
      >
        <PersonForm
          submitLabel="إضافة"
          onSubmit={(p) => createStandalone(p, false)}
          onCancel={() => setCreateRootOpen(false)}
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
          onCancel={() => setBranchOpen(false)}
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
