"use client";

import { useEffect, useRef, useState } from "react";
import { useReactFlow, getNodesBounds } from "@xyflow/react";
import { toBlob } from "html-to-image";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/Button";

const MAX_DIM = 16384;
const PADDING = 60;
// حد مساحة اللوحة (بكسل): الجوال أقل بكثير من الحاسوب قبل أن ينهار الذاكرة
const MAX_AREA_MOBILE = 16_700_000;
const MAX_AREA_DESKTOP = 100_000_000;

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

  async function exportImage() {
    setBusy(true);
    onBusyChange?.(true);
    try {
      const nodes = rf.getNodes();
      if (!nodes.length) return;

      const bounds = getNodesBounds(nodes);

      const naturalW = bounds.width + PADDING * 2;
      const naturalH = bounds.height + PADDING * 2;

      const mobile = window.matchMedia("(pointer: coarse)").matches;
      const maxArea = mobile ? MAX_AREA_MOBILE : MAX_AREA_DESKTOP;
      // الدقة: حتى 3x للطباعة، لكن لا نتجاوز بُعد اللوحة ولا مساحتها القصوى
      const pixelRatio = Math.min(
        3,
        MAX_DIM / naturalW,
        MAX_DIM / naturalH,
        Math.sqrt(maxArea / (naturalW * naturalH)),
      );
      if (
        pixelRatio < 0.5 &&
        !window.confirm("الشجرة كبيرة جدًا؛ ستكون دقة الصورة منخفضة. هل تريد المتابعة؟")
      ) {
        return;
      }

      const el = document.querySelector<HTMLElement>(".react-flow__viewport");
      if (!el) throw new Error("لم يُعثر على عنصر الشجرة");

      // انتظر إعادة الرسم الكامل بعد تعطيل onlyRenderVisibleElements
      await nextFrame();
      await nextFrame();

      const tx = -bounds.x + PADDING;
      const ty = -bounds.y + PADDING;

      const bg =
        getComputedStyle(document.documentElement)
          .getPropertyValue("--bg")
          .trim() || "#111613";

      const blob = await toBlob(el, {
        backgroundColor: bg,
        width: naturalW,
        height: naturalH,
        pixelRatio,
        filter: filterExportHidden,
        style: {
          width: `${naturalW}px`,
          height: `${naturalH}px`,
          transform: `translate(${tx}px, ${ty}px) scale(1)`,
        },
        includeQueryParams: true,
      });
      if (!blob) throw new Error("تعذّر إنشاء الصورة (قد تكون الشجرة كبيرة جدًا)");

      // Blob بدل data URL: لا نضاعف الذاكرة بنص base64 ضخم
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = `شجرة-العائلة-${new Date().toISOString().slice(0, 10)}.png`;
      link.href = url;
      link.click();
      revokeTimer.current = setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      console.error("فشل تصدير الصورة:", e);
      alert("تعذر تصدير الصورة: " + (e as Error).message);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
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
  );
}
