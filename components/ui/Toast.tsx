"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

type ToastType = "success" | "error" | "info";
interface Toast {
  id: number;
  message: string;
  type: ToastType;
}

const ToastContext = createContext<{
  show: (message: string, type?: ToastType) => void;
} | null>(null);

let counter = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const show = useCallback((message: string, type: ToastType = "info") => {
    const id = ++counter;
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 4000);
  }, []);
  // يبقى مرجع السياق ثابتًا عند إضافة/إزالة إشعار. من يعتمد toast في useEffect
  // (مثل جدول إدارة البيانات) لا ينبغي أن يعيد جلب بياناته لمجرد ظهور الرسالة.
  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* أعلى الشاشة: لا يغطي أزرار الإجراءات أسفل اللوحات/النوافذ، ويحترم الحافة الآمنة */}
      <div className="pointer-events-none fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[100] flex -translate-x-1/2 flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              "pointer-events-auto min-w-[240px] max-w-[90vw] rounded-xl px-4 py-3 text-sm shadow-soft",
              t.type === "success" && "bg-brand-600 text-white",
              t.type === "error" && "bg-red-600 text-white",
              t.type === "info" && "bg-[var(--surface)] text-[var(--text)] border",
            )}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
