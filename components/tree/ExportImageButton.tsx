"use client";

import { useState } from "react";
import { useReactFlow, getNodesBounds, getViewportForBounds } from "@xyflow/react";
import { toPng } from "html-to-image";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * أعلى دقة ممكنة: نحسب الحدود الفعلية للعقد ونرسم الشجرة
 * بدقة مناسبة للطباعة على جلدية (150–300 DPI).
 * الحد الأقصى لعرض الصورة 16384 بكسل (حدّ المتصفح للـ Canvas).
 */
const MAX_DIM = 16384;
const PADDING = 80; // هامش حول الشجرة بالبكسل

export function ExportImageButton() {
  const rf = useReactFlow();
  const [busy, setBusy] = useState(false);

  async function exportImage() {
    setBusy(true);
    try {
      const nodes = rf.getNodes();
      if (!nodes.length) return;

      const bounds = getNodesBounds(nodes);

      // أبعاد الشجرة الحقيقية + هامش
      const treeW = bounds.width + PADDING * 2;
      const treeH = bounds.height + PADDING * 2;

      // نحدد مقياس لأعلى دقة ممكنة دون تجاوز حدود Canvas
      const scale = Math.min(MAX_DIM / treeW, MAX_DIM / treeH, 4);
      const imgW = Math.round(treeW * scale);
      const imgH = Math.round(treeH * scale);

      const viewport = getViewportForBounds(bounds, treeW, treeH, 0.1, 4, PADDING);

      const el = document.querySelector<HTMLElement>(".react-flow__viewport");
      if (!el) throw new Error("لم يُعثر على عنصر الشجرة");

      const dataUrl = await toPng(el, {
        backgroundColor: getComputedStyle(document.body).getPropertyValue("--bg").trim() || "#111613",
        width: imgW,
        height: imgH,
        style: {
          width: `${treeW}px`,
          height: `${treeH}px`,
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        },
        pixelRatio: 1, // التحكم بالدقة عبر width/height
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
