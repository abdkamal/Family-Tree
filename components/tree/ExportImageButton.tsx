"use client";

import { useEffect, useRef, useState } from "react";
import { useReactFlow, getNodesBounds } from "@xyflow/react";
import { toBlob, toSvg } from "html-to-image";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/Button";

const MAX_DIM = 16384;
const PADDING = 60;
// حد مساحة اللوحة (بكسل): iOS Safari يفشل بصمت فوق ~16 مليون بكسل
const MAX_AREA_IOS = 16e6;
const MAX_AREA_OTHER = 40e6;

function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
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

  /** يسلّم الملف للمستخدم: مشاركة النظام على الجوال إن أمكن، وإلا تنزيل عبر Blob URL. */
  async function deliver(blob: Blob, filename: string) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) {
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

      const maxArea = isIOS() ? MAX_AREA_IOS : MAX_AREA_OTHER;
      // الدقة: حتى 3x للطباعة، لكن لا نتجاوز بُعد اللوحة ولا مساحتها القصوى (بلا حدّ أدنى)
      const pixelRatio = Math.min(
        3,
        MAX_DIM / naturalW,
        MAX_DIM / naturalH,
        Math.sqrt(maxArea / (naturalW * naturalH)),
      );
      const useSvg =
        pixelRatio < 0.5 &&
        window.confirm(
          "الشجرة كبيرة جدًا فستكون صورة PNG منخفضة الدقة. هل تريد حفظها بصيغة SVG (متجهة وواضحة عند التكبير)؟\n\nموافق = SVG، إلغاء = PNG منخفضة الدقة.",
        );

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
        const svg = await (await fetch(dataUrl)).blob();
        await deliver(svg, `شجرة-العائلة-${day}.svg`);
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
