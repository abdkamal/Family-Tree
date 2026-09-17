"use client";

import { useState } from "react";
import { useReactFlow, getNodesBounds } from "@xyflow/react";
import { toPng } from "html-to-image";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * يصدّر الشجرة كصورة PNG بالحجم الطبيعي للبطاقات (zoom = 1)
 * ثم يضرب الدقة بـ pixelRatio للوصول لأعلى جودة ممكنة.
 *
 * حدّ Canvas في المتصفح ≈ 16384 بكسل لكل بُعد.
 * إذا كانت الشجرة أعرض من ذلك نخفض pixelRatio تلقائيًا.
 */
const MAX_DIM = 16384;
const PADDING = 60;

export function ExportImageButton() {
  const rf = useReactFlow();
  const [busy, setBusy] = useState(false);

  async function exportImage() {
    setBusy(true);
    try {
      const nodes = rf.getNodes();
      if (!nodes.length) return;

      const bounds = getNodesBounds(nodes);

      // الحجم الطبيعي للشجرة (zoom = 1) + هامش
      const naturalW = bounds.width + PADDING * 2;
      const naturalH = bounds.height + PADDING * 2;

      // pixelRatio لأعلى دقة ممكنة دون تجاوز حدّ Canvas
      const pixelRatio = Math.min(
        MAX_DIM / naturalW,
        MAX_DIM / naturalH,
        3, // حد أعلى معقول
      );

      const el = document.querySelector<HTMLElement>(".react-flow__viewport");
      if (!el) throw new Error("لم يُعثر على عنصر الشجرة");

      // نقطة بداية الشجرة مع الهامش
      const tx = -bounds.x + PADDING;
      const ty = -bounds.y + PADDING;

      const bg =
        getComputedStyle(document.documentElement)
          .getPropertyValue("--bg")
          .trim() || "#111613";

      const dataUrl = await toPng(el, {
        backgroundColor: bg,
        width: naturalW,
        height: naturalH,
        pixelRatio,
        style: {
          width: `${naturalW}px`,
          height: `${naturalH}px`,
          // zoom = 1 → البطاقات بحجمها الأصلي، النصوص واضحة
          transform: `translate(${tx}px, ${ty}px) scale(1)`,
        },
        // تضمين الخطوط والأنماط الخارجية
        includeQueryParams: true,
      });

      const link = document.createElement("a");
      link.download = `شجرة-العائلة-${new Date().toISOString().slice(0, 10)}.png`;
      link.href = dataUrl;
      link.click();
    } catch (e) {
      console.error("فشل تصدير الصورة:", e);
      alert("تعذر تصدير الصورة: " + (e as Error).message);
    } finally {
      setBusy(false);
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
