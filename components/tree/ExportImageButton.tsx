"use client";

import { useEffect, useRef, useState } from "react";
import { useReactFlow, getNodesBounds } from "@xyflow/react";
import { toBlob, toSvg } from "html-to-image";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

const MAX_DIM = 16384;
const PADDING = 60;
// حد مساحة اللوحة (بكسل): iOS Safari يفشل بصمت فوق ~16 مليون بكسل
const MAX_AREA_IOS = 16e6;
const MAX_AREA_MOBILE = 40e6;
const MAX_AREA_DESKTOP = 100e6;

function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function maxCanvasArea(): number {
  if (isIOS()) return MAX_AREA_IOS;
  return window.matchMedia("(pointer: coarse)").matches ? MAX_AREA_MOBILE : MAX_AREA_DESKTOP;
}

/** يبني Blob من data:image/svg+xml (مرمَّز بالنسبة المئوية أو base64) دون fetch. */
function svgBlobFromDataUrl(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const header = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  const text = /;base64/i.test(header)
    ? new TextDecoder().decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)))
    : decodeURIComponent(payload);
  return new Blob([text], { type: "image/svg+xml" });
}

function filterExportHidden(node: HTMLElement): boolean {
  return !node.hasAttribute?.("data-export-hide");
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export function ExportImageButton({
  onBusyChange,
}: {
  /** يُبلَغ بالتصدير الجاري ليعطّل المضيف رسم المرئي فقط (فتظهر كل العقد في الصورة). */
  onBusyChange?: (busy: boolean) => void;
}) {
  const rf = useReactFlow();
  const [busy, setBusy] = useState(false);
  const revokeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (revokeTimer.current) clearTimeout(revokeTimer.current); }, []);

  const [choiceOpen, setChoiceOpen] = useState(false);
  const resolver = useRef<((v: "png" | "svg" | null) => void) | null>(null);
  function askFormat(): Promise<"png" | "svg" | null> {
    setChoiceOpen(true);
    return new Promise((resolve) => { resolver.current = resolve; });
  }
  function answer(v: "png" | "svg" | null) {
    setChoiceOpen(false);
    resolver.current?.(v);
    resolver.current = null;
  }

  /** يسلّم الملف: مشاركة النظام على الأجهزة اللمسية فقط (سطح المكتب يُنزَّل مباشرة)، وإلا Blob URL. */
  async function deliver(blob: Blob, filename: string) {
    const file = new File([blob], filename, { type: blob.type });
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (coarse && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;
      } catch (e) {
        // إلغاء المستخدم لنافذة المشاركة ليس خطأً؛ غير ذلك نرجع للتنزيل
        if ((e as Error).name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = filename;
    link.href = url;
    link.click();
    revokeTimer.current = setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function exportImage() {
    setBusy(true);
    onBusyChange?.(true);
    try {
      const nodes = rf.getNodes();
      if (!nodes.length) return;

      const bounds = getNodesBounds(nodes);

      const naturalW = bounds.width + PADDING * 2;
      const naturalH = bounds.height + PADDING * 2;

      const maxArea = maxCanvasArea();
      // الدقة: حتى 3x للطباعة، لكن لا نتجاوز بُعد اللوحة ولا مساحتها القصوى (بلا حدّ أدنى)
      const pixelRatio = Math.min(
        3,
        MAX_DIM / naturalW,
        MAX_DIM / naturalH,
        Math.sqrt(maxArea / (naturalW * naturalH)),
      );
      // الشجرة الكبيرة: ثلاثة خيارات صريحة (PNG منخفضة الدقة / SVG / إلغاء يوقف التصدير)
      let useSvg = false;
      if (pixelRatio < 0.5) {
        const choice = await askFormat();
        if (choice === null) return;
        useSvg = choice === "svg";
      }

      const el = document.querySelector<HTMLElement>(".react-flow__viewport");
      if (!el) throw new Error("لم يُعثر على عنصر الشجرة");

      // انتظر حتى تُرسم كل العقد وتُقاس بعد تعطيل onlyRenderVisibleElements (حتى 8 ثوانٍ)،
      // بدل إطارين ثابتين لا يكفيان لآلاف العقد.
      const deadline = Date.now() + 8000;
      for (;;) {
        await nextFrame();
        const all = rf.getNodes();
        const measured = all.every((n) => (n.measured?.width ?? n.width ?? 0) > 0);
        const rendered = document.querySelectorAll(".react-flow__node").length >= all.length;
        if ((measured && rendered) || Date.now() > deadline) break;
      }
      await nextFrame();

      const tx = -bounds.x + PADDING;
      const ty = -bounds.y + PADDING;

      const bg =
        getComputedStyle(document.documentElement)
          .getPropertyValue("--bg")
          .trim() || "#111613";

      const options = {
        backgroundColor: bg,
        width: naturalW,
        height: naturalH,
        filter: filterExportHidden,
        style: {
          width: `${naturalW}px`,
          height: `${naturalH}px`,
          transform: `translate(${tx}px, ${ty}px) scale(1)`,
        },
        includeQueryParams: true,
      };
      const day = new Date().toISOString().slice(0, 10);

      if (useSvg) {
        const dataUrl = await toSvg(el, options);
        // لا fetch على data: URL (يمنعه CSP connect-src 'self')؛ نبني Blob من الحمولة مباشرة
        await deliver(svgBlobFromDataUrl(dataUrl), `شجرة-العائلة-${day}.svg`);
        return;
      }

      const blob = await toBlob(el, { ...options, pixelRatio });
      if (!blob) throw new Error("تعذّر إنشاء الصورة (قد تكون الشجرة كبيرة جدًا)");
      await deliver(blob, `شجرة-العائلة-${day}.png`);
    } catch (e) {
      console.error("فشل تصدير الصورة:", e);
      alert("تعذر تصدير الصورة: " + (e as Error).message);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={() => void exportImage()}
        title="حفظ صورة الشجرة بدقة عالية للطباعة"
      >
        <Camera className={`h-4 w-4 ${busy ? "animate-pulse" : ""}`} />
        {busy ? "جارٍ التصدير…" : "حفظ صورة"}
      </Button>
      <Modal open={choiceOpen} onClose={() => answer(null)} title="الشجرة كبيرة جدًا">
        <p className="mb-4 text-sm text-[var(--text-muted)]">
          صورة PNG بهذا الحجم ستكون منخفضة الدقة على هذا الجهاز. اختر صيغة الحفظ:
        </p>
        <div className="grid gap-2">
          <Button className="h-11" onClick={() => answer("svg")}>SVG — متجهة وواضحة عند التكبير</Button>
          <Button className="h-11" variant="secondary" onClick={() => answer("png")}>PNG منخفضة الدقة</Button>
          <Button className="h-11" variant="ghost" onClick={() => answer(null)}>إلغاء</Button>
        </div>
      </Modal>
    </>
  );
}
