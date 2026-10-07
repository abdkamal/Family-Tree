"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

const FOCUSABLE =
  'input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])';

export function Modal({ open, onClose, title, children, footer, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // onClose غالبًا دالة مضمّنة تتغيّر كل رسم؛ نحفظها في ref كي لا نعيد ضبط التركيز
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      // احتجاز التركيز داخل النافذة
      if (e.key === "Tab" && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !ref.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !ref.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    // أول تركيز: عنصر [data-autofocus] ثم أول حقل في المحتوى (لا زر الإغلاق)
    // على الشاشات اللمسية لا نفتح لوحة المفاتيح تلقائيًا إلا لحقل طلب ذلك صراحةً
    // (data-autofocus أو autoFocus)؛ وإلا قفز التركيز وغطّت اللوحة المحتوى.
    const body = bodyRef.current;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    (
      body?.querySelector<HTMLElement>("[data-autofocus]") ??
      (coarse
        ? null
        : body?.querySelector<HTMLElement>("input:not([disabled]),select:not([disabled]),textarea:not([disabled])"))
    )?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      // إعادة التركيز لما كان عليه قبل الفتح
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        ref={ref}
        className={cn(
          "relative z-10 flex max-h-[92vh] max-h-[92dvh] w-full flex-col overflow-hidden bg-[var(--surface)] shadow-soft",
          "rounded-t-2xl sm:max-w-lg sm:rounded-2xl",
          className,
        )}
      >
        {title && (
          <div className="flex items-center justify-between border-b px-5 py-4">
            <h2 className="text-base font-semibold">{title}</h2>
            <button
              onClick={onClose}
              aria-label="إغلاق"
              className="rounded-lg p-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        <div ref={bodyRef} className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
